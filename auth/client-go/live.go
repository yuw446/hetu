package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Live jobs: ones that stay open, take what someone does as it happens, and show pictures of what comes of it, such as a browser. They
// don't stand in line with the models. Commands come down the line, pictures go up as posts of their own, one at a time, and everything
// else goes up with what is said about the other jobs. See "Live jobs" in ../client/CONTRACT.md.

const (
	maxLive    = 1             // open at a time on this computer
	maxLiveFor = 2 * time.Hour // for one of them
	maxShown   = 500 << 10     // one picture
	tooLate    = 5 * time.Second
	maxDos     = 200      // waiting for the engine; one that falls this far behind is stuck
	maxDo      = 16 << 10 // one command, or what a job asks for. A line may be far longer, and all that waits is held in memory
)

// Variables for the tests alone.
var (
	liveIdle = 10 * time.Minute // without anything done in it
	askFor   = 2 * time.Minute  // before a question here counts as a no
	// How long nothing is asked after a question that got no yes, and after a second one in a row. After a third, nothing is asked until
	// someone here lets it: or Hetu could ask until someone presses the wrong button.
	askRests = []time.Duration{time.Minute, 5 * time.Minute}
)

// A LiveEngine is a kind of thing this client can hold open.
type LiveEngine interface {
	// Offers is what is switched on here, and whether it can be used right now.
	Offers(ctx context.Context, s Settings) []Offer
	// Live runs until ctx ends or there is nothing left to show, and leaves nothing behind. Whatever comes from Hetu may be hostile. An
	// error that isn't a Trouble stays on this computer.
	Live(ctx context.Context, s Settings, id string, l Live) error
}

// Live is a job's two ends, for its engine.
type Live struct {
	Request json.RawMessage
	Do      <-chan json.RawMessage // each an object with a type that its rules name
	Ready   func()                 // it's open now
	Show    func(jpeg []byte)      // never blocks: a newer picture takes the place of one that waits. The engine doesn't touch the bytes afterwards
	Tell    func(Event)
	At      func(host string)                  // whose page is shown now, for the front on this computer
	Page    func(stamp string) ([]byte, error) // of the card this job is about: draw.go
}

// Event is something that happened, for the card.
type Event struct {
	Kind string `json:"kind"`
	Text string `json:"text,omitempty"`
	On   bool   `json:"on,omitempty"`
	Host string `json:"host,omitempty"`
	Why  string `json:"why,omitempty"`

	// Of something the page asks (chrome_asks.go).
	N       int      `json:"n,omitempty"`
	First   string   `json:"first,omitempty"` // what a prompt starts with
	Choices []Choice `json:"choices,omitempty"`
	At      int      `json:"at,omitempty"` // the choice it's on, or -1
}

// abilities is what this client asks for when it pairs. Hetu keeps it, and lets a computer offer nothing beyond it. A computer
// that was paired before one of them was there gets it by another code: renew.go.
var abilities = abilitiesOn(runtime.GOOS)

func abilitiesOn(system string) []string {
	if system == "windows" { // nothing there can ask about a tool of an MCP server yet, and a .cmd, such as npx, reads what it's given a second time
		return []string{"model", "browser", "open", "light", kindAgent, kindRender, kindDraw}
	}
	if system == "darwin" {
		return []string{"model", "browser", "open", "light", kindTool, kindAgent, kindRender, kindRead, kindDraw}
	}
	return []string{"model", "browser", "open", "light", kindTool, kindAgent, kindRead, kindDraw}
}

// liveEngines, like engines, is fixed here.
var liveEngines = map[string]LiveEngine{}

// live is the part of a job that only a live one has.
type live struct {
	rules liveRules
	do    chan json.RawMessage
	mu    sync.Mutex
	began time.Time // when Hetu's count began, by this computer's clock: the earliest that fits what has come so far
	last  int
	over  bool   // an "end" came
	shown []byte // the newest picture that hasn't gone yet
	fresh chan struct{}
	idle  *time.Timer // closes it; from when it was let open

	travels, told bool // it opened because of travel mode, and its first site is written down: travel.go
}

// liveRules is how one kind of live job differs from another.
type liveRules struct {
	do      []string      // the commands it takes
	late    time.Duration // a command this far behind is dropped
	idle    time.Duration // without anything done in it. 0: its engine ends it
	longest time.Duration // 0: no end but the engine's
	newest  bool          // only the newest command counts, for one that sets how things are. Nothing comes after an "end"
	next    time.Duration // how long a new one waits for the one before to close
	full    string        // when one of its kind is open already
}

