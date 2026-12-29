package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"math"
	random "math/rand/v2"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// The line to Hetu. The client calls out and keeps the call open; jobs come down it, and answers go back as small posts. Nothing here
// listens, so nothing on the network can reach this computer through it. What it has to do is in ../client/CONTRACT.md.

const (
	maxBody  = 48 << 10 // Hetu's web server takes 64 KB at once
	maxPiece = 4000
	bigLine  = 16 << 20 // of one line from Hetu itself: six pictures for a clip are 14 MB
	// This computer's own limits. Hetu has limits too, but these hold even if someone else got hold of its server.
	maxJobs = 20
	maxTime = 10 * time.Minute
	maxText = 400_000

	gather = 400 * time.Millisecond // pieces of an answer wait this long for the next post: 150 a minute, where nginx takes 600 from one address
	quiet  = time.Minute            // a line without a sign for this long is given up: after sleep, or a network that went away
	look   = 2 * time.Second        // how often to see whether what's shared changed
)

var (
	errRemoved  = errors.New("removed")
	errReplaced = errors.New("replaced")
	errStopped  = errors.New("stopped")

	// One call to a connection, so one that died in sleep is never shared by the others.
	hetuWeb = &http.Client{Transport: &http.Transport{Proxy: http.ProxyFromEnvironment, IdleConnTimeout: 30 * time.Second, TLSHandshakeTimeout: 15 * time.Second, Protocols: onlyHTTP1()}, CheckRedirect: noRedirect}
)

func onlyHTTP1() *http.Protocols {
	p := new(http.Protocols)
	p.SetHTTP1(true)
	return p
}

// hetuAddress is an address Hetu may be at: https, or this computer itself, for trying things out.
func hetuAddress(text string) (string, error) {
	if !strings.Contains(text, "://") {
		text = "https://" + text
	}
	u, err := url.Parse(text)
	if err != nil || u.User != nil || u.Hostname() == "" || !(u.Scheme == "https" || u.Scheme == "http" && thisComputer(u)) {
		return "", errors.New("Hetu’s address has to start with https://")
	}
	return u.Scheme + "://" + u.Host, nil
}

func post(ctx context.Context, to, token string, body []byte, into any) (int, error) {
	ctx, stop := context.WithTimeout(ctx, 20*time.Second)
	defer stop()
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, to, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	r.Header.Set("content-type", "application/json")
	if token != "" {
		r.Header.Set("authorization", "Bearer "+token)
	}
	a, err := hetuWeb.Do(r)
	if err != nil {
		return 0, err
	}
	defer a.Body.Close()
	_ = json.NewDecoder(io.LimitReader(a.Body, 1<<20)).Decode(into) // without words, the status is enough
	return a.StatusCode, nil
}

// said is one thing told about a job, in the words of the contract.
type said struct {
	Job     string  `json:"job"`
	N       int     `json:"n"`
	Took    bool    `json:"took,omitempty"`
	Begins  bool    `json:"begins,omitempty"` // Google is asked as soon as Hetu has heard this; or a model's first piece came
	Status  int     `json:"status,omitempty"` // Google's
	Ready   bool    `json:"ready,omitempty"`  // a live job is open now
	Asks    bool    `json:"asks,omitempty"`   // someone at this computer has to say yes to it first
	Event   *Event  `json:"event,omitempty"`
	Text    string  `json:"text,omitempty"`
	New     bool    `json:"new,omitempty"`  // with text: what came before it was said on the way, and this begins the answer over
	Lost    bool    `json:"lost,omitempty"` // the conversation to go on with isn’t here
	Done    bool    `json:"done,omitempty"`
	Tokens  *Tokens `json:"tokens,omitempty"`
	Cut     bool    `json:"cut,omitempty"`
	Error   string  `json:"error,omitempty"`
	Offline bool    `json:"offline,omitempty"`
	Needs   string  `json:"needs,omitempty"` // with an error: "limit", the day's answers are used up
	Sums    string  `json:"sums,omitempty"`  // Claude Code sums a long conversation up: "begins", "done" with the tokens before and after, or "failed"
	From    int     `json:"from,omitempty"`
	To      int     `json:"to,omitempty"`
	Held    int     `json:"held,omitempty"` // with done: the tokens a saved conversation takes
	Size    int64   `json:"size,omitempty"` // of a clip that went to Hetu in parts, and its SHA-256
	SHA     string  `json:"sha,omitempty"`

	heard chan<- itsYes // where Hetu's answer to this goes. It's sent alone
}

