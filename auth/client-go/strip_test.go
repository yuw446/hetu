package main

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"math/rand"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

const stripMAC = "aabbccddeeff"

var stripTest = time.Now() // a light that is late is dropped, so each says when it was sent

// A pretend WLED: its web page's answers, and what comes in as light.
type pretendWLED struct {
	mu                  sync.Mutex
	brand, mac          string
	on, dead            bool
	long, bri, cct, lor int
	lc                  int
	posts               []string
	light               [][]byte
	when                []time.Time
}

func (p *pretendWLED) with(f func()) { p.mu.Lock(); defer p.mu.Unlock(); f() }

func startWLED(t *testing.T) *pretendWLED {
	p := &pretendWLED{brand: "WLED", mac: stripMAC, on: true, long: 8, bri: 255, cct: 127, lc: 7}
	web := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p.mu.Lock()
		defer p.mu.Unlock()
		if p.dead {
			w.WriteHeader(503)
			return
		}
		if r.Method == "POST" {
			var x struct {
				Seg []struct{ ID, Stop, Bri, CCT *int }
			}
			var all json.RawMessage
			_ = json.NewDecoder(r.Body).Decode(&all)
			_ = json.Unmarshal(all, &x)
			p.posts = append(p.posts, r.URL.Path+" "+string(all))
			for _, s := range x.Seg {
				if s.CCT != nil {
					p.cct = *s.CCT
				}
				if s.Stop != nil {
					p.long = *s.Stop
				}
				if s.Bri != nil {
					p.bri = *s.Bri
				}
			}
			fmt.Fprint(w, `{"success":true}`)
			return
		}
		switch r.URL.Path {
		case "/json/info":
			fmt.Fprintf(w, `{"brand":%q,"name":"Bar\u001b[2J","mac":%q,"leds":{"count":160,"lc":%d}}`, p.brand, p.mac, p.lc)
		case "/json/state":
			fmt.Fprintf(w, `{"on":%t,"lor":%d,"mainseg":0,"seg":[{"id":0,"start":0,"stop":%d,"bri":%d,"cct":%d,"on":true}]}`, p.on, p.lor, p.long, p.bri, p.cct)
		}
	}))
	udp, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		for b := make([]byte, 2000); ; {
			n, _, err := udp.ReadFrom(b)
			if err != nil {
				return
			}
			p.with(func() { p.light, p.when = append(p.light, slices.Clone(b[:n])), append(p.when, time.Now()) })
		}
	}()
	places, look, lost, quiet := stripPlaces, stripLook, stripLost, stripQuiet
	stripPlaces = func(netip.Addr) (string, string) { return web.Listener.Addr().String(), udp.LocalAddr().String() }
	stripLook, stripLost = 40*time.Millisecond, 400*time.Millisecond
	t.Cleanup(func() {
		stripPlaces, stripLook, stripLost, stripQuiet = places, look, lost, quiet
		strips.calm = nil
		web.Close()
		udp.Close()
	})
	return p
}

func (p *pretendWLED) last() (b []byte) {
	p.with(func() {
		if len(p.light) > 0 {
			b = p.light[len(p.light)-1]
		}
	})
	return b
}

func (p *pretendWLED) told() (all []string) {
	p.with(func() { all = slices.Clone(p.posts) })
	return all
}

func striped(t *testing.T, answer string) (p *pretendWLED, h *liveHetu, halt chan string, state func() State) {
	p = startWLED(t)
	h, _, halt, _, state = askBox(t, answer)
	change(t, func(s *Settings) {
		s.May = []string{"model", "light"}
		s.Strip = &Strip{At: "192.168.1.30", MAC: stripMAC, Name: "Bar", Blocks: 8}
	})
	return p, h, halt, state
}

