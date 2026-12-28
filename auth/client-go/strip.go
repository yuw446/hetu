package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// A real LED strip that shows the light of a Real light card. A small controller on the home network drives it, with WLED on it.
//
// Hetu says which light it would like. This decides, by what someone set up at this computer: which card, how bright, and how fast it may
// change (shine.go). A strip that is off stays off. At the end this just stops sending, and WLED takes its own light back by itself.
//
// WLED has no sign-in and speaks plain http. So whoever is on the home network can change the strip without Hetu, and nothing secret goes there.

// Strip is kept with the settings.
type Strip struct {
	At     string      `json:"at"`  // its address, which never leaves this computer
	MAC    string      `json:"mac"` // so that another device that gets the address later gets no light
	Name   string      `json:"name"`
	Blocks int         `json:"blocks"`
	Most   int         `json:"most,omitempty"` // the highest brightness, in percent; 0 is the usual one
	Off    bool        `json:"off,omitempty"`  // "Stop the Lights" was pressed. Until someone here undoes it, no card gets it, allowed or not
	Cards  []StripCard `json:"cards,omitempty"`
}

// StripCard is a yes for one card on one board.
type StripCard struct {
	Card string `json:"card"`
	Name string `json:"name"` // the board's and the card's, as they were when it was allowed
}

const (
	kindStrip   = "strip"
	usualStrip  = 50
	mostBlocks  = 300 // one packet
	stripKeeps  = 6 * time.Hour
	fromWLED    = 64 << 10 // the most of one answer that is read
	stripIsCold = "The strip is stopped at that computer."
)

// Variables for the tests alone.
var (
	stripBeat   = 40 * time.Millisecond
	stripAgain  = time.Second      // the same light again: without news WLED takes its own back after 2.5 seconds
	stripQuiet  = 10 * time.Second // without a word from Hetu
	stripLook   = time.Second      // how often it looks at WLED, and whether this is still allowed here
	stripLost   = 5 * time.Second  // without an answer from WLED
	stripSays   = 3 * time.Second  // how long the card says that flashing was held back
	stripMACs   = time.Minute      // how often it makes sure that it's the same device
	stripPlaces = func(ip netip.Addr) (web, light string) {
		return netip.AddrPortFrom(ip, 80).String(), netip.AddrPortFrom(ip, 4048).String()
	}
)

var macWord = regexp.MustCompile(`^[0-9a-f]{12}$`)

var (
	errNoStrip    = Trouble{"The strip doesn’t answer. Check that it has power and is on the same network as that computer.", true}
	errOtherStrip = Trouble{"Another device has the strip’s address now. Add the strip again at that computer.", true}
	errStripOff   = Trouble{"The strip is switched off in WLED. Switch it on there, then start again.", true}
	errStripNew   = Trouble{"The strip was changed at that computer. Start again.", true}
)

func (s Strip) most() int {
	if s.Most < 1 || s.Most > 100 {
		return usualStrip
	}
	return s.Most
}

func (s Strip) has(card string) (StripCard, bool) {
	i := slices.IndexFunc(s.Cards, func(c StripCard) bool { return c.Card == card })
	if i < 0 || card == "" {
		return StripCard{}, false
	}
	return s.Cards[i], true
}

// same: nothing changed that a yes or a job goes by.
func (s Strip) same(o Strip) bool {
	return s.At == o.At && s.MAC == o.MAC && s.Blocks == o.Blocks && s.most() == o.most()
}

// stripOf is the strip that cards may use now, or nil. It goes with the ability for lights.
func (s Settings) stripOf() *Strip {
	if s.Strip == nil || !slices.Contains(s.May, "light") || s.Strip.Blocks < 1 || s.Strip.Blocks > mostBlocks {
		return nil
	}
	return s.Strip
}

// ---------- WLED ----------

type wled struct {
	web   *http.Client
	base  string
	light string // where the light goes, by UDP
}

type wledInfo struct {
	Brand, Name, MAC string
	Leds             struct {
		Count int
		Lc    int // what it can do: 2 is a white of its own, 4 a warm and a cool one
	}
}

