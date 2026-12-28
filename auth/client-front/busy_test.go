package front

import (
	"strings"
	"testing"
)

var mac = System{Here: "this Mac"}

func TestNoUpdateWhileSomethingIsOpen(t *testing.T) {
	for want, now := range map[string]State{
		"answer":                     {Model: "small:1b"},
		"browser":                    {Live: 1},
		"“Room” is being drawn here": {Drawn: "“Room”"},
		"asking":                     {Ask: 1, Live: 1},
		"Lights follow Party":        {Lights: "Party"},
		"Scene is being used":        {Using: "Scene"},
		"asked for a clip":           {Google: "a clip"},
		"answer is on":               {Line: 1}, // between two pictures of the same card, say
		"3 answers":                  {Line: 3, Model: "small:1b"},
		"getting a file":             {Back: 2},
		"for your AI":                {Hand: 1},
		"rendering hat":              {Rendering: "hat.blend"},
	} {
		if !strings.Contains(Busy(now, mac), want) {
			t.Errorf("%s: %q", want, Busy(now, mac))
		}
	}
	if s := Busy(State{State: "connected", Newer: "0.6.1", Ready: true, Unsent: 1}, mac); s != "" {
		t.Error("nothing is open:", s)
	}
}

func TestUpdateAnywayWithOpenFiles(t *testing.T) {
	hat := []Opened{{Job: "a", Name: "hat.blend", In: "Blender"}}
	if s := Busy(State{Files: hat}, mac); s != "" {
		t.Error("an open file holds up the update:", s)
	}
	if s := Busy(State{Files: hat, Google: "a clip"}, mac); !strings.Contains(s, "asked for a clip") {
		t.Error("a paid answer goes by unseen beside a file:", s)
	}
	if s := Busy(State{Files: hat, Ask: 1}, mac); s == "" {
		t.Error("a question goes by unseen beside a file")
	}
	if s := OpenFiles(State{Files: hat}, mac); !strings.HasPrefix(s, "hat.blend is open in Blender.\n") || !strings.Contains(s, "“Stop Sending Its Saves”") {
		t.Error(s)
	}
	if s := OpenFiles(State{Model: "small:1b", Unsent: 1}, mac); s != "" {
		t.Error("no file is open:", s)
	}
}

func TestQuitAsksOnlyWhenSomethingRuns(t *testing.T) {
	for _, idle := range []State{{}, {State: "connected", Newer: "0.6.1", Ready: true, Unsent: 1}, {State: "paused"}, {Ask: 1}} {
		if s := Leaving(idle, mac); s != "" {
			t.Error("nothing runs:", s)
		}
	}
	got := Leaving(State{Line: 2, Files: []Opened{{Name: "hat.blend", In: "Blender"}}, Agents: 1}, mac)
	if want := "2 answers are on their way.\nhat.blend is open in Blender, and its saves go back to Hetu.\nClaude Code is answering in a card’s chat."; got != want {
		t.Error(got)
	}
	if strings.Contains(got, "Update") {
		t.Error("words for an update")
	}
	many := State{Files: make([]Opened, 9)}
	if got := Leaving(many, mac); strings.Count(got, " is open in ") != 5 || !strings.Contains(got, "And 4 more.") {
		t.Error(got)
	}
}

func TestWhatOneSystemHasAlone(t *testing.T) {
	a, u, _ := anApp(t)
	took := ""
	a.Own = func(do string) bool {
		if do != "update" {
			return false
		}
		took = do
		return true
	}
	if a.Do("update"); took != "update" {
		t.Error("the update went elsewhere")
	}
	if a.Do("settings"); len(u.opened) != 1 {
		t.Error("what every system has doesn’t work any more")
	}
	a.Service.now.Newer, a.Service.now.Ready, a.Updating = "9.0.0", true, true
	a.Draw()
	for _, x := range u.drawn.Menu {
		if x.Do == "update" {
			t.Error("it can be pressed twice")
		}
	}
	if l, err := a.Service.Read(); err != nil || !l.Paired {
		t.Error(l, err)
	}
}

// A copy that isn't the installed app has no place to put an update in, so it sends the person to Settings.
func TestOnlyTheInstalledAppUpdates(t *testing.T) {
	for _, loose := range []bool{false, true} {
		does := []string{}
		for _, x := range Menu(State{State: "connected", Newer: "9.0.0", Ready: true}, aList(), true, false, System{Here: "this PC", Loose: loose}) {
			if strings.Contains(x.Title, "9.0.0") {
				does = append(does, x.Do)
			}
		}
		if want := map[bool]string{false: "update", true: "open"}[loose]; strings.Join(does, " ") != want {
			t.Error(loose, does)
		}
	}
}

// A version that went back is offered again, and says so.
func TestAVersionThatDidNotStart(t *testing.T) {
	said := func(newer string) (titles string) {
		for _, x := range Menu(State{State: "connected", Newer: newer, Ready: true}, aList(), true, false, System{Here: "this PC", Failed: "9.0.0"}) {
			titles += x.Title + ":" + x.Do + "\n"
		}
		return titles
	}
	if all := said("9.0.0"); !strings.Contains(all, "Version 9.0.0 Didn’t Start Here:\nTry It Again…:update\n") {
		t.Error(all)
	}
	if all := said("9.0.1"); strings.Contains(all, "Didn’t") || !strings.Contains(all, "Update to Version 9.0.1…:update") {
		t.Error(all)
	}
}

// While the new version starts, this one's service rests. Two would push each other out of Hetu.
func TestNoResumeDuringAnUpdate(t *testing.T) {
	for _, x := range Menu(State{State: "paused"}, aList(), false, true, System{Here: "this PC"}) {
		if x.Do == "start" || x.Do == "pause" {
			t.Error("it can be pressed:", x.Title)
		}
	}
}