// rulesOf: an engine that says nothing of its own has a browser's.
func rulesOf(engine LiveEngine) liveRules {
	if e, ok := engine.(interface{ rules() liveRules }); ok {
		return e.rules()
	}
	return liveRules{do: []string{"go", "input", "size", "look"}, late: tooLate, idle: liveIdle, longest: maxLiveFor, full: "One is open on that computer already. Close it first."}
}

// asker is an engine with a yes of its own at this computer, in place of the question each time. It gives the id to go on with.
type asker interface {
	allow(ctx context.Context, c *client, j *job) (string, error)
}

const nextLook = 50 * time.Millisecond

// takeLive is take, for these.
func (c *client) takeLive(j *job, engine LiveEngine) {
	if len(j.request) > maxDo {
		j.request = nil
	}
	rules := rulesOf(engine)
	room := maxDos
	if rules.newest {
		room = 1
	}
	j.live = &live{rules: rules, do: make(chan json.RawMessage, room), began: time.Now(), last: -1, fresh: make(chan struct{}, 1)}
	c.mu.Lock()
	if c.jobs[j.id] != nil {
		c.mu.Unlock()
		return
	}
	full := c.open[j.engine] >= maxLive // counted until its engine has ended, not only until Hetu stopped asking
	if !full {
		c.open[j.engine]++
	}
	if full && j.waited < rules.next { // the one before may be closing just now
		c.mu.Unlock()
		j.waited += nextLook
		time.AfterFunc(nextLook, func() {
			if c.ctx.Err() == nil {
				c.takeLive(j, engine)
			}
		})
		return
	}
	j.ctx, j.stop = context.WithCancelCause(c.ctx)
	c.jobs[j.id] = j
	c.mu.Unlock()
	if full {
		c.say(j, said{Error: rules.full, Offline: true})
		return
	}
	c.say(j, said{Took: true})
	c.countLive(j.engine, 0)
	go c.doLive(j, engine)
}

func (c *client) doLive(j *job, engine LiveEngine) {
	ctx, end := context.WithCancelCause(j.ctx)
	defer end(nil)
	defer c.countLive(j.engine, -1)
	go c.showAll(ctx, j, end)
	err := func() error {
		s, err := load()
		if err != nil {
			return err
		}
		what := c.whatOf(j)
		if !offered(ctx, engine, s, what) {
			return Trouble{"That isn’t switched on at that computer.", true}
		}
		if own, ok := engine.(asker); ok {
			if what, err = own.allow(ctx, c, j); err == nil {
				s, err = load() // with the yes in it
			}
		} else {
			err = c.mayOpen(ctx, j)
		}
		if j.live.travels {
			s.BrowserReads = false // an AI may read a page here only with someone's yes at this computer
		}
		if err != nil {
			return err
		}
		c.showAllowed()
		rules := j.live.rules
		if rules.longest > 0 {
			over := time.AfterFunc(rules.longest, func() { end(Trouble{"It was open for hours, so that computer closed it. Open it again.", false}) })
			defer over.Stop()
		}
		if rules.idle > 0 {
			idle := time.AfterFunc(rules.idle, func() { end(Trouble{"Nobody used it for a while, so that computer closed it. Open it again.", false}) })
			defer idle.Stop()
			j.live.mu.Lock()
			j.live.idle = idle
			j.live.mu.Unlock()
		}
		if j.engine == kindDraw { // it needs the graphics card for as long as it's open, so a friend's picture ends, and none begins
			defer c.main.friends.mine()()
		}
		return engine.Live(ctx, s, what, Live{
			Request: j.request, Do: j.live.do,
			Ready: func() { c.say(j, said{Ready: true}) },
			Show:  j.live.show,
			Tell:  func(e Event) { c.tellLive(j, e) },
			At: func(host string) {
				c.change(func(s *State) { s.Host = plain(cut(host, 253)) })
				c.travelled(j, host)
			},
			Page: func(stamp string) ([]byte, error) {
				b, status, err := c.fetch("/desk/client/draw/"+url.PathEscape(stamp), mostPage)
				if err == nil && status != http.StatusOK {
					err = errors.New("no page")
				}
				return b, err
			},
		})
	}()
	var why Trouble
	if j.ctx.Err() != nil && !errors.As(context.Cause(j.ctx), &why) { // Hetu closed it, or the line dropped
		return
	}
	if ctx.Err() != nil && errors.As(context.Cause(ctx), &why) {
		err = why
	}
	if err == nil {
		c.say(j, said{Done: true})
		return
	}
	if !errors.As(err, &why) {
		c.log("Something went wrong: %v", err)
		why = Trouble{"Something went wrong in the Hetu client.", false}
	}
	c.say(j, said{Error: why.Text, Offline: why.Offline})
}