type wledState struct {
	On      bool
	Lor     int // someone there chose to show WLED's own light over any that is sent
	Mainseg int
	Seg     []struct {
		ID, Start, Stop, Bri, CCT int
		On                        bool
	}
}

type mainPart struct {
	on             bool
	id, long, bri  int
	white, instead int
}

func (s wledState) main() (mainPart, bool) {
	for _, p := range s.Seg {
		if p.ID == s.Mainseg {
			return mainPart{on: s.On && p.On && p.Bri > 0, id: p.ID, long: p.Stop - p.Start, bri: p.Bri, white: p.CCT, instead: s.Lor}, true
		}
	}
	return mainPart{}, false
}

func openWLED(at string) (*wled, error) {
	ip, err := netip.ParseAddr(at)
	if err != nil || !ip.Is4() || !ip.IsPrivate() { // which leaves out 127.x and 169.254.x too
		return nil, Trouble{"That isn’t an address on a home network.", true}
	}
	where, light := stripPlaces(ip)
	return &wled{base: "http://" + ip.String(), light: light, web: &http.Client{
		Timeout:       3 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		Transport: &http.Transport{
			Proxy: nil,
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				return (&net.Dialer{}).DialContext(ctx, "tcp4", where)
			},
			DisableKeepAlives:  true, // it can only hold a few open
			DisableCompression: true,
		},
	}}, nil
}

func (w *wled) ask(ctx context.Context, path string, body, into any) error {
	method, send := http.MethodGet, io.Reader(nil)
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		method, send = http.MethodPost, bytes.NewReader(b)
	}
	r, err := http.NewRequestWithContext(ctx, method, w.base+path, send)
	if err != nil {
		return errNoStrip
	}
	if body != nil {
		r.Header.Set("content-type", "application/json")
	}
	a, err := w.web.Do(r)
	if err != nil {
		return errNoStrip
	}
	defer a.Body.Close()
	got, err := io.ReadAll(io.LimitReader(a.Body, fromWLED))
	if err != nil {
		return errNoStrip
	}
	if a.StatusCode == http.StatusUnauthorized {
		return Trouble{"WLED is locked with a PIN. Unlock it in WLED’s settings, then try again.", true}
	}
	if a.StatusCode != http.StatusOK {
		return Trouble{fmt.Sprintf("WLED answered with an error (%d).", a.StatusCode), true}
	}
	if into != nil && json.Unmarshal(got, into) != nil {
		return Trouble{"What answers there isn’t WLED.", true}
	}
	return nil
}

func (w *wled) info(ctx context.Context) (wledInfo, error) {
	var i wledInfo
	if err := w.ask(ctx, "/json/info", nil, &i); err != nil {
		return i, err
	}
	if i.Brand != "WLED" || !macWord.MatchString(i.MAC) {
		return i, Trouble{"What answers there isn’t WLED.", true}
	}
	return i, nil
}

func (w *wled) state(ctx context.Context) (mainPart, error) {
	var s wledState
	if err := w.ask(ctx, "/json/state", nil, &s); err != nil {
		return mainPart{}, err
	}
	p, ok := s.main()
	if !ok {
		return p, Trouble{"WLED has no segment for the strip. Add the strip again at that computer.", true}
	}
	return p, nil
}

// prepare sets what light from outside needs, once, when someone here adds the strip. No job does. Segment settings hold until WLED starts
// again; then it lights its whole length at full brightness by itself.
func (w *wled) prepare(ctx context.Context, blocks int) error {
	now, err := w.state(ctx)
	if err != nil {
		return err
	}
	live := map[string]any{"mso": true, "no-gc": true, "maxbri": true} // to the main segment, without a second gamma, at full brightness
	if err := w.ask(ctx, "/json/cfg", map[string]any{"if": map[string]any{"live": live}}, nil); err != nil {
		return err
	}
	return w.ask(ctx, "/json/state", map[string]any{"udpn": map[string]bool{"nn": true}, "seg": []any{map[string]any{"id": now.id, "start": 0, "stop": blocks, "on": true, "bri": 255}}}, nil)
}

