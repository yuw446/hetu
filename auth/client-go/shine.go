package main

import (
	"encoding/json"
	"math"
	"time"
)

// What an LED strip shows for a light from a cord, and how fast that may change. The light and its fades are those of
// ../desk/docs/signals.md, worked out as every card does it. strip.go does the rest.

const (
	mostSpots = 64
	mostFade  = 4 * time.Hour
	mostAge   = 24 * time.Hour
	eye       = 2.8 // a fade goes in steps that look even
)

type spot struct {
	At    *float64  `json:"at"`
	Level *float64  `json:"level"`
	White float64   `json:"cct"`
	XY    []float64 `json:"xy"`
}

// glow is a light from a cord, once it's checked.
type glow struct {
	points, from []spot
	fade, age    time.Duration
	hold         time.Duration // under 0: it stays
	bend         float64
}

// block is how much light one block of the strip gives, 0 to 1, and its color, the strongest part at 1. Without one it's the strip's white.
type block struct {
	level float64
	color *[3]float64
}

// readGlow takes a light as it is or not at all.
func readGlow(b json.RawMessage) (glow, bool) {
	var l struct {
		Points, From    []spot
		Fade, Bend, Age float64
		Hold            *float64
	}
	if json.Unmarshal(b, &l) != nil || len(l.Points) == 0 || !fine(l.Points) || !fine(l.From) {
		return glow{}, false
	}
	if !between(l.Fade, 0, mostFade.Seconds()) || !between(l.Bend, -1, 1) || !between(l.Age, 0, mostAge.Seconds()) || l.Hold != nil && !between(*l.Hold, 0, mostAge.Seconds()) {
		return glow{}, false
	}
	g := glow{points: l.Points, from: l.From, fade: spanOf(l.Fade), age: spanOf(l.Age), bend: l.Bend, hold: -1}
	if l.Hold != nil {
		g.hold = spanOf(*l.Hold)
	}
	return g, true
}

func fine(all []spot) bool {
	for _, p := range all {
		if p.Level == nil || !between(*p.Level, 0, 1) || p.At != nil && !between(*p.At, 0, 1) || p.White != 0 && !between(p.White, 1000, 20000) {
			return false
		}
		if p.XY != nil && (len(p.XY) != 2 || !between(p.XY[0], 0, 1) || !between(p.XY[1], 0, 1)) {
			return false
		}
	}
	return len(all) <= mostSpots
}

func between(v, lo, hi float64) bool { return v >= lo && v <= hi } // which a NaN isn't
func spanOf(v float64) time.Duration {
	return time.Duration(v * float64(time.Second))
}

// along gives n blocks the light of these points. Between two, the level goes evenly, and the color is the nearer one's.
func along(points []spot, n int) []block {
	at := func(p spot) float64 {
		if p.At == nil {
			return 1
		}
		return *p.At
	}
	all := make([]block, n)
	for i := range all {
		x, j := (float64(i)+0.5)/float64(n), 0
		for j < len(points)-1 && at(points[j]) < x {
			j++
		}
		a, b, w := points[max(j-1, 0)], points[j], 0.0
		if j > 0 {
			gap := at(b) - at(a)
			if gap == 0 {
				gap = 1
			}
			w = min(max((x-at(a))/gap, 0), 1)
		}
		near := b
		if w < 0.5 {
			near = a
		}
		all[i] = block{level: *a.Level + (*b.Level-*a.Level)*w}
		if near.XY != nil {
			c := rgbOf(near.XY[0], near.XY[1])
			all[i].color = &c
		}
	}
	return all
}

// rgbOf is a color (CIE 1931) as red, green and blue, the strongest at 1.
func rgbOf(x, y float64) [3]float64 {
	y = max(y, 1e-6)
	X, Z := x/y, (1-x-y)/y
	c := [3]float64{3.2406*X - 1.5372 - 0.4986*Z, -0.9689*X + 1.8758 + 0.0415*Z, 0.0557*X - 0.204 + 1.057*Z}
	top := 0.0
	for i := range c {
		c[i] = max(c[i], 0)
		top = max(top, c[i])
	}
	if top == 0 {
		return [3]float64{1, 1, 1}
	}
	for i := range c {
		c[i] /= top
	}
	return c
}

// shining is a light on its way.
type shining struct {
	of       glow
	from, to []block
	began    time.Time
}

// begin starts a light, from what it says or else from what is shown now.
func begin(g glow, shows []block, n int, now time.Time) *shining {
	s := &shining{of: g, from: shows, to: along(g.points, n), began: now.Add(-g.age)}
	if len(g.from) > 0 {
		s.from = along(g.from, n)
	}
	return s
}

func (s *shining) over(now time.Time) bool { return s.of.hold >= 0 && now.Sub(s.began) > s.of.hold }

func (s *shining) at(now time.Time) []block {
	u := 1.0
	if s.of.fade > 0 {
		u = min(max(now.Sub(s.began).Seconds()/s.of.fade.Seconds(), 0), 1)
	}
	if u >= 1 {
		return s.to
	}
	k := math.Pow(u, 1+3*s.of.bend)
	if s.of.bend < 0 {
		k = 1 - math.Pow(1-u, 1-3*s.of.bend)
	}
	all := make([]block, len(s.to))
	for i, b := range s.to {
		a := block{}
		if i < len(s.from) {
			a = s.from[i]
		}
		p, q := math.Pow(a.level, 1/eye), math.Pow(b.level, 1/eye)
		all[i].level = math.Pow(p+(q-p)*k, eye)
		switch {
		case a.color != nil && b.color != nil:
			c := [3]float64{}
			for j := range c {
				c[j] = a.color[j] + (b.color[j]-a.color[j])*k
			}
			all[i].color = &c
		case k < 0.5:
			all[i].color = a.color
		default:
			all[i].color = b.color
		}
	}
	return all
}