// countLive tells the front what is open, so nobody has something running without seeing it.
func (c *client) countLive(engine string, more int) {
	c.change(func(s *State) { // which holds c.mu
		c.open[engine] += more
		if s.Live = c.open["browser"]; s.Live == 0 {
			s.Host = ""
		}
		if c.open["light"] == 0 {
			s.Lights = ""
		}
		if c.open[kindStrip] == 0 {
			s.Strip = ""
		}
		if c.open[kindDraw] == 0 {
			s.Drawn = ""
		}
	})
}

// whatOf is which of its engine's offers a job is for. A yes can change it.
func (c *client) whatOf(j *job) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return j.what
}

// mayOpen asks whoever is at this computer. Hetu can't answer for them, so someone who has broken into it can't open anything here unseen.
// It gives nil for a yes.
func (c *client) mayOpen(ctx context.Context, j *job) error {
	if asked, err := c.travels(j); asked {
		return err
	}
	return c.mayDo(ctx, j, j.engine, func(*State) {})
}

// mayDo is mayOpen for whatever has "until midnight". what: what that is kept for, an engine and maybe more after a space.
func (c *client) mayDo(ctx context.Context, j *job, what string, about func(*State)) error {
	c.mu.Lock()
	if time.Now().Before(c.allowed[what]) {
		c.mu.Unlock()
		return nil
	}
	c.mu.Unlock()
	got, err := c.question(ctx, j, about)
	if err == nil && got == "today" {
		y, m, d := time.Now().Date()
		c.mu.Lock()
		c.allowed[what] = time.Date(y, m, d+1, 0, 0, 0, 0, time.Local)
		c.mu.Unlock()
	}
	return err
}

var errNoYes = Trouble{"Nobody at that computer said yes.", true}