// setWhite chooses between the strip's warm and cool white, 0 to 255. It's the only thing a job changes in WLED.
func (w *wled) setWhite(ctx context.Context, segment, white int) error {
	if white < 0 || white > 255 {
		return errors.New("not a white")
	}
	return w.ask(ctx, "/json/state", map[string]any{"udpn": map[string]bool{"nn": true}, "seg": []any{map[string]int{"id": segment, "cct": white}}}, nil)
}

// packet is one picture for the strip, in DDP: show it now, four bytes a block, from the first one on.
func packet(all []led) []byte {
	n := 4 * len(all)
	b := append(make([]byte, 0, 10+n), 0x41, 0, 0x1b, 1, 0, 0, 0, 0, byte(n>>8), byte(n))
	for _, l := range all {
		b = append(b, l[:]...)
	}
	return b
}

// ---------- the job ----------

type stripEngine struct {
	one  sync.Mutex // whoever holds it has calm
	calm *calm

	halted atomic.Bool // someone at this computer stopped it
	asleep atomic.Bool // this computer sleeps, or is about to
	shut   atomic.Bool // stopped, and the settings couldn't be written
}

// strips is one for the whole client, because it remembers what the strip showed last.
var strips = &stripEngine{}

func init() { liveEngines[kindStrip] = strips }

func (*stripEngine) rules() liveRules {
	return liveRules{do: []string{"strip"}, late: time.Second, newest: true, full: "The strip is in use already. Stop it first."}
}

// Offers names the cards that were allowed here, as for lamps: so Hetu knows which reach something real, and keeps agents off their cords.
func (e *stripEngine) Offers(_ context.Context, s Settings) []Offer {
	set, all := s.stripOf(), []Offer{}
	if set == nil {
		return all
	}
	all = append(all, Offer{ID: newCard, Name: "LED strip", Blocks: set.Blocks, On: !set.Off})
	for _, c := range set.Cards {
		all = append(all, Offer{ID: c.Card, Name: "LED strip", Blocks: set.Blocks, On: !set.Off})
	}
	return all
}

// halt keeps it stopped too: an allowed card needs no question, so Hetu could start it again at once.
func (e *stripEngine) halt() {
	e.halted.Store(true)
	err := alter(func(s *Settings) error {
		if s.Strip != nil {
			s.Strip.Off = true
		}
		return nil
	})
	if err != nil {
		e.shut.Store(true) // until this program starts again
	}
}

func (e *stripEngine) allow(ctx context.Context, c *client, j *job) (string, error) {
	s, err := load()
	if err != nil {
		return "", err
	}
	set, id := s.stripOf(), c.whatOf(j)
	if set == nil || set.Off || e.asleep.Load() || e.shut.Load() {
		return "", Trouble{stripIsCold, true}
	}
	if id == newCard {
		var r struct{ Card, Name, Board string }
		if json.Unmarshal(j.request, &r) != nil || !cardID.MatchString(r.Card) || r.Card == newCard {
			return "", Trouble{"The Hetu client didn’t understand that.", false}
		}
		id = r.Card
		if _, ok := set.has(id); !ok {
			if err := e.askAbout(ctx, c, j, *set, StripCard{id, cardName(r.Board, r.Name)}); err != nil {
				return "", err
			}
			if s, err = load(); err != nil {
				return "", err
			}
			if set = s.stripOf(); set == nil {
				return "", errStripNew
			}
		}
	}
	card, ok := set.has(id)
	if !ok {
		return "", errStripNew
	}
	c.change(func(s *State) { // which holds c.mu
		j.what, s.Strip = id, card.Name
	})
	return id, nil
}

func (e *stripEngine) askAbout(ctx context.Context, c *client, j *job, set Strip, card StripCard) error {
	if len(set.Cards) >= mostCards {
		return Trouble{fmt.Sprintf("%d cards may use the strip at that computer already. Take one off the list there first.", mostCards), true}
	}
	j.by.Card = card.Card
	if _, err := c.question(ctx, j, func(s *State) {
		s.Card, s.Lamps = card.Name, fmt.Sprintf("the LED strip “%s”, %d blocks, up to %d%% brightness", set.Name, set.Blocks, set.most())
	}); err != nil {
		return err
	}
	return alter(func(s *Settings) error { // it may have taken two minutes
		if now := s.stripOf(); now == nil || now.Off || !now.same(set) {
			return errStripNew
		}
		s.Strip.Cards = append(s.Strip.Cards, card)
		return nil
	})
}