func (s said) last() bool { return s.Done || s.Lost || s.Error != "" }

type job struct {
	from             *client // the line it came down
	id, engine, what string
	request          json.RawMessage
	by               askedBy
	live             *live         // for one that stays open: live.go
	waited           time.Duration // for the one before it to close
	n                int           // what the next thing said about it is numbered
	ctx              context.Context
	stop             context.CancelCauseFunc
}

type waiting struct {
	job  *job
	what said
}

type client struct {
	to  Settings // the Hetu it's paired with, as it was at the start
	log func(format string, a ...any)
	ctx context.Context
	end context.CancelCauseFunc

	mu   sync.Mutex
	jobs map[string]*job
	busy sync.WaitGroup // what looks at the settings and the lamps, so it's over when stay is
	open map[string]int // live jobs whose engine is running, by engine
	// What someone at this computer said about live jobs. It's forgotten when the service ends.
	allowed map[string]time.Time // by engine: until when it opens without a question
	refused time.Time            // until when nothing is asked
	noes    int                  // questions in a row that got no yes
	asks    int                  // the number of the last question
	asking  bool                 // one question at a time
	answer  chan string          // to the question under way
	out     []waiting
	wake    chan struct{} // something to send
	turns   chan *job     // one at a time: two models side by side would crowd each other out of memory
	others  queue         // from other Hetus: these wait until turns is empty

	offering  sync.Mutex
	told      string
	toldKeeps bool
	toldNews  []string

	newsAt map[string][]time.Time // when there was news, in the last hour, by kind
	newsN  int

	tell func(State) // for a front that shows it; may be nil
	over bool        // nothing is told after this
	now  State

	enough  context.CancelCauseFunc // ends the answer under way
	forMore bool                    // which is for another Hetu

	// The line to Hetu itself. A second one, to the offline program on this computer, shares its turns and shows its answers there.
	main *client
	own  bool // with home: that program has the boards that live here alone, which get models of their own: own.go
	home bool // this line is that second one. Any other that isn't main goes to another Hetu: more.go
	kept keeper

	using    *using               // the tool of an MCP server that is in use
	toolNoes map[string]time.Time // by tool: until when it isn't asked about again

	opener *opener // of files in programs; only the main line has one

	renders renders // with Blender

	stills   stills     // one picture of a card's file: still.go
	graphics sync.Mutex // a picture that is made and one that is rendered don't share the graphics card

	friends lending // a picture for a friend, which gives way to all of the person's own: lent.go

	copying chan struct{} // one file at a time comes in, and so many parts go back: keep.go
	giving  chan struct{}
	handing chan struct{} // one file for an AI at a time: hand.go

	numbers  travelNumbers // for travel mode: travel.go
	travelIs string

	agents agents // Claude Code at work for cards
	day    showing
	models string // the models in it, to say when they change

	google  chan struct{} // so many at once ask Google
	askings []*asking
	// For a question in a window without buttons: what writes there, the words of the question, and the number that says yes to it.
	write  func(string)
	words  string
	number string
}

// SceneAsked is what a front needs to ask about a render of a scene. It writes the words itself.
type SceneAsked struct {
	Name  string `json:"name"`
	First int    `json:"first"`
	Last  int    `json:"last"`
	Wide  int    `json:"wide"`
	High  int    `json:"high"`
	Hours int    `json:"hours"`           // it's stopped after that many
	Sends bool   `json:"sends,omitempty"` // its pictures may go to Hetu
}

