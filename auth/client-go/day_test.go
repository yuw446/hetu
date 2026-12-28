//go:build unix

package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// theDay is what the last offer said of it.
func (a *agentTry) theDay() (d Day) {
	var x struct{ Offers []Offer }
	_ = json.Unmarshal([]byte(a.offer), &x)
	for _, o := range x.Offers {
		if o.Engine == kindAgent && o.Day != nil {
			d = *o.Day
		}
	}
	return d
}

func TestDayIsOffered(t *testing.T) {
	a := tryAgent(t, "ok")
	a.until("the usual numbers", func() bool { return a.theDay() == Day{Card: [2]int{0, 100}, Look: [2]int{0, 40}} })
	one, two := 1, 2
	change(t, func(s *Settings) { s.Agent.Chats = &one })
	a.until("the new number", func() bool { return a.theDay().Card == [2]int{0, 1} })
	if _, end := a.ended(a.job(1, nil)); !end.Done || end.Needs != "" {
		t.Fatalf("%+v", end)
	}
	a.until("it’s used up", func() bool { return a.theDay().Card == [2]int{1, 1} && strings.Contains(a.offer, `"on":true`) }) // board answers go on
	change(t, func(s *Settings) { s.Agent.Chats = &two })
	a.until("there’s room again", func() bool { return a.theDay().Card == [2]int{1, 2} })
	if err := changePlan(func(p *Plan) error { p.Full = true; return nil }); err != nil {
		t.Fatal(err)
	}
	if _, end := a.ended(a.job(2, nil)); end.Needs != "limit" || !end.Offline {
		t.Fatalf("%+v", end)
	}
	a.until("the plan is full", func() bool { return a.theDay().Full && strings.Contains(a.offer, `"needs":"limit"`) })
}

// yesterday's count, as it lies in the file, is nothing today.
func TestDayBeginsAgain(t *testing.T) {
	tryClaude(t)
	s := Settings{Agent: &Agent{}}
	if err := changePlan(func(p *Plan) error {
		p.Day, p.Chats, p.Shown, p.Shut = "2026-01-01", 100, mostShown, mostShut
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	p, err := loadPlan()
	if d := dayOf(s, p, true); err != nil || d.Card != [2]int{0, 100} || !d.Opens {
		t.Errorf("%+v %v", d, err)
	}
}

func TestHetuOpensSettings(t *testing.T) {
	a := tryAgent(t, "ok")
	ask := func(what string) { a.down <- `{"type":"show","what":"` + what + `","value":500}` }
	shown := func() (p Plan) { p, _ = loadPlan(); return p }
	earlier := func() {
		t.Helper()
		if err := changePlan(func(p *Plan) error { p.ShownAt = 0; return nil }); err != nil {
			t.Fatal(err)
		}
	}
	a.until("an offer", func() bool { return a.offer != "" })
	ask("agent-day")
	time.Sleep(200 * time.Millisecond)
	if p := shown(); p.Shown != 0 || a.theDay().Opens {
		t.Fatal("no front said that it can")
	}
	a.halt <- "shows"
	a.until("Hetu knows", func() bool { return a.theDay().Opens })
	ask("something")
	ask("agent-day")
	a.until("it’s asked", func() bool { return a.state.Show == 1 })
	ask("agent-day")
	time.Sleep(200 * time.Millisecond)
	if p := shown(); p.Shown != 1 {
		t.Error("two within half a minute:", p.Shown)
	}
	if s, _ := load(); s.Agent.Chats != nil {
		t.Error("Hetu changed the number")
	}
	five := 5
	change(t, func(s *Settings) { s.Agent.Chats = &five })
	a.halt <- "shut"
	a.halt <- "shut" // it counts once at most
	time.Sleep(200 * time.Millisecond)
	if p := shown(); p.Shut != 0 {
		t.Error("the number was changed, so that’s no no")
	}
	for i := 2; i <= 3; i++ {
		earlier()
		ask("agent-day")
		a.until("again", func() bool { return a.state.Show == i })
		a.halt <- "shut"
		a.until("a no", func() bool { return shown().Shut == i-1 })
	}
	a.until("Hetu hears that it may not any more", func() bool { return !a.theDay().Opens })
	earlier()
	ask("agent-day")
	time.Sleep(200 * time.Millisecond)
	if p := shown(); p.Shown != 3 {
		t.Error("closed twice, and it came again")
	}
}

func TestSettingsOpenFiveTimesADay(t *testing.T) {
	if (Plan{Shown: mostShown}).mayShow() || (Plan{Shut: mostShut}).mayShow() || !(Plan{Shown: mostShown - 1, Shut: mostShut - 1}).mayShow() {
		t.Error("the counts")
	}
}

// What comes in right after the computer slept may be old.
func TestSleptUntilNow(t *testing.T) {
	if !jumped(time.Second, time.Hour) || !jumped(time.Minute, 0) || jumped(2*time.Second, 2*time.Second) || jumped(2*time.Second, 4*time.Second) {
		t.Error("the clocks")
	}
	c, at := &client{}, time.Now()
	if c.slept(at) || c.slept(at.Add(2*time.Second)) {
		t.Error("it didn’t sleep")
	}
	c.day.woke = at
	if !c.slept(at.Add(9*time.Second)) || c.slept(at.Add(11*time.Second)) {
		t.Error("it counts for ten seconds")
	}
}