// question puts one to whoever is here, and gives "once" or "today" for a yes. about: what it's about, for the front. For
// anything but a browser and a card to draw only "once" is a yes.
func (c *client) question(ctx context.Context, j *job, about func(*State)) (string, error) {
	c.mu.Lock()
	byTyping := c.tell == nil && c.write != nil && j.engine == kindRender // only this one can be put in words in a plain window
	if c.tell == nil && !byTyping {
		c.mu.Unlock()
		return "", Trouble{"That computer has to ask someone first, and only the Hetu app can do that.", true}
	}
	if c.asking {
		c.mu.Unlock()
		return "", Trouble{"That computer is asking about something else just now. Answer that first.", true}
	}
	if c.now.Held {
		c.mu.Unlock()
		if byTyping {
			return "", Trouble{"Hetu asked that computer several times. It asks again once the Hetu client there was started again.", true}
		}
		return "", Trouble{"Hetu asked that computer several times. Let it ask again in the Hetu menu there.", true}
	}
	if left := time.Until(c.refused); left > 0 {
		c.mu.Unlock()
		n := int(left/time.Minute) + 1
		return "", Trouble{fmt.Sprintf("Nobody at that computer said yes just now. Try again in %d %s.", n, plural(n, "minute")), true}
	}
	c.asks++
	n, answer := c.asks, make(chan string, 1)
	c.answer, c.asking = answer, true
	c.mu.Unlock()
	c.say(j, said{Asks: true})
	c.change(func(s *State) { about(s); s.By, s.Link = visible(j.by.Name), j.by.link(c.to.Hetu); s.Ask = n })
	if byTyping {
		c.askTyped()
	}
	got := ""
	select {
	case <-ctx.Done(): // Hetu took it back. That counts too, or it could bring the question up again and again
	case <-time.After(askFor):
	case got = <-answer:
	}
	yes := got == "once" || got == "today" && (j.engine == "browser" || j.engine == kindDraw)
	c.change(func(s *State) { // which holds c.mu
		s.By, s.Link = "", ""
		s.Draws, s.Ask, s.File, s.Size, s.In, s.Still, s.Scene, s.Card, s.Lamps, s.Tool, s.From, s.Given, c.answer, c.asking = false, 0, "", "", "", false, nil, "", "", "", "", nil, nil, false
		c.number = ""
		if yes {
			c.noes = 0
		} else if c.noes++; c.noes > len(askRests) {
			s.Held = true
		} else {
			c.refused = time.Now().Add(askRests[c.noes-1])
		}
	})
	if yes {
		return got, nil
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	return "", errNoYes
}

// reply takes what someone pressed: "once", "today" or "no", and which question that was for.
func (c *client) reply(pressed string) {
	what, which, _ := strings.Cut(pressed, " ")
	c.mu.Lock()
	defer c.mu.Unlock()
	if n, err := strconv.Atoi(which); err != nil || n != c.asks || c.answer == nil {
		return
	}
	c.answer <- what
	c.answer = nil
}

// askFirst takes back "today", and lets Hetu ask again after it asked too often.
func (c *client) askFirst() {
	c.change(func(s *State) { // which holds c.mu
		clear(c.allowed)
		s.Held, c.noes, c.refused = false, 0, time.Time{}
	})
	c.showAllowed()
}

// showAllowed tells the front whether something may open here without a question.
func (c *client) showAllowed() {
	c.change(func(s *State) { // which holds c.mu
		s.Allowed = false
		for _, until := range c.allowed {
			s.Allowed = s.Allowed || time.Now().Before(until)
		}
	})
}

// command passes on one thing someone did. at: how long after the job began Hetu sent it, in milliseconds. After a stall everything
// comes at once, and a press meant for what was on the screen then would land on something else now. So what is late is dropped, all but a
// new size: without it, every later press would land in the wrong place.
func (c *client) command(id string, n int, at int64, do json.RawMessage) {
	c.mu.Lock()
	j := c.jobs[id]
	c.mu.Unlock()
	if j == nil || j.live == nil || len(do) > maxDo {
		return
	}
	var what struct{ Type string }
	if json.Unmarshal(do, &what) != nil || !slices.Contains(j.live.rules.do, what.Type) {
		return
	}
	at = min(max(at, 0), maxLiveFor.Milliseconds()*2)
	l, sent := j.live, time.Duration(at)*time.Millisecond
	l.mu.Lock()
	if n <= l.last {
		l.mu.Unlock()
		return
	}
	l.last = n
	if b := time.Now().Add(-sent); b.Before(l.began) {
		l.began = b
	}
	late := time.Since(l.began)-sent > l.rules.late
	if l.idle != nil && !late && what.Type != "size" && what.Type != "look" {
		if l.idle.Stop() { // one that went off already is closing it
			l.idle.Reset(l.rules.idle)
		}
	}
	if l.rules.newest {
		defer l.mu.Unlock()
		if l.over || late && what.Type != "end" {
			return
		}
		select { // the one that waits is out of date
		case <-l.do:
		default:
		}
		l.do <- do // there is room: only this puts anything in, and holds l.mu
		l.over = what.Type == "end"
		return
	}
	l.mu.Unlock()
	if late && what.Type != "size" && what.Type != "look" {
		return
	}
	select {
	case l.do <- do:
	default:
		c.log("Too much waited for %s, so it was closed.", j.engine)
		j.stop(Trouble{"It stopped responding on that computer. Open it again.", false})
	}
}

func (l *live) show(jpeg []byte) {
	if len(jpeg) > maxShown || !bytes.HasPrefix(jpeg, []byte{0xff, 0xd8, 0xff}) {
		return
	}
	l.mu.Lock()
	l.shown = jpeg
	l.mu.Unlock()
	select {
	case l.fresh <- struct{}{}:
	default:
	}
}

func (c *client) tellLive(j *job, e Event) {
	most := 2000
	switch e.Kind {
	case "copied", "taken", "read":
		most = mostCopied
	case "pictured":
		most = mostPiece
	}
	e.Kind, e.Text, e.Host, e.Why = cut(e.Kind, 20), cut(e.Text, most), cut(e.Host, 253), cut(e.Why, 40)
	c.say(j, said{Event: &e})
}

func cut(s string, most int) string {
	if utf8.RuneCountInString(s) > most {
		s = string([]rune(s)[:most])
	}
	return strings.ToValidUTF8(s, "")
}

// showAll posts the pictures, one at a time, so a slow connection gets fewer of them and never an old one.
func (c *client) showAll(ctx context.Context, j *job, end context.CancelCauseFunc) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-j.live.fresh:
		}
		j.live.mu.Lock()
		jpeg := j.live.shown
		j.live.shown = nil
		j.live.mu.Unlock()
		if jpeg == nil {
			continue
		}
		began := time.Now()
		switch status := c.postPicture(ctx, j.id, jpeg); {
		case status == http.StatusUnauthorized:
			c.end(errRemoved)
			return
		case status == http.StatusNotFound: // nobody waits for it any more
			c.drop(j.id)
			return
		case status == http.StatusRequestEntityTooLarge:
			end(Trouble{"Hetu’s web server doesn’t let the pictures through yet. Its nginx site needs an update.", false})
			return
		case status != http.StatusOK: // busy, or the network: this one goes again unless a newer one came
			j.live.mu.Lock()
			if j.live.shown == nil {
				j.live.shown = jpeg
			}
			j.live.mu.Unlock()
			select {
			case j.live.fresh <- struct{}{}:
			default:
			}
			sleep(ctx, time.Second)
		}
		sleep(ctx, 100*time.Millisecond-time.Since(began))
	}
}