// State is what the service is doing, for a front to show.
type State struct {
	State string `json:"state"` // connecting, connected, or how it ended: stopped, removed, replaced
	Name  string `json:"name"`
	Model string `json:"model"`           // what is answering, if anything is
	For   string `json:"for,omitempty"`   // and which other Hetu it's for
	Line  int    `json:"line,omitempty"`  // answers that models here still owe: the one under way, those that wait, and what Hetu hasn't heard yet
	Back  int    `json:"back,omitempty"`  // parts of kept files on their way to Hetu, because someone opened one
	Hand  int    `json:"hand,omitempty"`  // files for an AI that are on their way here
	Newer string `json:"newer,omitempty"` // the version that is out, if this one is older
	Ready bool   `json:"ready,omitempty"` // and Hetu has it signed, so a front may offer to put it in place
	Live  int    `json:"live,omitempty"`  // how many live jobs are open, such as browsers
	Host  string `json:"host,omitempty"`  // whose page it shows

	Ask     int  `json:"ask,omitempty"`     // the number of a question: may Hetu open a browser here?
	Allowed bool `json:"allowed,omitempty"` // it opens without one, until midnight
	Held    bool `json:"held,omitempty"`    // it asked too often, and may not until someone here lets it

	By   string `json:"by,omitempty"`   // who asks that question, as Hetu names it: a card, or an AI
	Link string `json:"link,omitempty"` // and the card's address there

	File string `json:"file,omitempty"` // the question is whether to open this file, of this size, in this program
	Size string `json:"size,omitempty"`
	In   string `json:"in,omitempty"`

	Card   string `json:"card,omitempty"`   // the question is whether this card may change the lamps here, as Hetu names it
	Lamps  string `json:"lamps,omitempty"`  // and which ones
	Lights string `json:"lights,omitempty"` // the card that changes them now
	Strip  string `json:"strip,omitempty"`  // the card that plays on the LED strip now

	Draws bool   `json:"draws,omitempty"` // the question is whether to draw a card here for another screen
	Drawn string `json:"drawn,omitempty"` // the card that is drawn here now

	Tool  string   `json:"tool,omitempty"`  // the question is whether this tool may be used
	From  string   `json:"from,omitempty"`  // of this server
	Given []string `json:"given,omitempty"` // with this, a line for each field
	Using string   `json:"using,omitempty"` // the tool in use now
	Used  string   `json:"used,omitempty"`  // the last one that was used without a question

	// The question is whether to render this scene that was added here.
	Scene     *SceneAsked `json:"scene,omitempty"`
	Rendering string      `json:"rendering,omitempty"` // what Blender renders now, in words: "Valley, 12 of 40 frames". "render" stops it

	Lent string `json:"lent,omitempty"` // whom a picture is made for now, as the person here calls them. "lent" stops it

	Google string `json:"google,omitempty"` // what Google is asked for now: "a picture"
	Agreed bool   `json:"agreed,omitempty"` // someone said yes to this computer's code in Hetu's Settings

	Still bool `json:"still,omitempty"` // the question about File is whether to render a picture of it, not to open it

	Show   int `json:"show,omitempty"`   // Hetu asks to open Settings at the number of answers in chats: which time this is. Not after ten seconds
	Agents int `json:"agents,omitempty"` // how many answers Claude Code is working on, in cards’ chats and about boards

	Files  []Opened `json:"files,omitempty"`  // from File cards, open in programs here
	Unsent int      `json:"unsent,omitempty"` // files that ended with a save Hetu doesn't have
	Last   string   `json:"last,omitempty"`   // the last one that opened without a question

	Others []Other `json:"others,omitempty"` // other Hetus that get this computer's models

	Travel string `json:"travel,omitempty"` // the last day of travel mode, while it's on

	News []News `json:"news,omitempty"` // the last things to show a notification for: news.go
}

// later: whether version a, such as 1.10.0, came after b. Anything else than three numbers didn't.
func later(a, b string) bool {
	x, y := numbers(a), numbers(b)
	return x != nil && y != nil && slices.Compare(x, y) > 0
}

func numbers(v string) (n []int) {
	parts := strings.Split(strings.TrimSpace(v), ".")
	for _, p := range parts {
		i, err := strconv.ParseUint(p, 10, 16)
		if err != nil || len(parts) != 3 {
			return nil
		}
		n = append(n, int(i))
	}
	return n
}

func (c *client) change(f func(*State)) {
	c.mu.Lock()
	defer c.mu.Unlock()
	was := c.now
	if f(&c.now); !reflect.DeepEqual(c.now, was) && c.tell != nil && !c.over {
		c.tell(c.now)
	}
}

// counts keeps a job in one of the numbers of State until it's over: said to Hetu, stopped, or its line ended.
func (c *client) counts(j *job, in func(*State) *int) {
	c.main.change(func(s *State) { *in(s)++ })
	context.AfterFunc(j.ctx, func() { c.main.change(func(s *State) { *in(s)-- }) })
}

