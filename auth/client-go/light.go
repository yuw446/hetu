package main

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"sync/atomic"
	"time"
)

// Real lamps that follow a Lights card. What was set up for it at this computer is in lights.go.
//
// Hetu says which colors it would like. This decides, by what someone allowed at this computer: which card, which lamps, how bright, how fast.
// People in the room win: a lamp that someone changed or switched off is left alone. When it ends, the lamps go back to how they were.

// LightHome is what someone set up at this computer.
type LightHome struct {
	Bridge Bridge      `json:"bridge"`
	Lamps  []Lamp      `json:"lamps"`
	Cards  []LightCard `json:"cards"`
	Off    bool        `json:"off"` // stopped at this computer, until someone there lets cards use them again
}

// Lamp: ID is the name Hetu knows it by. Hue never leaves this computer.
type Lamp struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Hue  string `json:"hue"`
}

// LightCard is a yes for one card on one board, and for what it may touch.
type LightCard struct {
	Card  string   `json:"card"`
	Name  string   `json:"name"` // the board's and the card's, as they were when it was allowed
	Lamps []string `json:"lamps"`
	Most  float64  `json:"most"`  // the highest brightness, 0 to 1
	Night bool     `json:"night"` // whether a good night may put them out. A tick of its own, off at first
}

const maxLamps = 8 // for one card. The Bridge takes about ten changes a second

// Variables for the tests alone.
var (
	lampRest   = time.Second      // from one change of a lamp to its next, whichever job asks, and from one round to the next
	lampFade   = time.Second      // a change takes as long
	nightFade  = 7 * time.Second  // good night: how long a lamp takes to go
	nightNext  = 5 * time.Second  // and until the next one starts
	lightQuiet = 30 * time.Second // without a color from Hetu, the lamps go back
	lightLook  = time.Second      // how often it looks whether this is still allowed here
	lightEnd   = 6 * time.Second  // to put them back. The client waits 8 when it quits
)

// A note this old says nothing about tonight's room.
const nightCounts, noteCounts = 10 * time.Minute, 6 * time.Hour

type lightEngine struct {
	home func(Settings) LightHome
	one  sync.Mutex           // two at once would take turns with the lamps
	last map[string]time.Time // when each lamp last changed. Whoever holds one has it

	halted atomic.Bool // someone at this computer stopped it
	asleep atomic.Bool // this computer sleeps, or is about to
	shut   atomic.Bool // stopped, and the settings couldn't be written
}

func newLightEngine(home func(Settings) LightHome) *lightEngine {
	return &lightEngine{home: home, last: map[string]time.Time{}}
}

// rest waits until a lamp may change again. It outlives a job, or many short ones would make the lamps flash.
func (e *lightEngine) rest(ctx context.Context, hue string) error {
	sleep(ctx, lampRest-time.Since(e.last[hue]))
	return ctx.Err()
}

func (e *lightEngine) set(ctx context.Context, b *lamps, hue string, to Look, over time.Duration) error {
	defer func() { e.last[hue] = time.Now() }()
	return b.set(ctx, hue, to, over)
}

func (e *lightEngine) out(ctx context.Context, b *lamps, hue string) error {
	defer func() { e.last[hue] = time.Now() }()
	return b.out(ctx, hue)
}

func (h LightHome) card(id string) (LightCard, []Lamp, bool) {
	i := slices.IndexFunc(h.Cards, func(c LightCard) bool { return c.Card == id })
	if i < 0 || id == "" {
		return LightCard{}, nil, false
	}
	c, its := h.Cards[i], []Lamp{}
	for _, l := range h.Lamps {
		if slices.Contains(c.Lamps, l.ID) && lampID.MatchString(l.Hue) && len(its) < maxLamps {
			its = append(its, l)
		}
	}
	return c, its, len(its) > 0 && c.Most > 0 && c.Most <= 1
}