func (h *liveHetu) strip(job, id string) {
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"strip","id":%q,"request":{"card":"c-9","name":"Real light\n","board":"Bar"}}`, job, id)
}
func (h *liveHetu) shine(job string, n, turn int, light string) {
	h.do(job, n, int(time.Since(stripTest).Milliseconds()), fmt.Sprintf(`{"type":"strip","turn":%d,"light":%s}`, turn, light))
}
func (h *liveHetu) why(why string) int {
	return h.said(func(s said) bool { return s.Event != nil && s.Event.Kind == "strip" && s.Event.Why == why })
}

func TestStripPlays(t *testing.T) {
	p, h, halt, state := striped(t, "")
	h.strip("j1", "new")
	wait(t, "the question", func() bool { return state().Ask != 0 })
	if s := state(); s.Card != "Bar: Real light" || s.Lamps != "the LED strip “Bar”, 8 blocks, up to 50% brightness" {
		t.Errorf("%+v", s)
	}
	if p.last() != nil || len(p.told()) > 0 || h.ready("j1") > 0 {
		t.Error("something went to WLED before the yes")
	}
	halt <- fmt.Sprintf("once %d", state().Ask)
	wait(t, "it begins", func() bool { return h.ready("j1") == 1 && state().Strip == "Bar: Real light" && h.why("on") == 1 })
	h.shine("j1", 1, 1, `{"v":1,"points":[{"level":1,"cct":3000}]}`)
	wait(t, "the light", func() bool { return p.last() != nil })
	b := p.last()
	if len(b) != 10+4*8 || !slices.Equal(b[:10], []byte{0x41, 0, 0x1b, 1, 0, 0, 0, 0, 0, 32}) || !slices.Equal(b[10:14], []byte{0, 0, 0, 128}) {
		t.Errorf("% x", b)
	}
	wait(t, "warm white", func() bool { now := 0; p.with(func() { now = p.cct }); return now == 0 })
	h.shine("j1", 2, 1, `{"v":1,"points":[{"level":0}]}`) // the same turn is only a sign of life
	h.shine("j1", 3, 2, `{"v":1,"points":[{"level":9}]}`) // no light at all
	time.Sleep(150 * time.Millisecond)
	if b := p.last(); b[13] != 128 {
		t.Errorf("% x", b)
	}
	halt <- "lights"
	wait(t, "it ends", func() bool { return state().Strip == "" })
	if p.cct != 127 {
		t.Errorf("the white wasn’t put back: %d", p.cct)
	}
	file, _ := whiteFile()
	if _, err := os.Stat(file); err == nil {
		t.Error("the note stays")
	}
	for _, x := range p.told() { // all that a job ever sets
		if !strings.HasPrefix(x, "/json/state ") || !strings.Contains(x, `"cct"`) || strings.Contains(x, `"on"`) || strings.Contains(x, "bri") {
			t.Error(x)
		}
	}
	for i, id := range []string{"c-9", "new"} {
		h.strip(fmt.Sprint("s", i), id)
	}
	time.Sleep(100 * time.Millisecond)
	if h.ready("s0")+h.ready("s1") > 0 || state().Ask != 0 {
		t.Error("stopped didn’t stay stopped")
	}
	if err := command([]string{"strip", "on"}); err != nil {
		t.Fatal(err)
	}
	h.strip("j2", "new")
	wait(t, "again without a question", func() bool { return h.ready("j2") == 1 })
	if n := h.said(func(s said) bool { return s.Asks }); n != 1 {
		t.Errorf("asked %d times", n)
	}
	h.shine("j2", 1, 1, `{"points":[{"level":1}]}`)
	before := 0
	p.with(func() { before = len(p.light) })
	wait(t, "the light", func() bool { n := 0; p.with(func() { n = len(p.light) }); return n > before && p.last()[13] == 128 })
	h.shine("j2", 2, 2, `null`)
	time.Sleep(100 * time.Millisecond)
	was := 0
	p.with(func() { was = len(p.light) })
	time.Sleep(1200 * time.Millisecond)
	if p.with(func() { was = len(p.light) - was }); was != 0 || state().Strip == "" {
		t.Errorf("%d packets with nothing plugged in, %+v", was, state())
	}
	h.shine("j2", 3, 3, `{"points":[{"level":0.5}]}`)
	wait(t, "plugged in again", func() bool { return p.last()[13] == 64 })
	h.down <- `{"type":"stop","job":"j2"}`
	wait(t, "stopped", func() bool { return state().Strip == "" })
}

func TestStripLetsPeopleWin(t *testing.T) {
	p, h, _, state := striped(t, "once")
	p.with(func() { p.on = false })
	h.strip("j1", "new")
	wait(t, "off stays off", func() bool { return h.errors("switched off in WLED") == 1 })
	p.with(func() { p.on = true })
	h.strip("j2", "c-9")
	wait(t, "it begins", func() bool { return h.ready("j2") == 1 })
	h.shine("j2", 1, 1, `{"points":[{"level":1,"cct":6000}]}`)
	wait(t, "cool white", func() bool { ok := false; p.with(func() { ok = p.cct == 255 }); return ok })
	p.with(func() { p.bri = 100 })
	wait(t, "dimmed", func() bool { return h.why("dimmed") == 1 })
	p.with(func() { p.long = 4 })
	wait(t, "short", func() bool { return h.why("short") == 1 })
	p.with(func() { p.lor = 1 })
	wait(t, "hidden", func() bool { return h.why("hidden") == 1 })
	p.with(func() { p.cct = 60 }) // someone chooses another white
	time.Sleep(150 * time.Millisecond)
	p.with(func() { p.on = false })
	wait(t, "it ends", func() bool { return h.errors("switched off in WLED") == 2 && state().Strip == "" })
	if p.cct != 60 {
		t.Errorf("took back what someone chose: %d", p.cct)
	}
}

func TestStripEndsByItself(t *testing.T) {
	for name, c := range map[string]struct {
		do    func(*testing.T, *pretendWLED)
		words string
	}{
		"no news":        {func(*testing.T, *pretendWLED) {}, "No light came"},
		"no answer":      {func(_ *testing.T, p *pretendWLED) { p.with(func() { p.dead = true }) }, "error (503)"},
		"another device": {func(_ *testing.T, p *pretendWLED) { p.with(func() { p.mac = "001122334455" }) }, "Another device"},
		"dimmer here":    {func(t *testing.T, _ *pretendWLED) { change(t, func(s *Settings) { s.Strip.Most = 10 }) }, "changed at that computer"},
		"card taken off": {func(t *testing.T, _ *pretendWLED) { change(t, func(s *Settings) { s.Strip.Cards = nil }) }, "changed at that computer"},
	} {
		t.Run(name, func(t *testing.T) {
			p, h, _, state := striped(t, "once")
			if name == "no news" {
				stripQuiet = 200 * time.Millisecond
			}
			was := stripMACs
			stripMACs = 0
			t.Cleanup(func() { stripMACs = was })
			h.strip("j1", "new")
			wait(t, "it begins", func() bool { return h.ready("j1") == 1 })
			c.do(t, p)
			wait(t, "it ends", func() bool { return h.errors(c.words) == 1 && state().Strip == "" })
		})
	}
}

func TestOnlyTheStripThatWasAdded(t *testing.T) {
	p, h, _, _ := striped(t, "once")
	p.with(func() { p.mac = "001122334455" })
	h.strip("j1", "new")
	wait(t, "refused", func() bool { return h.errors("Another device") == 1 })
	h.strip("j2", "c-8")
	wait(t, "a card that wasn’t allowed", func() bool { return h.said(func(s said) bool { return s.Job == "j2" && s.Error != "" }) == 1 })
	if p.last() != nil || len(p.told()) > 0 {
		t.Error("something was sent")
	}
	for _, at := range []string{"127.0.0.1", "169.254.169.254", "8.8.8.8", "wled.local", "::1", "192.168.1.2:80", "0.0.0.0", "::ffff:192.168.1.2"} {
		if _, err := openWLED(at); err == nil {
			t.Error("opened " + at)
		}
	}
}

func TestWhiteAfterACrash(t *testing.T) {
	p := startWLED(t)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	set := Strip{At: "192.168.1.30", MAC: stripMAC, Blocks: 8}
	file, _ := whiteFile()
	for _, c := range []struct {
		n    whiteNote
		now  int
		want int
	}{
		{whiteNote{stripMAC, 0, 127, []int{0, 127}, time.Now()}, 0, 127},
		{whiteNote{stripMAC, 0, 127, []int{0, 127}, time.Now()}, 50, 50},                   // someone chose it since
		{whiteNote{stripMAC, 0, 127, []int{0, 127}, time.Now().Add(-7 * time.Hour)}, 0, 0}, // long ago
		{whiteNote{"001122334455", 0, 127, []int{0, 127}, time.Now()}, 0, 0},               // another strip
		{whiteNote{stripMAC, 0, 999, []int{0, 127}, time.Now()}, 0, 0},                     // no white
	} {
		if err := save(Settings{Hetu: "https://hetu.example", ID: "pc", Name: "Mac", Token: "t"}); err != nil {
			t.Fatal(err)
		}
		if err := c.n.keep(); err != nil {
			t.Fatal(err)
		}
		p.with(func() { p.cct = c.now })
		if err := strips.putRight(context.Background(), set); err != nil {
			t.Error(err)
		}
		if _, err := os.Stat(file); err == nil || p.cct != c.want {
			t.Errorf("%+v: %d, %v", c, p.cct, err)
		}
	}
	p.with(func() { p.dead = true })
	_ = whiteNote{stripMAC, 0, 127, []int{0}, time.Now()}.keep()
	if strips.putRight(context.Background(), set) == nil {
		t.Error("no trouble without an answer")
	}
	if _, err := os.Stat(file); err != nil {
		t.Error("the note is gone although nothing was put back")
	}
}

func TestStripCommands(t *testing.T) {
	p := startWLED(t)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	if err := save(Settings{Hetu: "https://hetu.example", ID: "pc", Name: "Mac", Token: "t", May: []string{"model"}}); err != nil {
		t.Fatal(err)
	}
	do := func(words string) error { return command(append([]string{"strip"}, strings.Fields(words)...)) }
	no := func(words, why string) {
		t.Helper()
		if err := do(words); err == nil || !strings.Contains(err.Error(), why) {
			t.Errorf("%q: %v", words, err)
		}
	}
	yes := func(words string) {
		t.Helper()
		if err := do(words); err != nil {
			t.Errorf("%q: %v", words, err)
		}
	}
	no("", "strip add <address>")
	no("add 192.168.1.30", "Pair it with Hetu again")
	change(t, func(s *Settings) { s.May = append(s.May, "light") })
	no("blocks 80", "No LED strip")
	no("add wled.local", "home network")
	p.with(func() { p.brand = "Other" })
	no("add 192.168.1.30", "isn’t WLED")
	p.with(func() { p.brand, p.lc = "WLED", 1 })
	no("add 192.168.1.30", "no white of its own")
	if len(p.told()) > 0 {
		t.Error("set something in a device that isn’t taken")
	}
	p.with(func() { p.lc = 7 })
	yes("add 192.168.1.30")
	s, _ := load()
	if s.Strip == nil || s.Strip.Blocks != 160 || s.Strip.MAC != stripMAC || strings.ContainsRune(s.Strip.Name, 27) || len(s.Strip.Cards) > 0 {
		t.Fatalf("%+v", s.Strip)
	}
	no("blocks 161", "set to 160")
	no("blocks 0", "from 1")
	yes("blocks 80")
	if p.long != 80 || p.bri != 255 {
		t.Errorf("segment %d, brightness %d", p.long, p.bri)
	}
	no("most 101", "percent")
	yes("most 30")
	change(t, func(s *Settings) { s.Strip.Cards = []StripCard{{"c-1", "Bar: Real light"}} })
	yes("add 192.168.1.30") // again
	s, _ = load()
	if s.Strip.Blocks != 80 || s.Strip.most() != 30 || len(s.Strip.Cards) != 1 {
		t.Errorf("%+v", s.Strip)
	}
	o := strips.Offers(context.Background(), s)
	if len(o) != 2 || !o[0].On || o[0].Blocks != 80 {
		t.Errorf("%+v", o)
	}
	for _, x := range []any{o, s.stripForFront()} {
		if b, _ := json.Marshal(x); strings.Contains(string(b), "192.168") || strings.Contains(string(b), stripMAC) {
			t.Errorf("%s", b)
		}
	}
	yes("off")
	if s, _ = load(); strips.Offers(context.Background(), s)[0].On {
		t.Error("offered while stopped")
	}
	yes("on")
	no("stop c-2", "isn’t on the list")
	yes("stop c-1")
	p.with(func() { p.mac = "001122334455" })
	no("blocks 40", "Another device")
	yes("add 192.168.1.30") // another strip starts anew
	if s, _ = load(); s.Strip.Blocks != 160 || s.Strip.most() != usualStrip {
		t.Errorf("%+v", s.Strip)
	}
	yes("forget")
	if s, _ = load(); s.Strip != nil {
		t.Error("not forgotten")
	}
}

// ---------- the light and its fades ----------

func TestShine(t *testing.T) {
	g, ok := readGlow(json.RawMessage(`{"v":1,"bar":"x","points":[{"at":0,"level":0},{"at":1,"level":1,"xy":[0.7,0.3]}],"fade":10,"hold":20}`))
	if !ok {
		t.Fatal("refused")
	}
	now := time.Now()
	s := begin(g, nil, 4, now)
	near := func(got, want float64) {
		t.Helper()
		if math.Abs(got-want) > 1e-6 {
			t.Errorf("%v, not %v", got, want)
		}
	}
	end := s.at(now.Add(10 * time.Second))
	near(end[0].level, 0.125)
	near(end[3].level, 0.875)
	if end[0].color != nil || end[3].color == nil || end[3].color[0] != 1 {
		t.Errorf("%+v", end)
	}
	near(s.at(now)[3].level, 0)
	near(s.at(now.Add(5 * time.Second))[3].level, 0.875*math.Pow(0.5, eye))
	if s.over(now.Add(19*time.Second)) || !s.over(now.Add(21*time.Second)) {
		t.Error("held for another time")
	}
	next := begin(glow{points: g.points[:1], fade: time.Second, hold: -1}, end, 4, now)
	near(next.at(now)[3].level, 0.875) // it goes on from what is shown
	for _, bad := range []string{`{}`, `[]`, `{"points":[{}]}`, `{"points":[{"level":2}]}`, `{"points":[{"level":1,"cct":5}]}`, `{"points":[{"level":1}],"fade":-1}`,
		`{"points":[{"level":1,"xy":[1]}]}`, `{"points":[{"level":1}],"bend":3}`, `{"points":[{"level":1}],"hold":-1}`,
		`{"points":[` + strings.Repeat(`{"level":1},`, 64) + `{"level":1}]}`} {
		if _, ok := readGlow(json.RawMessage(bad)); ok {
			t.Error("took " + bad)
		}
	}
	for cct, want := range map[float64]int{1800: 0, 3000: 0, 4500: 128, 6000: 255, 9000: 255} {
		if w := whiteOf([]spot{{White: cct}}); w != want {
			t.Errorf("%v K: %d", cct, w)
		}
	}
}

// ---------- flashing ----------

// flashes counts them the way the calm should allow: in any second, in what was really shown. It's written apart from it on purpose.
func flashes(at []time.Time, v []float64, full float64) (most int) {
	step := func(to, far float64) float64 {
		if min(to, far) < 0.03 {
			return 0.03 + 1e-6
		}
		return full
	}
	var turns []time.Time
	low, high, up := v[0], v[0], false
	for i, x := range v {
		low, high = min(low, x), max(high, x)
		if !up && x-low > step(x, low) {
			turns, up, high = append(turns, at[i]), true, x
		} else if up && high-x > step(x, high) {
			turns, up, low = append(turns, at[i]), false, x
		}
	}
	for i := range turns {
		n := 0
		for _, t := range turns[i:] {
			if t.Sub(turns[i]) < time.Second {
				n++
			}
		}
		most = max(most, n)
	}
	return most
}

func TestCalm(t *testing.T) {
	const n = 8
	all := func(l led) []led { return slices.Repeat([]led{l}, n) }
	white, dark, red, blue := led{3: 128}, led{}, led{0: 128}, led{2: 128}
	halves := func(a, b led) []led { return append(slices.Repeat([]led{a}, n/2), slices.Repeat([]led{b}, n/2)...) }
	stripes := func(a, b led) []led { return slices.Repeat([]led{a, b}, n/2) }
	random := rand.New(rand.NewSource(1))
	for name, frame := range map[string]func(i int) []led{
		"all together":    func(i int) []led { return [][]led{all(white), all(dark)}[i%2] },
		"two halves":      func(i int) []led { return [][]led{halves(white, dark), halves(dark, white)}[i%2] },
		"stripes":         func(i int) []led { return [][]led{stripes(white, dark), stripes(dark, white)}[i%2] },
		"red and blue":    func(i int) []led { return [][]led{all(red), all(blue)}[i%2] },
		"red blue halves": func(i int) []led { return [][]led{halves(red, blue), halves(blue, red)}[i%2] },
		"faint":           func(i int) []led { return [][]led{all(led{3: 10}), all(dark)}[i%2] },
		"faint stripes":   func(i int) []led { return [][]led{stripes(led{3: 10}, dark), stripes(dark, led{3: 10})}[i%2] },
		"slower":          func(i int) []led { return [][]led{all(white), all(dark)}[i/5%2] },
		"small ripple":    func(i int) []led { return [][]led{all(led{3: 100}), all(led{3: 84})}[i%2] },
		"noise": func(int) []led {
			f := make([]led, n)
			for j := range f {
				f[j] = led{byte(random.Intn(65)), byte(random.Intn(65)), byte(random.Intn(65)), byte(random.Intn(65))}
			}
			return f
		},
	} {
		t.Run(name, func(t *testing.T) {
			c, now, heldOnce := newCalm(n), time.Now(), false
			var at []time.Time
			var shown [][]led
			for i := range 1000 {
				f, held := c.pass(frame(i), 0.5, now)
				heldOnce = heldOnce || held
				at, shown = append(at, now), append(shown, slices.Clone(f))
				now = now.Add(40 * time.Millisecond)
			}
			if !heldOnce {
				t.Error("nothing was held back")
			}
			for color := range 3 {
				mean := make([]float64, len(shown))
				for b := range n {
					one := make([]float64, len(shown))
					for i, f := range shown {
						one[i] = f[b].colors()[color]
						mean[i] += one[i] / n
					}
					if got := flashes(at, one, turnPart*0.5+1e-9); got > turnsAlone {
						t.Errorf("block %d turns %d times in a second", b, got)
					}
				}
				if got := flashes(at, mean, turnPart*0.5+1e-9); got > turnsOfAll {
					t.Errorf("the strip turns %d times in a second", got)
				}
			}
			moves := 0 // halves and stripes, which a mean over the strip doesn't see
			for i := 1; i < len(shown); i++ {
				moved := 0.0
				for b := range n {
					for color := range 3 {
						moved += math.Abs(shown[i][b].colors()[color]-shown[i-1][b].colors()[color]) / n
					}
				}
				if moved > 0.1 {
					moves++
				}
			}
			if seconds := 40; name != "noise" && moves > 2*seconds+2 {
				t.Errorf("%d great changes in %d seconds", moves, seconds)
			}
		})
	}
	t.Run("one block has more", func(t *testing.T) {
		c, now, changed := newCalm(80), time.Now(), 0
		was := led{}
		for i := range 250 { // ten seconds
			f := make([]led, 80)
			f[3] = []led{white, dark}[i%2]
			got, _ := c.pass(f, 0.5, now)
			if got[3] != was {
				changed++
				was = got[3]
			}
			now = now.Add(40 * time.Millisecond)
		}
		if changed < 40 || changed > 66 {
			t.Errorf("%d turns in ten seconds", changed)
		}
	})
	t.Run("a wave runs freely", func(t *testing.T) {
		c, now := newCalm(80), time.Now()
		for i := range 2000 {
			f := make([]led, 80)
			for j := range f {
				f[j][3] = byte(64 + 60*math.Sin(2*math.Pi*(float64(j)*6.25/300-float64(i)*0.04*32.6/300)))
			}
			if got, held := c.pass(f, 0.5, now); held || !slices.Equal(got, f) {
				t.Fatalf("held back at %d", i)
			}
			now = now.Add(40 * time.Millisecond)
		}
	})
}

// Hetu can't get around it with a new job for each flash, or by saying what each light starts from.
func TestManyJobsDoNotFlash(t *testing.T) {
	p, h, _, state := striped(t, "once")
	h.strip("j0", "new")
	wait(t, "it begins", func() bool { return h.ready("j0") == 1 })
	h.down <- `{"type":"stop","job":"j0"}`
	wait(t, "it ends", func() bool { return state().Strip == "" })
	for i := range 12 {
		job := fmt.Sprint("k", i)
		h.strip(job, "c-9")
		wait(t, job, func() bool { return h.ready(job) == 1 })
		h.shine(job, 1, 1, `{"points":[{"level":1}],"from":[{"level":1}]}`)
		time.Sleep(60 * time.Millisecond)
		h.shine(job, 2, 2, `{"points":[{"level":0}],"from":[{"level":0}]}`)
		time.Sleep(60 * time.Millisecond)
		if i == 11 {
			wait(t, "the card is told", func() bool { return h.why("held") > 0 })
		}
		h.down <- `{"type":"stop","job":"` + job + `"}`
		wait(t, "it ends", func() bool { return state().Strip == "" })
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	v := []float64{}
	for _, b := range p.light {
		v = append(v, float64(b[13])/255)
	}
	if got := flashes(p.when, v, 0.05); got > turnsOfAll {
		t.Errorf("%d turns in a second", got)
	}
}