// stay connects and does jobs until told to stop. It gives why it ended: errRemoved (cut off in Settings), errReplaced (started again
// elsewhere) or errStopped.
//
// tell hears each change of state. halt takes what someone pressed: "stop" stops the answer under way, "close" closes a browser that is open,
// "tools" ends the use of a tool and keeps the tools stopped,
// "agents" stops Claude Code in cards’ chats, "cards" stops drawing a card for another screen, "lent" stops a friend's picture, "render" stops the render or picture being rendered, "lights" gives the lamps and the LED strip back and keeps them so, "asleep" does it until "awake", "ask" takes back "today" and lets Hetu ask again, "end" with a job ends a file that is open in a program,
// "shows" says that the front can open its Settings when State.Show asks, "shut" that the window it opened for that was closed,
// and "once", "today" and "no" with a number answer a question. Both may be nil. Without a front, write shows a question in a plain window,
// and what halt takes is what was typed there. It's nil where nobody could see it.
func stay(ctx context.Context, s Settings, log func(format string, a ...any), tell func(State), halt <-chan string, write func(string)) error {
	c := &client{to: s, log: log, tell: tell, write: write, allowed: map[string]time.Time{}, toolNoes: map[string]time.Time{}, open: map[string]int{}, turns: make(chan *job, 3*maxJobs), others: queue{more: make(chan struct{}, 1)}, kept: keeper{wake: make(chan struct{}, 1)}}
	c.main = c
	c.google = make(chan struct{}, googleAtOnce)
	c.copying, c.giving, c.handing = make(chan struct{}, 1), make(chan struct{}, 3), make(chan struct{}, 1)
	c.opener = newOpener(c)
	c.ctx, c.end = context.WithCancelCause(ctx)
	defer c.end(errStopped)
	if dir, err := browserDir(); err == nil {
		_ = os.RemoveAll(dir) // a browser's, if a crash left one behind
		_ = os.RemoveAll(filepath.Join(filepath.Dir(dir), "drawing"))
	}
	sweepStills()
	sweepPaintings()
	go c.work()
	go c.keepBoards()
	go c.watchHome(homeDir, false)
	go c.watchHome(mineDir, true)
	go c.watchMore()
	go c.watchFigures()
	go c.watchPlans()
	c.busy.Go(c.keepChatsShort)
	c.busy.Go(c.keepHandsShort)
	c.busy.Go(c.keepLentShort)
	c.busy.Go(func() { lights.wake(c.ctx, s) })
	c.busy.Go(func() { strips.wake(c.ctx, s) })
	c.opener.busy.Go(c.opener.watch)
	c.busy.Go(func() {
		for {
			select {
			case what := <-halt:
				if write != nil {
					c.typed(what)
					continue
				}
				switch what {
				case "close":
					c.closeLive("browser")
				case "cards":
					c.closeLive(kindDraw)
				case "lights":
					lights.halt()
					strips.halt()
					c.closeLive("light")
					c.closeLive(kindStrip)
				case "asleep":
					lights.asleep.Store(true)
					strips.asleep.Store(true)
					c.closeLive("light")
					c.closeLive(kindStrip)
				case "awake":
					lights.asleep.Store(false)
					strips.asleep.Store(false)
				case "tools":
					c.haltTools()
				case "google":
					c.haltGoogle()
				case "render":
					c.renders.halt()
					c.haltStill("Stopped at that computer.")
				case "lent":
					c.friends.halt()
				case "agents":
					c.agents.halt(Trouble{"Stopped at that computer.", false}, nil)
				case "ask":
					c.askFirst()
				case "shows":
					c.canShow()
				case "shut":
					c.shut()
				case "stop":
					c.halt()
				default:
					if job, ok := strings.CutPrefix(what, "end "); ok {
						go c.opener.finish(job, "Ended at that computer.", true)
					} else {
						c.reply(what)
					}
				}
			case <-c.ctx.Done():
				return
			}
		}
	})
	why := c.connect()
	c.end(why)
	c.waitLive()
	c.busy.Wait()
	c.opener.wait()
	c.mu.Lock()
	c.over = true // how it ended is the last thing a front hears
	c.mu.Unlock()
	return why
}

// connect holds this one line until it ends.
func (c *client) connect() error {
	c.jobs, c.wake = map[string]*job{}, make(chan struct{}, 1)
	go c.sendAll()
	if c == c.main {
		c.busy.Go(c.watchShared)
	} else {
		go c.watchShared()
	}
	c.change(func(s *State) { s.State, s.Name = "connecting", c.to.Name })

	run := rand.Text()[:16]
	for tries := 0; c.ctx.Err() == nil; tries++ {
		up := c.hold(run)
		if c.ctx.Err() != nil {
			break
		}
		c.change(func(s *State) { s.State = "connecting" })
		if up {
			tries = 0
			c.log("Lost the connection. Trying again.")
		} else if c.home && tries >= 3 {
			return errStopped // the offline program is gone, whatever its file says
		} else if tries == 0 {
			c.log("Can’t reach %s just now. Trying again until it answers.", host(c.to.Hetu))
		}
		seconds := math.Min(math.Pow(2, float64(tries)), 60) * (0.5 + random.Float64()/2)
		c.rest(time.Duration(seconds * float64(time.Second)))
	}
	if why := context.Cause(c.ctx); errors.Is(why, errRemoved) || errors.Is(why, errReplaced) {
		return why
	}
	return errStopped
}