// Offers names the cards that were allowed here. So Hetu knows which cards reach something real, and keeps agents off their cords.
func (e *lightEngine) Offers(_ context.Context, s Settings) []Offer {
	h, all := e.home(s), []Offer{}
	if h.Bridge.Key != "" && len(h.Lamps) > 0 {
		all = append(all, Offer{ID: newCard, Name: "Lights", On: !h.Off})
	}
	for _, c := range h.Cards {
		if _, _, ok := h.card(c.Card); ok {
			all = append(all, Offer{ID: c.Card, Name: "Lights", On: !h.Off})
		}
	}
	return all
}

// held is a lamp this client has changed.
type held struct {
	Hue    string    `json:"hue"`
	Before Look      `json:"before"`
	Shows  []Look    `json:"shows"` // the last thing it was told, and the one before: a crash can come between the note and the lamp
	Night  bool      `json:"night,omitempty"`
	At     time.Time `json:"at"` // when it was last told something. Its own, so a lamp that waits for the Bridge gets older while others run

	id    string
	min   float64
	gamut *[3]xy
	color bool
}

// theirs: someone else changed it since. The Bridge rounds what it's told.
func (h *held) theirs(now lampNow) bool {
	if !now.On.On {
		return true
	}
	return !slices.ContainsFunc(h.Shows, func(l Look) bool { return same(l, now.look()) })
}

func same(a, b Look) bool {
	if math.Abs(a.Bright-b.Bright) > 1.5 {
		return false
	}
	if a.White > 0 || b.White > 0 {
		return a.White > 0 && b.White > 0 && math.Abs(float64(a.White-b.White)) <= 2
	}
	return a.Color == nil || b.Color == nil || math.Hypot(a.Color.X-b.Color.X, a.Color.Y-b.Color.Y) < 0.012
}

// wish is a command, once it's checked: a color for some lamps, or good night.
type wish struct {
	lamps map[string][3]float64
	night bool
}

// read takes a command as it is or not at all.
func readWish(do json.RawMessage) (wish, bool) {
	var d struct {
		Type, How string
		Lamps     map[string][]float64
	}
	if json.Unmarshal(do, &d) != nil {
		return wish{}, false
	}
	if d.Type == "end" {
		return wish{night: true}, d.How == "night"
	}
	if d.Type != "light" || len(d.Lamps) == 0 || len(d.Lamps) > maxLamps {
		return wish{}, false
	}
	w := wish{lamps: map[string][3]float64{}}
	for id, c := range d.Lamps {
		if len(c) != 3 {
			return wish{}, false
		}
		for _, v := range c {
			if !(v >= 0 && v <= 1) { // which a NaN isn't either
				return wish{}, false
			}
		}
		w.lamps[id] = [3]float64(c)
	}
	return w, true
}

func (e *lightEngine) Live(ctx context.Context, s Settings, id string, l Live) error {
	if !e.one.TryLock() {
		return Trouble{"Another card drives the lights already.", true}
	}
	defer e.one.Unlock()
	e.halted.Store(false)
	home := e.home(s)
	card, its, ok := home.card(id)
	if !ok {
		return Trouble{"That card isn’t allowed to use the lights at that computer.", true}
	}
	bridge, err := openBridge(home.Bridge)
	if err != nil {
		return err
	}
	defer bridge.close()
	left, err := e.putRight(ctx, bridge) // what a crash left
	if err != nil {
		return err
	}
	says := []Event{}
	r := &room{e: e, bridge: bridge, most: card.Most, left: left, tell: func(id, why string) { says = append(says, Event{Kind: "lamp", Text: id, Why: why}) }}
	for _, lamp := range its {
		if err := r.take(ctx, lamp); err != nil {
			return err
		}
	}
	if len(r.all) == 0 {
		return Trouble{"None of its lamps is on. Switch one on, then start again.", true}
	}
	l.Ready()
	r.tell = func(id, why string) { l.Tell(Event{Kind: "lamp", Text: id, Why: why}) }
	for _, e := range says { // nothing is heard before it's ready
		l.Tell(e)
	}
	err = e.follow(ctx, id, card, home, r, l.Do)
	if err == errNight {
		err = r.night(ctx, func() bool { return e.still(id, card, home) })
	}
	// Put them back even though ctx is over: the client counts the job until this returns.
	last, end := context.WithTimeout(context.WithoutCancel(ctx), lightEnd)
	defer end()
	if back := r.back(last); err == nil {
		err = back
	}
	return err
}