func sleep(ctx context.Context, d time.Duration) {
	if d <= 0 {
		return
	}
	select {
	case <-time.After(d):
	case <-ctx.Done():
	}
}

// postPicture gives 0 when there was no answer.
func (c *client) postPicture(ctx context.Context, id string, jpeg []byte) int {
	ctx, stop := context.WithTimeout(ctx, 20*time.Second)
	defer stop()
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, c.to.Hetu+"/desk/client/live/"+url.PathEscape(id), bytes.NewReader(jpeg))
	if err != nil {
		return 0
	}
	r.Header.Set("content-type", "image/jpeg")
	r.Header.Set("authorization", "Bearer "+c.to.Token)
	a, err := hetuWeb.Do(r)
	if err != nil {
		return 0
	}
	defer a.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(a.Body, 1<<16)) // so the connection can be used again
	return a.StatusCode
}

// waitLive lets the engines clean up after themselves before the service ends.
func (c *client) waitLive() {
	for until := time.Now().Add(8 * time.Second); time.Now().Before(until); time.Sleep(20 * time.Millisecond) {
		c.mu.Lock()
		n := 0
		for _, more := range c.open {
			n += more
		}
		c.mu.Unlock()
		if n == 0 {
			return
		}
	}
}

// closeLive closes those that were switched off here since, and all of one kind when someone at this computer said so. After that no
// browser opens again without a question.
func (c *client) closeLive(kind string) {
	s, err := load()
	for name, engine := range liveEngines {
		if name == kind || err != nil || !slices.ContainsFunc(engine.Offers(c.ctx, s), func(o Offer) bool { return o.On }) {
			c.mu.Lock()
			maps.DeleteFunc(c.allowed, func(what string, _ time.Time) bool { return what == name || strings.HasPrefix(what, name+" ") })
			c.mu.Unlock()
		}
	}
	c.showAllowed()
	c.mu.Lock()
	type one struct {
		j    *job
		what string
	}
	open := []one{}
	for _, j := range c.jobs {
		if j.live != nil {
			open = append(open, one{j, j.what})
		}
	}
	c.mu.Unlock()
	for _, o := range open {
		if o.j.engine == kind || err != nil || !offered(c.ctx, liveEngines[o.j.engine], s, o.what) {
			o.j.stop(Trouble{"Closed at that computer.", false})
		}
	}
}

func offered(ctx context.Context, engine LiveEngine, s Settings, id string) bool {
	return slices.ContainsFunc(engine.Offers(ctx, s), func(o Offer) bool { return o.ID == id && o.On })
}

// endLive closes all of them. A line that dropped can't show anything, and nobody could close them through it.
func (c *client) endLive() {
	c.mu.Lock()
	ids := []string{}
	for id, j := range c.jobs {
		if j.live != nil {
			ids = append(ids, id)
		}
	}
	c.mu.Unlock()
	for _, id := range ids {
		c.drop(id)
	}
}