func (c *client) rest(d time.Duration) {
	select {
	case <-time.After(d):
	case <-c.ctx.Done():
	}
}

// hold makes the call and reads it until it ends. up: Hetu answered it.
func (c *client) hold(run string) (up bool) {
	ctx, hangUp := context.WithCancel(c.ctx)
	defer hangUp()
	silent := time.AfterFunc(quiet, hangUp)
	defer silent.Stop()
	defer c.endLive()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, c.to.Hetu+"/desk/client/jobs?run="+run, nil)
	if err != nil {
		return false
	}
	r.Header.Set("authorization", "Bearer "+c.to.Token)
	a, err := hetuWeb.Do(r)
	if err != nil {
		return false
	}
	defer a.Body.Close()
	if a.StatusCode == http.StatusUnauthorized {
		c.end(errRemoved)
	}
	if a.StatusCode != http.StatusOK {
		return false
	}
	lines := bufio.NewScanner(a.Body)
	if c == c.main {
		lines.Buffer(nil, bigLine)
	} else {
		lines.Buffer(nil, maxLine)
	}
	for lines.Scan() {
		silent.Reset(quiet)
		text, ok := bytes.CutPrefix(lines.Bytes(), []byte("data: "))
		if !ok {
			continue
		}
		var d struct {
			Type, Name, Latest, Job, Engine, ID string
			What                                string
			Update                              bool
			Request, Do                         json.RawMessage
			By                                  askedBy
			N                                   int
			At                                  int64
			Chats                               []string
			Kind, Card                          string // of news
			Shut, Other                         bool
		}
		if json.Unmarshal(text, &d) != nil {
			return up
		}
		if (c.another() || c.own) && !slices.Contains([]string{"hello", "job", "stop", "removed", "replaced"}, d.Type) {
			continue
		}
		switch d.Type {
		case "hello":
			up = true
			u, _ := url.Parse(c.to.Hetu)
			newer := ""
			if !c.another() && later(d.Latest, version) {
				newer = fmt.Sprintf(" Version %s is out; this is %s. Get it in Hetu’s Settings.", d.Latest, version)
			}
			c.log("Connected to %s as %s.%s", u.Host, d.Name, newer)
			c.change(func(s *State) { s.State, s.Name = "connected", d.Name })
			if c == c.main { // the offline program is as old as the app it came in
				c.change(func(s *State) {
					if s.Newer = ""; newer != "" {
						s.Newer = d.Latest
					}
					s.Ready = s.Newer != "" && d.Update && takesUpdates()
				})
			}
			go c.offer(true)
			c.kept.soon()
		case "boards":
			c.kept.soon()
		case "job":
			j := &job{from: c, id: d.Job, engine: d.Engine, what: d.ID, request: d.Request, by: d.By}
			if engine, ok := liveEngines[d.Engine]; ok && c == c.main { // the offline program gets none
				c.takeLive(j, engine)
			} else if d.Engine == "open" && c == c.main {
				c.takeOpen(j)
			} else if d.Engine == kindTool && c == c.main {
				c.takeTool(j)
			} else if d.Engine == kindRender && c == c.main {
				c.takeRender(j)
			} else if d.Engine == kindStill && c == c.main {
				c.takeStill(j)
			} else if d.Engine == kindAgent && c == c.main {
				c.takeAgent(j)
			} else if d.Engine == kindGoogle && c == c.main {
				c.takeGoogle(j)
			} else if d.Engine == kindKeep && c == c.main {
				c.takeKeep(j)
			} else if d.Engine == kindHand && c == c.main {
				c.takeHand(j)
			} else if d.Engine == kindLent && c == c.main {
				c.takeLent(j)
			} else {
				c.take(j)
			}
		case "news":
			if c == c.main {
				c.takeNews(d.Kind, askedBy{Card: d.Card, Name: d.Name}, d.Shut, d.Other, d.N)
			}
		case "forget":
			if c == c.main {
				c.busy.Go(func() { c.forgetThese(d.Chats) })
			}
		case "travel":
			if c == c.main {
				c.busy.Go(func() { c.takeTravel(d.Job, d.Do) })
			}
		case "show":
			if c == c.main && d.What == "agent-day" {
				c.showDay(time.Now())
			}
		case "do":
			c.command(d.Job, d.N, d.At, d.Do)
		case "stop":
			c.drop(d.Job)
			if c == c.main {
				go c.opener.finish(d.Job, "", false)
			}
		case "removed":
			c.end(errRemoved)
		case "replaced":
			c.end(errReplaced)
		}
	}
	return up
}