var (
	errNight   = errors.New("good night")
	errChanged = Trouble{"The lights were changed at that computer. Start again.", true}
)

// still: nobody at this computer has changed what was allowed. A file that can't be read is a no.
func (e *lightEngine) still(id string, card LightCard, home LightHome) bool {
	s, err := load()
	if err != nil || e.halted.Load() || e.asleep.Load() || e.shut.Load() {
		return false
	}
	now := e.home(s)
	c, its, ok := now.card(id)
	_, had, _ := home.card(id)
	return ok && !now.Off && c.Most == card.Most && c.Night == card.Night && now.Bridge == home.Bridge && slices.Equal(its, had)
}

// follow gives the lamps the newest color, one round at a time, until something ends it.
func (e *lightEngine) follow(ctx context.Context, id string, card LightCard, home LightHome, r *room, do <-chan json.RawMessage) error {
	var next *wish
	heard, rest, look := time.NewTimer(lightQuiet), time.NewTimer(0), time.NewTicker(lightLook)
	defer look.Stop()
	defer heard.Stop()
	defer rest.Stop()
	ready := false
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-heard.C:
			return Trouble{"No colors came from the board for a while, so the lamps went back.", false}
		case d := <-do:
			w, ok := readWish(d)
			if !ok {
				continue
			}
			if w.night && !card.Night {
				return Trouble{"Good night isn’t switched on for the lights at that computer, so they went back.", false}
			}
			if w.night {
				return errNight
			}
			next = &w
			heard.Reset(lightQuiet)
		case <-rest.C:
			ready = true
		case <-look.C:
			if !e.still(id, card, home) {
				return errChanged
			}
		}
		if !ready || next == nil {
			continue
		}
		if !e.still(id, card, home) {
			return errChanged
		}
		if err := r.round(ctx, *next); err != nil {
			return err
		}
		next, ready = nil, false
		rest.Reset(lampRest)
	}
}

// room is the lamps that are held now.
type room struct {
	e      *lightEngine
	bridge *lamps
	most   float64
	all    []*held
	left   []*held // from before a crash, and not put right yet. Their color now isn't how they were
	tell   func(id, why string)
}

// take begins to hold a lamp, if it's on. A lamp that can't be read is left out.
func (r *room) take(ctx context.Context, lamp Lamp) error {
	if slices.ContainsFunc(r.left, func(h *held) bool { return h.Hue == lamp.Hue }) {
		r.tell(lamp.ID, "off")
		return nil
	}
	now, err := r.bridge.read(ctx, lamp.Hue)
	var why Trouble
	if errors.As(err, &why) || ctx.Err() != nil {
		return err
	}
	if err != nil || !now.On.On || now.Dimming == nil {
		r.tell(lamp.ID, "off")
		return nil
	}
	h := &held{Hue: lamp.Hue, Before: now.look(), Shows: []Look{now.look()}, id: lamp.ID, min: max(now.Dimming.Min, 1), color: now.Color != nil}
	if h.color && now.Color.Gamut != nil {
		h.gamut = &[3]xy{now.Color.Gamut.Red, now.Color.Gamut.Green, now.Color.Gamut.Blue}
	}
	r.all = append(r.all, h)
	r.tell(lamp.ID, "on")
	return nil
}

func (r *room) letGo(h *held, why string) {
	r.all = slices.DeleteFunc(r.all, func(o *held) bool { return o == h })
	r.tell(h.id, why)
}

// change gives one lamp a new look, unless someone else has changed it. The note is written first.
func (r *room) change(ctx context.Context, h *held, to Look, over time.Duration) error {
	if err := r.e.rest(ctx, h.Hue); err != nil {
		return err
	}
	now, err := r.bridge.read(ctx, h.Hue)
	if err != nil {
		return passing(ctx, err)
	}
	if h.theirs(now) {
		r.letGo(h, "changed")
		return r.note()
	}
	h.Shows, h.At = []Look{to, now.look()}, time.Now()
	if err := r.note(); err != nil {
		return err
	}
	return passing(ctx, r.e.set(ctx, r.bridge, h.Hue, to, over))
}