// still: nobody at this computer has changed what was allowed. A file that can't be read is a no.
func (e *stripEngine) still(card string, set Strip) bool {
	s, err := load()
	if err != nil || e.halted.Load() || e.asleep.Load() || e.shut.Load() {
		return false
	}
	now := s.stripOf()
	if now == nil || now.Off || !now.same(set) {
		return false
	}
	_, ok := now.has(card)
	return ok
}

func (e *stripEngine) Live(ctx context.Context, s Settings, id string, l Live) error {
	if !e.one.TryLock() {
		return Trouble{"Another card plays on the strip already.", true}
	}
	defer e.one.Unlock()
	e.halted.Store(false)
	if s.stripOf() == nil {
		return Trouble{stripIsCold, true}
	}
	set := *s.stripOf()
	if !e.still(id, set) {
		return errStripNew
	}
	w, err := openWLED(set.At)
	if err != nil {
		return err
	}
	k := &stripWatch{w: w, set: set, card: id, still: e.still, tell: l.Tell}
	k.want.Store(-1)
	if err := k.sure(ctx); err != nil {
		return err
	}
	if err := putWhiteRight(ctx, w, set.MAC); err != nil { // what a crash left
		return err
	}
	part, err := w.state(ctx)
	if err != nil {
		return err
	}
	if !part.on {
		return errStripOff
	}
	to, err := (&net.Dialer{}).DialContext(ctx, "udp4", w.light)
	if err != nil {
		return errNoStrip
	}
	defer to.Close()
	if e.calm == nil || len(e.calm.shown) != set.Blocks {
		e.calm = newCalm(set.Blocks)
	}
	l.Ready()
	k.say(part)

	watched, end := context.WithCancelCause(ctx)
	var wait sync.WaitGroup
	wait.Go(func() { end(k.watch(watched)) })
	err = e.play(watched, set, to, l, k)
	end(err)
	wait.Wait()
	if back := k.back(context.WithoutCancel(ctx)); err == nil {
		err = back // otherwise the note stays, and the next start tries again
	}
	return err
}

// play shows the newest light until something ends it.
func (e *stripEngine) play(ctx context.Context, set Strip, to net.Conn, l Live, k *stripWatch) error {
	most := float64(set.most()) / 100
	var on *shining
	turn, sent, last := -1, time.Time{}, []led(nil)
	heard, beat := time.NewTimer(stripQuiet), time.NewTicker(stripBeat)
	defer heard.Stop()
	defer beat.Stop()
	for {
		select {
		case <-ctx.Done():
			return context.Cause(ctx)
		case <-heard.C:
			return Trouble{"No light came from the board for a while, so the strip has its own light back. A page in the background may have gone to sleep.", false}
		case d := <-l.Do:
			var x struct {
				Turn  *int
				Light json.RawMessage
			}
			if json.Unmarshal(d, &x) != nil || x.Turn == nil {
				continue
			}
			g, ok := readGlow(x.Light)
			if none := string(x.Light) == "null"; !ok && !none {
				continue
			}
			heard.Reset(stripQuiet)
			if *x.Turn == turn { // the same again: Hetu is still there
				continue
			}
			if !ok { // nothing is plugged in, so WLED gets the strip back until something is
				turn, on = *x.Turn, nil
				continue
			}
			now, shows := time.Now(), []block(nil)
			if on != nil {
				shows = on.at(now)
			}
			turn, on = *x.Turn, begin(g, shows, set.Blocks, now)
			if w := whiteOf(g.points); w >= 0 {
				k.want.Store(int32(w))
			}
		case now := <-beat.C:
			if on == nil || on.over(now) { // then WLED takes the strip back by itself
				continue
			}
			shows, held := e.calm.pass(ledsOf(on.at(now), most), most, now)
			if held {
				k.held.Store(now.UnixMilli())
			}
			if slices.Equal(shows, last) && now.Sub(sent) < stripAgain {
				continue
			}
			_, _ = to.Write(packet(shows)) // one that's lost is followed by the next. Whether it's still there is what watch finds out
			last, sent = shows, now
		}
	}
}