// ---------- jobs ----------

func (c *client) take(j *job) {
	c.mu.Lock()
	if c.jobs[j.id] != nil {
		c.mu.Unlock()
		return
	}
	most := maxJobs
	if c.another() {
		most = moreJobs
	}
	full := len(c.jobs) >= most
	j.ctx, j.stop = context.WithCancelCause(c.ctx)
	c.jobs[j.id] = j
	c.mu.Unlock()
	if full {
		c.say(j, said{Error: fmt.Sprintf("This computer has %d questions waiting already.", most), Offline: true})
		return
	}
	if !c.another() { // another Hetu could keep an update here waiting with these
		c.counts(j, func(s *State) *int { return &s.Line })
	}
	c.say(j, said{Took: true})
	if c.another() {
		c.main.others.add(j)
		return
	}
	defer c.main.needed()
	select {
	case c.turns <- j:
	default: // jobs that were stopped may still stand in line
		c.say(j, said{Error: fmt.Sprintf("This computer has %d questions waiting already.", most), Offline: true})
	}
}

func (c *client) work() {
	for {
		var j *job
		select {
		case j = <-c.turns:
		default:
			if j = c.others.next(); j != nil {
				break
			}
			select {
			case <-c.ctx.Done():
				return
			case j = <-c.turns:
			case <-c.others.more:
				continue
			}
		}
		if j.ctx.Err() == nil {
			j.from.do(j)
		}
	}
}

func (c *client) do(j *job) {
	defer c.main.friends.mine()()
	start, what := time.Now(), j.engine
	most, long := maxText, maxTime
	if c.another() {
		most, long = moreText, moreTime
	}
	ctx, stop := context.WithTimeoutCause(j.ctx, long, Trouble{"It took too long, so this computer stopped it.", false})
	ctx, enough := context.WithCancelCause(ctx)
	defer stop()
	defer enough(nil)
	c.main.mu.Lock()
	c.main.enough, c.main.forMore = enough, c.another()
	c.main.mu.Unlock()
	if len(c.main.turns) > 0 { // it came just now
		c.main.needed()
	}
	defer c.main.change(func(s *State) { s.Model, s.For = "", "" })
	size := 0
	if j.engine == kindPicture && !c.another() {
		most = maxSent
	}
	done, err := func() (Done, error) {
		engine, known := engines[j.engine]
		if !known && !c.another() && !c.own { // mayAnswer and ownAnswer refuse all but one
			return Done{}, Trouble{"That needs a newer Hetu client.", true}
		}
		if j.engine == kindPicture {
			if !c.main.graphics.TryLock() {
				return Done{}, Trouble{"Blender is rendering on that computer just now. Try again when it’s done.", true}
			}
			defer c.main.graphics.Unlock()
		}
		s, err := load()
		if err != nil {
			return Done{}, err
		}
		whose := ""
		if c.another() {
			if s, err = c.mayAnswer(ctx, j); err != nil {
				return Done{}, err
			}
			whose = host(c.to.Hetu)
		} else if c.own {
			if s, err = ownAnswer(ctx, j); err != nil {
				return Done{}, err
			}
		}
		for _, x := range s.Shared {
			if x.ID == j.what {
				what = x.Model
				c.main.change(func(s *State) { s.Model, s.For = x.Model, whose })
				if c.home && x.Place == claudePlace && !claudeInReach(ctx) {
					return Done{}, errClaudeAway
				}
			}
		}
		return engine.Run(ctx, s, j.what, j.request, func(text string) {
			if size += utf8.RuneCountInString(text); size > most {
				enough(Trouble{"The answer got too long, so this computer stopped it.", false})
			}
			if ctx.Err() != nil {
				return
			}
			if text == "" {
				c.say(j, said{Begins: true})
			}
			for r := []rune(text); len(r) > 0; r = r[min(len(r), maxPiece):] {
				c.say(j, said{Text: string(r[:min(len(r), maxPiece)])})
			}
		})
	}()
	if j.ctx.Err() != nil { // stopped from Hetu, which waits for nothing more
		return
	}
	var why Trouble
	if ctx.Err() != nil && errors.As(context.Cause(ctx), &why) {
		err = why
	}
	if ctx.Err() == nil && c.another() {
		err = c.fixed(err)
	}
	if err == nil {
		c.say(j, said{Done: true, Tokens: &done.Tokens, Cut: done.Cut})
		c.log("Answered with %s in %.1f s.", what, time.Since(start).Seconds())
		return
	}
	if !errors.As(err, &why) {
		c.log("Something went wrong: %v", err)
		why = Trouble{"Something went wrong in the Hetu client.", false}
	} else {
		c.log("%s", why.Text)
	}
	c.say(j, said{Error: why.Text, Offline: why.Offline})
}