// passing lets a busy Bridge, or a lamp it can't reach, go by: the next round tries again.
func passing(ctx context.Context, err error) error {
	var why Trouble
	if err == nil || errors.As(err, &why) || ctx.Err() != nil {
		return err
	}
	return nil
}

func (r *room) round(ctx context.Context, w wish) error {
	for _, h := range slices.Clone(r.all) {
		c, ok := w.lamps[h.id]
		if !ok {
			continue
		}
		if err := r.change(ctx, h, h.lookFor(c, r.most), lampFade); err != nil {
			return err
		}
	}
	if len(r.all) == 0 {
		return Trouble{"Someone changed the lamps by hand, so they were left alone. Start again to use them.", false}
	}
	return nil
}

// lookFor turns a color as a screen has it (sRGB, 0 to 1, with its brightness in it) into what the lamp takes.
func (h *held) lookFor(c [3]float64, most float64) Look {
	bright := max(c[0], c[1], c[2])
	l := Look{Bright: math.Round(min(max(bright*100, h.min), max(most*100, h.min))*100) / 100}
	if !h.color {
		l.White = h.Before.White
		return l
	}
	line := func(v float64) float64 {
		if v <= 0.04045 {
			return v / 12.92
		}
		return math.Pow((v+0.055)/1.055, 2.4)
	}
	red, green, blue := line(c[0]), line(c[1]), line(c[2])
	x := 0.4124*red + 0.3576*green + 0.1805*blue
	y := 0.2126*red + 0.7152*green + 0.0722*blue
	z := 0.0193*red + 0.1192*green + 0.9505*blue
	at := xy{0.3127, 0.3290}
	if sum := x + y + z; sum > 1e-4 { // black has no color of its own
		at = xy{x / sum, y / sum}
	}
	if h.gamut != nil {
		at = inside(at, *h.gamut)
	}
	at = xy{math.Round(at.X*1e4) / 1e4, math.Round(at.Y*1e4) / 1e4}
	l.Color = &at
	return l
}

// inside gives the nearest color in the lamp's triangle: the Bridge would do that too, and then tell of a color that nobody set.
func inside(p xy, t [3]xy) xy {
	best, far, neg, pos := p, math.Inf(1), false, false
	for i := range t {
		a, b := t[i], t[(i+1)%3]
		dx, dy := b.X-a.X, b.Y-a.Y
		if side := dx*(p.Y-a.Y) - dy*(p.X-a.X); side < 0 {
			neg = true
		} else if side > 0 {
			pos = true
		}
		k := 0.0
		if n := dx*dx + dy*dy; n > 0 {
			k = min(max(((p.X-a.X)*dx+(p.Y-a.Y)*dy)/n, 0), 1)
		}
		on := xy{a.X + k*dx, a.Y + k*dy}
		if d := math.Hypot(on.X-p.X, on.Y-p.Y); d < far {
			best, far = on, d
		}
	}
	if !(neg && pos) {
		return p
	}
	return best
}

// night puts the lamps out, each in a slow fade, one after another. It goes on when the board is closed, for that is what one does after a good
// night, but not when someone at this computer stopped it.
func (r *room) night(was context.Context, still func() bool) error {
	list := slices.Clone(r.all)
	ctx, end := context.WithTimeout(context.WithoutCancel(was), time.Duration(len(list))*(nightNext+6*time.Second)+nightFade)
	defer end()
	type out struct {
		h  *held
		at time.Time
	}
	began, going := time.Now(), []out{}
	for len(list) > 0 || len(going) > 0 {
		var why Trouble
		if errors.As(context.Cause(was), &why) || !still() {
			return Trouble{"Stopped at that computer.", false}
		}
		if len(list) > 0 && time.Since(began) >= 0 {
			h := list[0]
			list = list[1:]
			dim := h.Shows[0]
			dim.Bright = h.min
			h.Night = true
			if err := r.change(ctx, h, dim, nightFade); err != nil {
				return err
			}
			if slices.Contains(r.all, h) {
				going = append(going, out{h, time.Now().Add(nightFade)})
			}
			began = time.Now().Add(nightNext)
		}
		if len(going) > 0 && !time.Now().Before(going[0].at) {
			h := going[0].h
			going = going[1:]
			now, err := r.bridge.read(ctx, h.Hue)
			if err == nil && !h.theirs(now) {
				err = r.e.out(ctx, r.bridge, h.Hue)
			}
			if err = passing(ctx, err); err != nil {
				return err
			}
			r.letGo(h, "out")
			if err := r.note(); err != nil {
				return err
			}
		}
		sleep(ctx, min(100*time.Millisecond, nightNext/10))
		if ctx.Err() != nil {
			return errNoBridge
		}
	}
	return nil
}

