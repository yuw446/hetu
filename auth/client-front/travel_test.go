package front

import (
	"slices"
	"strings"
	"testing"
)

func TestTravelRows(t *testing.T) {
	sys := System{Here: "this Mac", Browser: true}
	part := func(x Travel) string {
		l := aList()
		l.Travel = &x
		all := []string{}
		for _, r := range travel(l, sys)[0].Rows {
			all = append(all, r.Title+" ["+r.Do+"]")
		}
		return strings.Join(all, "\n")
	}
	for want, x := range map[string]Travel{
		"Get ready to travel… [travel on]":              {},
		"Waiting for your passkey [travel go]":          {Waits: true},
		"Ready []":                                      {Keys: 1},
		"Travel mode is on []\nEnd it now [travel end]": {Keys: 1, Until: "2027-01-04"},
	} {
		if got := part(x); !strings.HasPrefix(got, want) {
			t.Errorf("%q isn’t in %q", want, got)
		}
	}
	if _, words := gives("travel on", -1, aList(), sys); !strings.Contains(words, "someone who has broken into Hetu could use your next Face ID to open a browser on this computer") {
		t.Error("what it costs isn’t said:", words)
	}
	items := Menu(State{State: "connected", Travel: "2027-01-04"}, aList(), true, false, sys)
	i := slices.IndexFunc(items, func(x Item) bool { return x.Title == "Travel Mode Is On Until January 4" })
	if i < 0 || items[i+1].Do != "travel end" {
		t.Errorf("%+v", items)
	}
}

func TestPauseEndsTravelMode(t *testing.T) {
	a, _, told := anApp(t)
	a.Service.now.Travel = "2027-01-04"
	a.Do("pause")
	if got := told(); got[0] != "travel end" {
		t.Error(got)
	}
}

func TestGettingReadyOpensHetu(t *testing.T) {
	a, u, _ := anApp(t)
	a.Do("travel on")
	(<-u.work)()
	(<-u.work)()
	if !slices.Contains(u.opened, "https://hetu.example/?settings=computers") {
		t.Error(u.opened)
	}
}