// halt stops the answer under way, because someone at this computer said so.
func (c *client) halt() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.enough != nil && c.now.Model != "" {
		c.enough(Trouble{"Stopped at that computer.", false})
	}
}

func (c *client) drop(id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	j := c.jobs[id]
	if j == nil {
		return
	}
	j.stop(nil)
	delete(c.jobs, id)
	kept := c.out[:0]
	for _, w := range c.out {
		if w.job != j {
			kept = append(kept, w)
		}
	}
	c.out = kept
}

// ---------- answers ----------

func (c *client) say(j *job, what said) {
	c.mu.Lock()
	if c.jobs[j.id] == j {
		c.out = append(c.out, waiting{j, what})
	}
	c.mu.Unlock()
	select {
	case c.wake <- struct{}{}:
	default:
	}
}

// next is what goes in the next post. Text of one answer that is side by side goes as one piece. Each piece gets its number here, so
// when a post has to be repeated, Hetu hears it once. more: whether the end of a job is still waiting, which shouldn't wait long.
func (c *client) next() (says []said, more bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	size := 0
	for len(c.out) > 0 && len(says) < 100 {
		w := c.out[0]
		b, _ := json.Marshal(w.what)
		if size += len(b) + 80; len(says) > 0 && (size > maxBody || w.what.heard != nil) {
			break
		}
		c.out = c.out[1:]
		if n := len(says) - 1; w.what.Text != "" && n >= 0 && says[n].Job == w.job.id && says[n].Text != "" && !w.what.New {
			says[n].Text += w.what.Text
			continue
		}
		w.what.Job, w.what.N = w.job.id, w.job.n
		w.job.n++
		says = append(says, w.what)
		if w.what.last() {
			w.job.stop(nil)
			delete(c.jobs, w.job.id)
		}
		if w.what.heard != nil {
			break
		}
	}
	for _, w := range c.out {
		more = more || w.what.last()
	}
	return says, more
}

func (c *client) sendAll() {
	for {
		select {
		case <-c.wake:
		case <-c.ctx.Done():
			return
		}
		for c.ctx.Err() == nil {
			says, more := c.next()
			if len(says) == 0 {
				break
			}
			c.send(says)
			if !more {
				c.pause()
			}
		}
	}
}

// pause gives the next pieces time to gather, but not once an answer is over.
func (c *client) pause() {
	for until := time.Now().Add(gather); time.Now().Before(until) && c.ctx.Err() == nil; {
		c.mu.Lock()
		over := false
		for _, w := range c.out {
			over = over || w.what.last() || w.what.Took || w.what.Begins
		}
		c.mu.Unlock()
		if over {
			return
		}
		c.rest(50 * time.Millisecond)
		c.mu.Lock()
		idle := len(c.out) == 0 && len(c.jobs) == 0
		c.mu.Unlock()
		if idle {
			return
		}
	}
}

func (c *client) send(says []said) {
	body, err := json.Marshal(map[string]any{"says": says})
	if err != nil {
		return
	}
	for tries := 0; c.ctx.Err() == nil; tries++ {
		var r struct{ Gone, Begun []string }
		sent := time.Now() // a yes counts from here: this computer may fall asleep between Hetu's answer and reading it
		status, err := post(c.ctx, c.to.Hetu+"/desk/client/say", c.to.Token, body, &r)
		if status == http.StatusUnauthorized {
			c.end(errRemoved)
			return
		}
		if err == nil && status != http.StatusTooManyRequests && status < 500 {
			if says[0].heard != nil {
				says[0].heard <- itsYes{status == http.StatusOK && slices.Contains(r.Begun, says[0].Job), sent}
			}
			for _, id := range r.Gone {
				c.drop(id)
			}
			return
		}
		if tries >= 7 { // Hetu gave up on these long ago
			for _, s := range says {
				c.drop(s.Job)
			}
			return
		}
		c.rest(min(time.Second<<tries, 15*time.Second))
	}
}

// ---------- what's shared ----------

