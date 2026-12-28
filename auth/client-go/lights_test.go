package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// lit is a computer with a pretend Bridge and two lamps ticked, whose person answers each question with answer.
func lit(t *testing.T, answer string) (b *pretendBridge, h *liveHetu, halt chan string, state func() State) {
	b = startBridge(t)
	h, _, halt, _, state = askBox(t, answer)
	change(t, func(s *Settings) {
		s.May = []string{"model", "browser", "light"}
		s.Lights = &Lights{Count: 3, Bridge: aHome().Bridge, Lamps: []KnownLamp{{Lamp{"lamp", "Floor", lampA}, true}, {Lamp{"lamp-2", "Desk", lampB}, true}, {Lamp{"lamp-3", "Bed", lampC}, false}}}
	})
	return b, h, halt, state
}

func change(t *testing.T, f func(*Settings)) {
	t.Helper()
	s, err := load()
	if err != nil {
		t.Fatal(err)
	}
	f(&s)
	if err := save(s); err != nil {
		t.Fatal(err)
	}
}

func (h *liveHetu) light(job, id string) {
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"light","id":%q,"request":{"card":"c-9","name":"Lights\n","board":"Party"}}`, job, id)
}
func (h *liveHetu) color(job string, n int) {
	h.do(job, n, 0, `{"type":"light","lamps":{"lamp":[1,0,0],"lamp-2":[0,0,1],"lamp-3":[1,1,1]}}`)
}
func (h *liveHetu) errors(words string) int {
	return h.said(func(s said) bool { return strings.Contains(s.Error, words) })
}
func (h *liveHetu) ready(job string) int {
	return h.said(func(s said) bool { return s.Job == job && s.Ready })
}

func TestACardAsksOnce(t *testing.T) {
	b, h, halt, state := lit(t, "")
	h.light("j1", "new")
	wait(t, "the question", func() bool { return state().Ask != 0 })
	if s := state(); s.Card != "Party: Lights" || s.Lamps != "Floor, Desk" {
		t.Errorf("%+v", s)
	}
	b.mu.Lock()
	early := len(b.calls)
	b.mu.Unlock()
	if early != 0 || h.ready("j1") > 0 {
		t.Error("the Bridge was asked before the yes")
	}
	halt <- fmt.Sprintf("once %d", state().Ask)
	wait(t, "it begins", func() bool { return h.ready("j1") == 1 && state().Lights == "Party: Lights" })
	h.color("j1", 1)
	wait(t, "the lamps follow", func() bool { return len(b.lamp(lampA).changes) > 0 && len(b.lamp(lampB).changes) > 0 })
	halt <- "lights"
	wait(t, "it ends", func() bool { return state().Lights == "" })
	if len(b.lamp(lampC).changes) > 0 {
		t.Error("a lamp that isn’t ticked changed")
	}
	s, _ := load()
	if len(s.Lights.Cards) != 1 || s.Lights.Cards[0].Card != "c-9" || !slices.Equal(s.Lights.Cards[0].Lamps, []string{"lamp", "lamp-2"}) {
		t.Errorf("%+v", s.Lights.Cards)
	}
	for i, id := range []string{"c-9", "new"} {
		h.light(fmt.Sprint("early", i), id)
		wait(t, "stopped stays stopped", func() bool { return h.errors("isn’t switched on") == i+1 })
	}
	s, _ = load()
	if o := lights.Offers(context.Background(), s); len(o) != 2 || o[0].On || o[1].On || !s.Lights.Off {
		t.Errorf("%+v", o)
	}
	again := func() {
		if err := command([]string{"lights", "on"}); err != nil {
			t.Fatal(err)
		}
	}
	was := state().Ask
	for i, id := range []string{"c-9", "new"} { // the same card, whichever way Hetu sends it
		job := fmt.Sprint("again", i)
		again()
		h.light(job, id)
		wait(t, "it goes on without a question", func() bool { return h.ready(job) == 1 })
		halt <- "lights"
		wait(t, "it ends", func() bool { return state().Lights == "" })
	}
	if was != 0 || h.said(func(s said) bool { return s.Asks }) != 1 {
		t.Error("it asked again")
	}
	again()
	h.light("j4", "c-8")
	wait(t, "another card by its id is refused", func() bool { return h.errors("isn’t switched on") == 3 })
}

func TestANoKeepsTheLampsAlone(t *testing.T) {
	for _, answer := range []string{"no", "today"} {
		t.Run(answer, func(t *testing.T) {
			b, h, _, _ := lit(t, answer)
			h.light("j1", "new")
			wait(t, "refused", func() bool { return h.errors("said yes") == 1 })
			s, _ := load()
			b.mu.Lock()
			defer b.mu.Unlock()
			if len(s.Lights.Cards) > 0 || len(b.calls) > 0 {
				t.Errorf("%+v %v", s.Lights.Cards, b.calls)
			}
		})
	}
}

func TestAYesIsForTheLampsThatWereShown(t *testing.T) {
	_, h, halt, state := lit(t, "")
	h.light("j1", "new")
	wait(t, "the question", func() bool { return state().Ask != 0 })
	change(t, func(s *Settings) { s.Lights.Lamps[2].On = true })
	halt <- fmt.Sprintf("once %d", state().Ask)
	wait(t, "refused", func() bool { return h.errors("changed meanwhile") == 1 })
	if s, _ := load(); len(s.Lights.Cards) > 0 {
		t.Error("allowed with other lamps than the question named")
	}
}

func TestStrangeCardsAreNotAskedAbout(t *testing.T) {
	_, h, _, _ := lit(t, "once")
	for i, card := range []string{`"new"`, `""`, `"../x"`, `7`, `"C 1"`} {
		h.down <- fmt.Sprintf(`{"type":"job","job":"j%d","engine":"light","id":"new","request":{"card":%s,"name":"a","board":"b"}}`, i, card)
		wait(t, "refused: "+card, func() bool { return h.errors("didn’t understand") == i+1 })
	}
	if h.said(func(s said) bool { return s.Asks }) > 0 {
		t.Error("it asked")
	}
}

func TestLightsBesideABrowser(t *testing.T) {
	_, h, halt, state := lit(t, "once")
	change(t, func(s *Settings) { s.Browser = true })
	h.start("web")
	wait(t, "a browser", func() bool { return state().Live == 1 })
	h.light("j1", "new")
	wait(t, "the lights too", func() bool { return h.ready("j1") == 1 })
	h.light("j2", "new")
	wait(t, "one at a time", func() bool { return h.errors("in use already") == 1 })
	halt <- "close"
	wait(t, "the browser alone closes", func() bool { return state().Live == 0 })
	if state().Lights == "" {
		t.Error("closing the browser ended the lights")
	}
}

// With the Mac asleep, or about to be, no light job begins. Afterwards an allowed card goes on as before.
func TestNoLightsWhileAsleep(t *testing.T) {
	b, h, halt, state := lit(t, "once")
	t.Cleanup(func() { lights.asleep.Store(false) })
	was := b.lamp(lampA).bright
	h.light("j1", "new")
	wait(t, "it begins", func() bool { return h.ready("j1") == 1 })
	h.color("j1", 1)
	wait(t, "the lamps follow", func() bool { return len(b.lamp(lampA).changes) > 0 })
	halt <- "asleep"
	wait(t, "it ends", func() bool { return state().Lights == "" })
	if got := b.lamp(lampA).bright; got < was-1 || got > was+1 {
		t.Errorf("not put back: %v, was %v", got, was)
	}
	h.light("j2", "c-9")
	wait(t, "refused", func() bool { return h.errors("stopped at that computer") == 1 })
	halt <- "awake"
	h.light("j3", "c-9")
	wait(t, "awake again", func() bool { return h.ready("j3") == 1 })
}

// A command that waits for the Bridge brings back nothing that was taken away meanwhile.
func TestASlowLookBringsNothingBack(t *testing.T) {
	for _, words := range []string{"look", "pair 192.168.1.20"} {
		t.Run(words, func(t *testing.T) {
			b := startBridge(t)
			t.Setenv("HETU_CLIENT_HOME", t.TempDir())
			if err := save(Settings{Hetu: "https://hetu.example", ID: "pc", Token: "t", Browser: true, May: []string{"light"},
				Lights: &Lights{Bridge: aHome().Bridge, Cards: []LightCard{{Card: "c-1"}}}}); err != nil {
				t.Fatal(err)
			}
			b.mu.Lock() // the Bridge doesn't answer yet
			b.press = true
			done := make(chan error, 1)
			go func() { done <- command(append([]string{"lights"}, strings.Fields(words)...)) }()
			time.Sleep(150 * time.Millisecond)
			for _, now := range []string{"lights stop c-1", "browser off", "lights off"} {
				if err := command(strings.Fields(now)); err != nil {
					t.Error(err)
				}
			}
			b.mu.Unlock()
			if err := <-done; err != nil {
				t.Fatal(err)
			}
			if s, _ := load(); len(s.Lights.Cards) > 0 || s.Browser || !s.Lights.Off || len(s.Lights.Lamps) != 3 {
				t.Errorf("%+v %+v", s, s.Lights)
			}
		})
	}
}

// save writes only what was changed since the settings were loaded, however many save at once, and never brings back a computer that left.
func TestSaveKeepsWhatOthersChanged(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	if err := save(Settings{ID: "pc", Token: "t", Keep: true}); err != nil {
		t.Fatal(err)
	}
	slow, _ := load()
	change(t, func(s *Settings) { s.Keep, s.Browser = false, true })
	slow.Quick = true
	if err := save(slow); err != nil {
		t.Fatal(err)
	}
	if s, _ := load(); s.Keep || !s.Browser || !s.Quick || s.Token != "t" {
		t.Errorf("%+v", s)
	}
	change(t, func(s *Settings) { s.Lights = &Lights{} })
	var all sync.WaitGroup
	for range 40 {
		all.Go(func() { _ = alter(func(s *Settings) error { s.Lights.Count++; return nil }) })
	}
	all.Wait()
	if s, _ := load(); s.Lights.Count != 40 {
		t.Errorf("%d of 40 were kept", s.Lights.Count)
	}
	slow, _ = load()
	if err := command([]string{"forget"}); err != nil {
		t.Fatal(err)
	}
	slow.Quick = false
	if err := save(slow); err == nil {
		t.Error("saved after it left")
	}
	if s, _ := load(); s.Token != "" {
		t.Error("it’s back")
	}
}

// A lamp the Bridge doesn't list any more takes its ID with it, and the yes that named it.
func TestANewLampNeverGetsAnOldID(t *testing.T) {
	lamp := func(id string) lampNow {
		l := lampNow{}
		if err := json.Unmarshal([]byte(`{"id":"`+id+`","metadata":{"name":"Same name"},"dimming":{"brightness":50}}`), &l); err != nil {
			t.Fatal(err)
		}
		return l
	}
	set := Lights{}
	set.know([]lampNow{lamp(lampA), lamp(lampB)})
	gone := set.Lamps[1].ID
	set.know([]lampNow{lamp(lampA)})
	set.know([]lampNow{lamp(lampA), lamp(lampC), lamp(lampB)})
	if len(set.Lamps) != 3 || set.Lamps[1].ID == gone || set.Lamps[2].ID == gone || set.Lamps[1].ID == set.Lamps[2].ID {
		t.Errorf("%+v", set.Lamps)
	}
}

func TestUntickingEndsIt(t *testing.T) {
	b, h, _, state := lit(t, "once")
	was := b.lamp(lampA).bright
	h.light("j1", "new")
	wait(t, "it begins", func() bool { return h.ready("j1") == 1 })
	h.color("j1", 1)
	wait(t, "the lamps follow", func() bool { return len(b.lamp(lampA).changes) > 0 })
	change(t, func(s *Settings) { s.Lights.Cards = nil })
	wait(t, "it ends", func() bool { return state().Lights == "" })
	if got := b.lamp(lampA).bright; got < was-1 || got > was+1 {
		t.Errorf("not put back: %v, was %v", got, was)
	}
}

// A good night goes on after its job, and still stops when someone here says so.
func TestStopDuringAGoodNight(t *testing.T) {
	b, h, halt, state := lit(t, "once")
	change(t, func(s *Settings) { s.Lights.Night = true })
	nightFade, nightNext = 400*time.Millisecond, 400*time.Millisecond
	h.light("j1", "new")
	wait(t, "it begins", func() bool { return h.ready("j1") == 1 })
	h.color("j1", 1)
	wait(t, "the lamps follow", func() bool { return len(b.lamp(lampA).changes) > 0 && len(b.lamp(lampB).changes) > 0 })
	h.do("j1", 2, 0, `{"type":"end","how":"night"}`)
	h.down <- `{"type":"stop","job":"j1"}`
	time.Sleep(100 * time.Millisecond)
	halt <- "lights"
	wait(t, "it ends", func() bool { return state().Lights == "" })
	if !b.lamp(lampA).on && !b.lamp(lampB).on {
		t.Error("it put all of them out after the stop")
	}
}

// Only the newest color waits, and nothing comes after an end.
func TestOnlyTheNewestColorWaits(t *testing.T) {
	l := &live{rules: lights.rules(), do: make(chan json.RawMessage, 1), began: time.Now()}
	c := &client{jobs: map[string]*job{"j": {live: l}}}
	for n, do := range []string{`{"type":"light","n":1}`, `{"type":"light","n":2}`, `{"type":"go"}`, `{"type":"end"}`, `{"type":"light","n":3}`} {
		c.command("j", n+1, time.Since(l.began).Milliseconds(), json.RawMessage(do))
	}
	if got := string(<-l.do); got != `{"type":"end"}` || len(l.do) != 0 {
		t.Error(got)
	}
}

func TestLightsCommands(t *testing.T) {
	b := startBridge(t)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	if err := save(Settings{Hetu: "https://hetu.example", ID: "pc", Name: "Mac", Token: "t", May: []string{"model"}}); err != nil {
		t.Fatal(err)
	}
	do := func(words string) error { return command(append([]string{"lights"}, strings.Fields(words)...)) }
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
	no("", "lights pair <address>")
	no("pair 192.168.1.20", "Pair it with Hetu again")
	change(t, func(s *Settings) { s.May = append(s.May, "light") })
	no("look", "No Hue Bridge")
	for _, bad := range []string{"8.8.8.8", "bridge.local", "::1", "192.168.1.20:80"} {
		no("pair "+bad, "home network")
	}
	no("pair 192.168.1.20", "button")
	b.mu.Lock()
	b.press = true
	b.mu.Unlock()
	yes("pair 192.168.1.20")
	s, _ := load()
	if s.Lights == nil || s.Lights.Bridge.ID != theBridge || len(s.Lights.Lamps) == 0 || slices.ContainsFunc(s.Lights.Lamps, func(l KnownLamp) bool { return l.On }) || s.Lights.Night {
		t.Fatalf("%+v", s.Lights)
	}
	if o := lights.Offers(context.Background(), s); len(o) != 0 {
		t.Errorf("offered with no lamp ticked: %+v", o)
	}
	first := s.Lights.Lamps[0]
	yes("lamp " + first.ID + " on")
	no("lamp nothere on", "which lamp")
	yes("most 40")
	no("most 0", "percent")
	no("most 101", "percent")
	yes("night on")
	change(t, func(s *Settings) {
		s.Lights.Cards = []LightCard{{Card: "c-1", Name: "Party: Lights", Lamps: []string{first.ID}}}
	})
	yes("look")
	s, _ = load()
	h := s.lightHome()
	if len(h.Lamps) != 1 || h.Lamps[0] != first.Lamp || h.Cards[0].Most != 0.4 || !h.Cards[0].Night {
		t.Errorf("%+v", h)
	}
	if o := fmt.Sprint(lights.Offers(context.Background(), s)); strings.Contains(o, first.Name) || strings.Contains(o, first.Hue) || strings.Contains(o, "Party") {
		t.Error("Hetu would learn a name: " + o)
	}
	if seen, _ := json.Marshal(s.lightsForFront()); strings.Contains(string(seen), theKey) || strings.Contains(string(seen), "192.168") {
		t.Errorf("%s", seen)
	}
	change(t, func(s *Settings) {
		s.Lights.Lamps = nil
		for i := range maxLamps + 1 {
			s.Lights.Lamps = append(s.Lights.Lamps, KnownLamp{Lamp{fmt.Sprint("x", i), "x", lampA}, i < maxLamps})
		}
	})
	no(fmt.Sprintf("lamp x%d on", maxLamps), "at most")
	yes("stop c-1")
	no("stop c-1", "isn’t on the list")
	file, _ := heldFile()
	if err := os.WriteFile(file, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	yes("forget")
	if s, _ = load(); s.Lights != nil {
		t.Error("still there")
	}
	if err := forgetLights(); err != nil {
		t.Fatal(err)
	}
	if left, _ := filepath.Glob(file); len(left) > 0 {
		t.Error("the note is still there")
	}
}