// back puts every lamp that still shows what it was told back to how it was. One that fails is tried again until ctx is over, and doesn't keep
// the others. What still fails then stays in the note, for the next start.
func (r *room) back(ctx context.Context) error {
	r.all = slices.DeleteFunc(r.all, func(h *held) bool { return len(h.Shows) < 2 }) // it was told nothing
	for {
		var failed error
		for _, h := range slices.Concat(r.all, r.left) {
			if err := r.e.putBack(ctx, r.bridge, h); err != nil {
				failed = err
				continue
			}
			is := func(o *held) bool { return o == h }
			r.all, r.left = slices.DeleteFunc(r.all, is), slices.DeleteFunc(r.left, is)
			if err := r.note(); err != nil {
				return err
			}
		}
		if failed == nil {
			return r.note()
		}
		if sleep(ctx, lampRest/2); ctx.Err() != nil {
			return failed
		}
	}
}

func (e *lightEngine) putBack(ctx context.Context, b *lamps, h *held) error {
	if err := e.rest(ctx, h.Hue); err != nil {
		return err
	}
	now, err := b.read(ctx, h.Hue)
	if err != nil {
		return err
	}
	if h.theirs(now) {
		return nil
	}
	if h.Night {
		return e.out(ctx, b, h.Hue)
	}
	return e.set(ctx, b, h.Hue, h.Before, lampFade)
}

// ---------- the note on the disk ----------

// The note says which lamps are held and how they were, so that after a crash the next start can put them right.
type heldNote struct {
	Bridge string  `json:"bridge"` // its ID
	Lamps  []*held `json:"lamps"`
}

func heldFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "lamps.json"), err
}

func (r *room) note() error {
	return writeNote(r.bridge.b.ID, slices.Concat(r.all, r.left))
}

func writeNote(bridge string, all []*held) error {
	file, err := heldFile()
	if err != nil {
		return err
	}
	if len(all) == 0 {
		if err := os.Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		return nil
	}
	b, err := json.Marshal(heldNote{bridge, all})
	if err != nil {
		return err
	}
	return write(file, b)
}

// PutRight does what a crash left undone, when the client starts. Not while a job runs, which does it itself.
func (e *lightEngine) PutRight(ctx context.Context, s Settings) error {
	if !e.one.TryLock() {
		return nil
	}
	defer e.one.Unlock()
	bridge, err := openBridge(e.home(s).Bridge)
	if err != nil {
		return err
	}
	defer bridge.close()
	_, err = e.putRight(ctx, bridge)
	return err
}

// putRight gives the lamps that couldn't be put right yet, which stay in the note. A note about another Bridge, one that can't be read and an old
// one are dropped.
func (e *lightEngine) putRight(ctx context.Context, bridge *lamps) ([]*held, error) {
	file, err := heldFile()
	if err != nil {
		return nil, err
	}
	b, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var n heldNote
	if json.Unmarshal(b, &n) != nil || n.Bridge != bridge.b.ID {
		return nil, os.Remove(file)
	}
	left := []*held{}
	for _, h := range n.Lamps {
		if h == nil || !lampID.MatchString(h.Hue) {
			continue
		}
		if old := time.Since(h.At); old > noteCounts || old < -time.Minute || h.Night && old > nightCounts {
			continue
		}
		if err := e.putBack(ctx, bridge, h); err != nil {
			var why Trouble
			if errors.As(err, &why) || ctx.Err() != nil {
				return nil, err // nothing answers, so the note stays as it is
			}
			left = append(left, h)
		}
	}
	return left, writeNote(n.Bridge, left)
}