func (c *client) offer(always bool) {
	c.offering.Lock()
	defer c.offering.Unlock()
	s, err := load()
	if err != nil {
		c.log("%v", err)
		return
	}
	offers := []Offer{}
	if c.another() {
		offers = append(offers, onlyHere(c.ctx, c.lent())...)
	} else if c.own {
		offers = append(offers, onlyHere(c.ctx, ownSettings())...)
	}
	for _, name := range slices.Sorted(maps.Keys(engines)) { // always in one order, or they'd seem to have changed
		if c.another() || c.own {
			break
		}
		for _, o := range engines[name].Offers(c.ctx, s) {
			o.Engine = name
			offers = append(offers, o)
		}
	}
	if c == c.main {
		for _, name := range slices.Sorted(maps.Keys(liveEngines)) {
			for _, o := range liveEngines[name].Offers(c.ctx, s) {
				o.Engine = name
				offers = append(offers, o)
			}
		}
		offers = append(offers, offersToOpen(s)...)
		offers = append(offers, offersOfTools(s)...)
		offers = append(offers, offersToRender(s)...)
		offers = append(offers, offerOfStill(s)...)
		offers = append(offers, offerOfGoogle(s)...)
		offers = append(offers, offersOfAgent(c.ctx, s, c.shows())...)
		offers = append(offers, offerOfCopies(s)...)
		offers = append(offers, offerOfHand(s)...)
		offers = append(offers, offerOfLent(s)...)
	}
	keeps, news := s.Boards && c == c.main, c.newsFor(s)
	now, _ := json.Marshal(offers)
	if c == c.main {
		travel, _ := json.Marshal(offerOfTravel(s))
		now = append(now, travel...)
	}
	if !always && string(now) == c.told && keeps == c.toldKeeps && slices.Equal(news, c.toldNews) {
		return
	}
	is := map[string]any{"version": version, "offers": offers, "keeps": keeps}
	if c == c.main {
		is["can"], is["news"] = abilities, news
		is["travel"] = offerOfTravel(s) // always, so that Hetu knows this client can
	}
	body, _ := json.Marshal(is)
	var r struct {
		Google   string
		Passkeys []string // that are still in Hetu
	}
	status, err := post(c.ctx, c.to.Hetu+"/desk/client/offer", c.to.Token, body, &r)
	if status == http.StatusUnauthorized {
		c.end(errRemoved)
	}
	if err != nil || status != http.StatusOK {
		return
	}
	if c == c.main {
		c.change(func(s *State) { s.Agreed = r.Google == "agreed" })
		c.keepTravel(s, r.Passkeys)
	}
	offers = slices.DeleteFunc(offers, func(o Offer) bool {
		return slices.Contains([]string{kindRender, kindTool, kindGoogle, kindKeep, kindHand, kindStrip, kindAgent, kindLent}, o.Engine)
	})
	models, _ := json.Marshal(offers)
	if c.told != "" && c.models != string(models) {
		c.log("Sharing %d %s now.", len(offers), plural(len(offers), "model"))
	}
	c.models = string(models)
	c.told, c.toldKeeps, c.toldNews = string(now), keeps, news
}

func plural(n int, word string) string {
	if n == 1 {
		return word
	}
	return word + "s"
}

// watchShared tells Hetu at once when something is shared or unshared, and every minute what there is, which shows it's still here.
func (c *client) watchShared() {
	was, _ := json.Marshal(c.to)
	boards, day := c.to.Boards, time.Now().Format(time.DateOnly)
	for last := time.Now(); c.ctx.Err() == nil; {
		c.rest(look)
		if c == c.main {
			c.showAllowed() // it ends at midnight
		}
		s, err := load()
		if err != nil {
			continue
		}
		if c.another() {
			s = c.lent()
		} else if c.own {
			s = ownSettings()
		}
		c.slept(time.Now())
		if now, _ := json.Marshal(s); !bytes.Equal(now, was) {
			was = now
			c.offer(false)
			if c == c.main {
				c.closeLive("")
				c.endTool(false)
				c.endAgents()
				if len(offerOfStill(s)) == 0 {
					c.haltStill("Blender was switched off at that computer.")
				}
			}
			if s.Boards != boards {
				boards = s.Boards
				c.kept.soon()
			}
		} else if c == c.main && c.lookTravel(s) {
			c.offer(false)
		} else if today := time.Now().Format(time.DateOnly); today != day {
			day = today
			c.offer(false) // what was used up isn't any more
		} else if time.Since(last) >= time.Minute {
			last = time.Now()
			c.offer(true)
			c.kept.soon()
		}
	}
}