// stripWatch looks after WLED while a job runs, beside the light, so that a slow answer doesn't hold that up.
type stripWatch struct {
	w     *wled
	set   Strip
	card  string
	still func(card string, set Strip) bool
	tell  func(Event)
	want  atomic.Int32 // the white of the light that is shown, or -1
	held  atomic.Int64 // when flashing was held back last, in milliseconds

	sured time.Time
	said  string
	note  *whiteNote // once the white was changed
	hands bool       // someone changed the white in WLED, so it's left alone
}

// sure makes sure it's the device that was added here.
func (k *stripWatch) sure(ctx context.Context) error {
	i, err := k.w.info(ctx)
	if err != nil {
		return err
	}
	if i.MAC != k.set.MAC {
		return errOtherStrip
	}
	k.sured = time.Now()
	return nil
}

func (k *stripWatch) watch(ctx context.Context) error {
	seen, beat := time.Now(), time.NewTicker(stripLook)
	defer beat.Stop()
	for {
		select {
		case <-ctx.Done():
			return context.Cause(ctx)
		case <-beat.C:
		}
		if !k.still(k.card, k.set) {
			return errStripNew
		}
		if gap := time.Since(seen); time.Since(k.sured) > stripMACs || gap > 3*stripLook && time.Since(k.sured) > gap {
			switch err := k.sure(ctx); {
			case err == errOtherStrip:
				return err
			case err != nil && time.Since(seen) > stripLost:
				return err
			case err != nil:
				continue
			}
		}
		part, err := k.w.state(ctx)
		if err != nil {
			if time.Since(seen) > stripLost {
				return err
			}
			continue
		}
		seen = time.Now()
		if !part.on {
			return errStripOff
		}
		k.say(part)
		if err := k.white(ctx, part); err != nil {
			return err
		}
	}
}

// What the card shows. "on" has no words, which clears the ones before.
var stripWords = map[string]string{
	"hidden": "WLED shows its own light over this one. Turn off its live override to see this.",
	"short":  "WLED lights only a part of the strip. Its segment is shorter than the strip.",
	"dimmed": "The strip is dimmed in WLED.",
	"held":   "This light flashes too fast for the strip, so that computer slows it down.",
}

// say tells the card when something in WLED keeps the light from being seen as it is.
func (k *stripWatch) say(p mainPart) {
	why := "on"
	switch {
	case p.instead != 0:
		why = "hidden"
	case p.long < k.set.Blocks:
		why = "short"
	case p.bri < 255:
		why = "dimmed"
	case time.Since(time.UnixMilli(k.held.Load())) < stripSays:
		why = "held"
	}
	if why != k.said {
		k.said = why
		k.tell(Event{Kind: kindStrip, Why: why, Text: stripWords[why]})
	}
}

// white gives the strip the white that the light asks for. The old one is written down first.
func (k *stripWatch) white(ctx context.Context, p mainPart) error {
	want := int(k.want.Load())
	if want < 0 || k.hands {
		return nil
	}
	if k.note != nil && !slices.Contains(k.note.Told, p.white) {
		k.hands, k.note = true, nil
		return dropWhiteNote()
	}
	if want == p.white {
		return nil
	}
	if k.note == nil {
		k.note = &whiteNote{MAC: k.set.MAC, Segment: p.id, Before: p.white}
	}
	k.note.Told, k.note.When = []int{want, p.white}, time.Now()
	if err := k.note.keep(); err != nil {
		return err
	}
	_ = k.w.setWhite(ctx, p.id, want) // if it failed, the next look finds the old one
	return nil
}

// back gives the old white back, if WLED still has the one it was told.
func (k *stripWatch) back(ctx context.Context) error {
	if k.note == nil {
		return nil
	}
	ctx, end := context.WithTimeout(ctx, 4*time.Second)
	defer end()
	return putWhiteRight(ctx, k.w, k.set.MAC)
}

