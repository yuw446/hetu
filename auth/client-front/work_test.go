package front

import (
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

func workList() List {
	l := aList()
	l.Work = true
	return l
}

func TestWorkShowsClaudeAlone(t *testing.T) {
	p := Window(State{State: "connected"}, workList(), true, System{Here: "this PC"})
	all := []string{}
	for _, r := range everyRow(p) {
		if r.Do != "" {
			all = append(all, r.Do)
		}
	}
	for _, do := range all {
		if what, _ := split(do); !slices.Contains([]string{"login", "awake", "account", "agent"}, what) {
			t.Errorf("%q can be pressed in Work", do)
		}
	}
	if !p.May("account", -1) || !p.May("agent on sonnet", -1) || p.May("share gemma", -1) {
		t.Error(all)
	}
	l := workList()
	l.Agent.Account = "me@work.example, at Work Ltd"
	if p := Window(State{}, l, true, System{Here: "this PC"}); !strings.Contains(p.Groups[1].Parts[0].Rows[0].Right, "Work Ltd") {
		t.Errorf("%+v", p.Groups[1])
	}
}

// Switching it on asks whose account it is before anything is switched on, and a no leaves both as they were.
func TestWorkAsksWhichAccount(t *testing.T) {
	for _, yes := range []bool{true, false} {
		a, u, _ := anApp(t)
		a.Service.list = workList()
		a.Draw()
		b, _ := json.Marshal(workList())
		_ = os.WriteFile(u.told+".list", b, 0o600)
		_ = os.WriteFile(u.told+".account", []byte(`{"who":"me@work.example, at Work Ltd","mark":"abc123","chosen":false}`), 0o600)
		a.press("agent on sonnet", -1)
		u.yes = yes
		for range 6 {
			select {
			case f := <-u.work:
				f()
			case <-time.After(time.Second):
			}
		}
		said, _ := os.ReadFile(u.told)
		if !slices.Contains(u.asked, "Is this your account for work?") {
			t.Error(u.asked)
		}
		if want := map[bool]string{true: "agent account abc123\nagent on sonnet\n"}[yes]; string(said) != want {
			t.Errorf("%v: %q", yes, said)
		}
	}
}