// led is one block as the strip gets it: red, green, blue and white.
type led [4]byte

// ledsOf: most is the highest brightness, 0 to 1. All of the light gets dimmer by it, so its shape stays.
func ledsOf(all []block, most float64) []led {
	out := make([]led, len(all))
	for i, b := range all {
		v := 255 * min(max(b.level, 0), 1) * most
		if b.color == nil {
			out[i][3] = byte(math.Round(v))
			continue
		}
		for j, c := range b.color {
			out[i][j] = byte(math.Round(v * min(max(c, 0), 1)))
		}
	}
	return out
}

// whiteOf is the strip's own white for a light, from 0 (3000 K) to 255 (6000 K), or -1 when it doesn't say.
func whiteOf(points []spot) int {
	for _, p := range points {
		if p.White != 0 && p.XY == nil {
			return int(math.Round(255 * min(max((p.White-3000)/3000, 0), 1)))
		}
	}
	return -1
}

// ---------- flashing ----------

// calm holds back flashing, whatever Hetu asks for. It judges what is really sent, red, green and blue each, with the white in all three. A
// flash is two turns: the light goes one way and then back, each by more than a tenth of the brightest it may be. Near dark less counts,
// because in a dark room the eye sees that as a lot.
//
// The strip as a whole gets two turns a second, so about one flash. In some patterns it still comes to two flashes. That adds up how far each block has turned back, so halves or stripes that take turns count
// as much as all of it together. So does a quarter of the blocks turning at once. One block gets three a second. What would be more waits, with the
// light left as it is. Small parts running along the strip aren't held back while the whole stays about as bright.
//
// It's one for the strip, not for a job, or many short jobs would get past it.
type calm struct {
	shown  []led
	alone  [][3]way // for the rule about one block
	whole  [][3]way
	turned [][]time.Time // by block
	all    []time.Time
}

// way is where a color of a block was last heading, and how far it got.
type way struct {
	up  bool
	far float64
}

const (
	turnPart    = 0.1
	turnDim     = 0.03 // from or to less than this, of full light, this much counts
	turnMany    = 0.25 // of the blocks
	calmFor     = time.Second
	turnsAlone  = 2 * 3
	turnsOfAll  = 2
	calmMargin  = 20 * time.Millisecond // packets don't arrive as evenly as they leave
	calmForNext = calmFor + calmMargin
)

func newCalm(n int) *calm {
	return &calm{shown: make([]led, n), alone: make([][3]way, n), whole: make([][3]way, n), turned: make([][]time.Time, n)}
}

func (l led) colors() (c [3]float64) {
	for i := range c {
		c[i] = (float64(l[i]) + float64(l[3])) / 255
	}
	return c
}

// back is how far it has turned back from where it was heading.
func (w way) back(v float64) float64 {
	if w.up {
		return max(w.far-v, 0)
	}
	return max(v-w.far, 0)
}

// on goes further the same way, if it does.
func (w *way) on(v float64) {
	if w.up && v > w.far || !w.up && v < w.far {
		w.far = v
	}
}

// turned is after a turn of the whole that this was part of. One that hardly moved goes on the way it was going. Otherwise its next
// big change would pass as the rest of this one, and fifths of a strip that take turns would flash twice as often as they may.
func (w *way) turned(v, step float64) {
	if w.back(v) >= min(step, turnDim)-1e-9 {
		w.up = !w.up
	}
	w.far = v
}

// counts: whether going back so far, to v from far, is a turn.
func counts(back, v, far, step float64) bool {
	if low := min(step, turnDim); min(v, far) < low {
		step = low
	}
	return back > step-1e-9 && back > 0
}

func lately(all []time.Time, now time.Time) []time.Time {
	for len(all) > 0 && now.Sub(all[0]) >= calmForNext {
		all = all[1:]
	}
	return all
}

// pass gives what may be shown now of what is wanted, and whether something was held back.
func (c *calm) pass(want []led, most float64, now time.Time) (shows []led, held bool) {
	step := turnPart * most
	next := make([]led, len(want))
	copy(next, want)
	turns := make([]bool, len(want))
	for i, l := range next {
		for j, v := range l.colors() {
			w := c.alone[i][j]
			turns[i] = turns[i] || counts(w.back(v), v, w.far, step)
		}
		if c.turned[i] = lately(c.turned[i], now); turns[i] && len(c.turned[i]) >= turnsAlone {
			next[i], turns[i], held = c.shown[i], false, true
		}
	}
	c.all = lately(c.all, now)
	var back, is, far [3]float64 // of the whole strip, for each color
	n, many := float64(len(next)), 0
	for i, l := range next {
		if turns[i] {
			many++
		}
		for j, v := range l.colors() {
			w := c.whole[i][j]
			back[j], is[j], far[j] = back[j]+w.back(v)/n, is[j]+v/n, far[j]+w.far/n
		}
	}
	turn := float64(many) >= turnMany*n
	for j := range back {
		turn = turn || counts(back[j], is[j], far[j], step)
	}
	if turn && len(c.all) >= turnsOfAll {
		return c.shown, true
	}
	if turn {
		c.all = append(c.all, now)
	}
	for i, l := range next {
		if turns[i] {
			c.turned[i] = append(c.turned[i], now)
		}
		for j, v := range l.colors() {
			if w := &c.alone[i][j]; counts(w.back(v), v, w.far, step) {
				*w = way{!w.up, v}
			} else {
				w.on(v)
			}
			if turn {
				c.whole[i][j].turned(v, step)
			} else {
				c.whole[i][j].on(v)
			}
		}
	}
	c.shown = next
	return next, held
}