// whiteNote is the white WLED had, on this disk until it has it back, also after a crash.
type whiteNote struct {
	MAC     string    `json:"mac"`
	Segment int       `json:"segment"`
	Before  int       `json:"before"`
	Told    []int     `json:"told"` // the last one it was told, and the one before
	When    time.Time `json:"when"`
}

func whiteFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "strip.json"), err
}

func (n whiteNote) keep() error {
	file, err := whiteFile()
	if err != nil {
		return err
	}
	b, err := json.Marshal(n)
	if err != nil {
		return err
	}
	return write(file, b)
}

func dropWhiteNote() error {
	file, err := whiteFile()
	if err != nil {
		return err
	}
	if err := os.Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// putWhiteRight does what the note says and drops it. A note about another strip, an old one, and one that can't be read are only dropped.
// Whoever calls it has made sure that w is the device with this MAC.
func putWhiteRight(ctx context.Context, w *wled, mac string) error {
	file, err := whiteFile()
	if err != nil {
		return err
	}
	b, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var n whiteNote
	if old := time.Duration(0); json.Unmarshal(b, &n) == nil && n.MAC == mac && n.Before >= 0 && n.Before <= 255 {
		if old = time.Since(n.When); old > -time.Minute && old < stripKeeps {
			now, err := w.state(ctx)
			if err != nil {
				return err // the note stays
			}
			if now.id == n.Segment && slices.Contains(n.Told, now.white) && now.white != n.Before {
				if err := w.setWhite(ctx, n.Segment, n.Before); err != nil {
					return err
				}
			}
		}
	}
	return dropWhiteNote()
}

// wake puts right what a crash left, when the client starts. The network may not be there yet.
func (e *stripEngine) wake(ctx context.Context, s Settings) {
	set := s.stripOf()
	if set == nil {
		return
	}
	for _, later := range []time.Duration{0, 30 * time.Second, 2 * time.Minute, 10 * time.Minute} {
		if sleep(ctx, later); ctx.Err() != nil {
			return
		}
		if e.putRight(ctx, *set) == nil {
			return
		}
	}
}

func (e *stripEngine) putRight(ctx context.Context, set Strip) error {
	if !e.one.TryLock() {
		return nil // a job runs, and has done it
	}
	defer e.one.Unlock()
	file, err := whiteFile()
	if err != nil {
		return err
	}
	if _, err := os.Stat(file); err != nil {
		return nil // nothing to do, so WLED isn't asked
	}
	w, err := openWLED(set.At)
	if err != nil {
		return err
	}
	i, err := w.info(ctx)
	if err != nil {
		return err
	}
	if i.MAC != set.MAC {
		return errOtherStrip
	}
	return putWhiteRight(ctx, w, set.MAC)
}

// ---------- what someone does here ----------

const stripHelp = `Say one of these:
  strip add <address>       connect an LED strip with WLED at that address. It also sets WLED up for light from
                            outside: to the main segment, without gamma, at full brightness
  strip blocks <number>     how many blocks the strip really has
  strip most <percent>      the highest brightness
  strip off                 stop it, and keep it stopped
  strip on                  let the cards on the list use it again
  strip stop <card>         take a card off the list
  strip forget              forget the strip`

func setStrip(ctx context.Context, s Settings, args []string) error {
	what, with := "", ""
	if len(args) > 0 {
		what = args[0]
	}
	if len(args) > 1 {
		with = args[1]
	}
	if len(args) > 2 || (with == "") != slices.Contains([]string{"off", "on", "forget"}, what) {
		return errors.New(stripHelp)
	}
	if what == "add" {
		return addStrip(ctx, s, with)
	}
	if s.Strip == nil {
		return errors.New("No LED strip is connected yet.")
	}
	n, bad := strconv.Atoi(with)
	if what == "blocks" {
		if bad != nil || n < 1 || n > mostBlocks {
			return fmt.Errorf("Give a number of blocks, from 1 to %d.", mostBlocks)
		}
		w, info, err := s.Strip.open(ctx) // before the settings are locked: WLED may take a while
		if err != nil {
			return err
		}
		if n > info.Leds.Count {
			return fmt.Errorf("WLED is set to %d. Raise the length in its LED settings first.", info.Leds.Count)
		}
		if err := w.prepare(ctx, n); err != nil {
			return err
		}
	}
	return alter(func(now *Settings) error {
		if now.Strip == nil || now.Strip.MAC != s.Strip.MAC || now.Strip.At != s.Strip.At {
			return errors.New("The strip was changed meanwhile. Try again.")
		}
		switch what {
		case "blocks":
			now.Strip.Blocks = n
		case "most":
			if bad != nil || n < 1 || n > 100 {
				return errors.New("Give a number of percent, from 1 to 100.")
			}
			now.Strip.Most = n
		case "on", "off":
			now.Strip.Off = what == "off"
		case "stop":
			had := len(now.Strip.Cards)
			if now.Strip.Cards = slices.DeleteFunc(now.Strip.Cards, func(c StripCard) bool { return c.Card == with }); len(now.Strip.Cards) == had {
				return errors.New("That card isn’t on the list.")
			}
		case "forget":
			now.Strip = nil
			show("The strip is forgotten here. WLED keeps its settings for light from outside.")
		default:
			return errors.New(stripHelp)
		}
		return nil
	})
}

// open connects to the strip that was added, and to no other device.
func (s Strip) open(ctx context.Context) (*wled, wledInfo, error) {
	w, err := openWLED(s.At)
	if err != nil {
		return nil, wledInfo{}, err
	}
	i, err := w.info(ctx)
	if err == nil && i.MAC != s.MAC {
		err = errOtherStrip
	}
	return w, i, err
}

func addStrip(ctx context.Context, s Settings, at string) error {
	if !slices.Contains(s.May, "light") {
		return errors.New("This computer was paired with Hetu before there were lights. Pair it with Hetu again first.")
	}
	w, err := openWLED(at)
	if err != nil {
		return errors.New("Give the address of WLED on your home network, such as 192.168.1.30. WLED shows it under Info.")
	}
	i, err := w.info(ctx)
	if err != nil {
		return err
	}
	if i.Leds.Lc&2 == 0 {
		return errors.New("That strip has no white of its own in WLED. If it has one, choose its right type in WLED’s LED settings first.")
	}
	set := Strip{At: at, MAC: i.MAC, Name: strings.Join(strings.Fields(plain(cut(i.Name, 40))), " "), Blocks: min(max(i.Leds.Count, 1), mostBlocks)}
	if set.Name == "" {
		set.Name = "WLED"
	}
	if had := s.Strip; had != nil && had.MAC == set.MAC { // the same one again keeps what was chosen for it
		set.Blocks, set.Most, set.Off, set.Cards = min(had.Blocks, set.Blocks), had.Most, had.Off, had.Cards
	}
	if err := w.prepare(ctx, set.Blocks); err != nil {
		return err
	}
	if err := alter(func(now *Settings) error {
		if now.ID != s.ID || !slices.Contains(now.May, "light") {
			return errForgotten
		}
		if had := now.Strip; had != nil && had.MAC == set.MAC { // as it is by now
			set.Most, set.Off, set.Cards = had.Most, had.Off, had.Cards
		} else if had != nil {
			set.Most, set.Off, set.Cards = 0, false, nil
		}
		now.Strip = &set
		return nil
	}); err != nil {
		return err
	}
	show("Connected to %s, with %d blocks. If the strip has another number, say so with “strip blocks 80”. No card may use it yet.", set.Name, set.Blocks)
	return nil
}

// stripForFront holds no address.
func (s Settings) stripForFront() any {
	if s.Strip == nil {
		return nil
	}
	type card struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	cards := []card{}
	for _, c := range s.Strip.Cards {
		cards = append(cards, card{c.Card, c.Name})
	}
	return map[string]any{"name": s.Strip.Name, "blocks": s.Strip.Blocks, "most": s.Strip.most(), "off": s.Strip.Off, "cards": cards}
}
