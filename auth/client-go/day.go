package main

import (
	"errors"
	"time"
)

// How a day's answers from Claude Code stand. Hetu shows it in a card's chat and waits with a message when they're used up. It decides nothing by it: the
// count that holds is the one here (Plan).

// Day goes with each offer of Claude Code.
type Day struct {
	Card  [2]int `json:"card"` // in cards' chats: used today, and the most
	Look  [2]int `json:"look"` // about boards
	Full  bool   `json:"full,omitempty"`
	Opens bool   `json:"opens,omitempty"` // Hetu may have the front show its Settings at that number: showDay
}

func dayOf(s Settings, p Plan, opens bool) *Day {
	return &Day{Card: [2]int{p.Chats, s.agentDaily("card")}, Look: [2]int{p.Looks, s.agentDaily("look")}, Full: p.Full, Opens: opens && p.mayShow()}
}

// overForToday is a refusal because the day's answers are used up. Hetu gets that as a word beside the text.
type overForToday struct{ Trouble }

func (o overForToday) Unwrap() error { return o.Trouble }

func needsOf(err error) string {
	if o := (overForToday{}); errors.As(err, &o) {
		return needsDay
	}
	return ""
}

// ---------- the window that Hetu may have opened ----------

// The owner can press a button in a chat for it. It only opens a window, and nobody has to believe Hetu that they did, so it can't wear anyone down.
const (
	mostShown = 5 // a day
	mostShut  = 2 // times it was closed with the number as it was. Then none until tomorrow
	showGap   = 30 * time.Second
	showFor   = 10 * time.Second // it opens within that, or not at all
	jump      = 3 * time.Second  // of the clock on the wall, beside the one that stops when the computer sleeps
)

func (p Plan) mayShow() bool { return p.Shown < mostShown && p.Shut < mostShut }

// showing is what this client knows about it.
type showing struct {
	can  bool // there is a front that can
	n    int
	was  int // the number when it opened
	open bool

	at, woke time.Time
}

// slept notes the time, and says whether this computer slept until a moment ago: then what comes in now may have waited since before that.
func (c *client) slept(now time.Time) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	d := &c.day
	if !d.at.IsZero() && jumped(now.Sub(d.at), now.Round(0).Sub(d.at.Round(0))) {
		d.woke = now
	}
	d.at = now
	return !d.woke.IsZero() && now.Sub(d.woke) < showFor
}

// jumped: the clock on the wall went another way than the one that stops while the computer sleeps.
func jumped(awake, wall time.Duration) bool { return wall-awake > jump || wall-awake < -jump }

// canShow: a front said that it can open its Settings without taking the keyboard.
func (c *client) canShow() {
	c.mu.Lock()
	c.day.can = true
	c.mu.Unlock()
	go c.offer(false)
}

func (c *client) shows() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.day.can
}

// showDay has the front open its Settings at the number of answers in chats, because Hetu asked for it.
func (c *client) showDay(now time.Time) {
	if c.slept(now) || !c.shows() {
		return
	}
	s, err := load()
	if err != nil || !s.agents() {
		return
	}
	if changePlan(func(p *Plan) error {
		if since := now.Sub(time.Unix(p.ShownAt, 0)); !p.mayShow() || since < showGap && since > -showGap {
			return errOver
		}
		p.Shown++
		p.ShownAt = now.Unix()
		return nil
	}) != nil {
		return
	}
	c.mu.Lock()
	c.day.n++
	n := c.day.n
	c.day.was, c.day.open = s.agentDaily("card"), true
	c.mu.Unlock()
	c.log("Hetu asked to open Settings at the number of answers in chats.")
	c.change(func(s *State) { s.Show = n })
	time.AfterFunc(showFor, func() {
		c.change(func(s *State) {
			if s.Show == n {
				s.Show = 0
			}
		})
	})
	go c.offer(false) // it may have been the last one today
}

// shut: the window that opened that way was closed.
func (c *client) shut() {
	c.mu.Lock()
	open, was := c.day.open, c.day.was
	c.day.open = false
	c.mu.Unlock()
	if s, err := load(); !open || err != nil || s.agentDaily("card") != was {
		return
	}
	_ = changePlan(func(p *Plan) error { p.Shut++; return nil })
	go c.offer(false)
}
