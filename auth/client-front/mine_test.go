package front

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

type fakeBoards struct {
	did  []string
	fail error
}

func (b *fakeBoards) Open(home string) (string, error) {
	b.did = append(b.did, "open "+home)
	return "http://127.0.0.1:47611/open/1", b.fail
}

func (b *fakeBoards) Take(home, file string) (string, error) {
	b.did = append(b.did, "take "+file)
	return "http://127.0.0.1:47611/open/2", b.fail
}
func (b *fakeBoards) Stop() { b.did = append(b.did, "stop") }

func mineList(paired, on bool) (l List) {
	if paired {
		l = aList()
	}
	_ = json.Unmarshal([]byte(`{"mine":{"home":"/m","models":[{"model":"gemma","on":true},{"model":"far"}]},"models":[{"place":"Ollama","model":"gemma","on":true}]}`), &l)
	l.Mine.On, l.Mine.Here = on, on
	return l
}

func groups(p Page) (all []string) {
	for _, g := range p.Groups {
		all = append(all, g.ID)
	}
	return all
}

func does(p Page) (all []string) {
	for _, r := range everyRow(p) {
		if r.Do != "" {
			all = append(all, r.Do)
		}
	}
	return all
}

func TestWithoutAnAccount(t *testing.T) {
	mac, pc := System{Here: "this Mac", Offline: true}, System{Here: "this PC"}
	first := Window(State{}, mineList(false, false), false, mac)
	if got := does(first); !slices.Equal(got, []string{"pair", "mine on", "login"}) {
		t.Errorf("the first window: %v", got)
	}
	if b, _ := json.Marshal(first); !strings.Contains(string(b), "Once a day the app asks hetu.faye.run") || !strings.Contains(string(b), "internet address") {
		t.Error("it doesn’t say what is asked and what is seen")
	}
	if Window(State{}, mineList(false, false), false, pc).May("mine on", -1) {
		t.Error("Windows can’t do it yet")
	}

	l := mineList(false, true)
	p := Window(State{State: "alone"}, l, true, mac)
	if !slices.Equal(groups(p), []string{"general", "ai", "copies"}) || p.Dot != "green" {
		t.Errorf("%v %s", groups(p), p.Dot)
	}
	for _, do := range []string{"pair", "mine unshare gemma", "mine share far", "mine file", "mine delete", "place", "keep on"} {
		if !p.May(do, -1) {
			t.Errorf("no %q in %v", do, does(p))
		}
	}
	for _, do := range does(p) { // nothing that would be for a Hetu
		if what, _ := split(do); !slices.Contains([]string{"pair", "mine", "login", "place", "keep", "quick"}, what) {
			t.Errorf("%q without a Hetu", do)
		}
	}
	menu := func(now State, l List, running bool) (all []string) {
		for _, i := range Menu(now, l, running, false, mac) {
			if i.Do != "" && i.Do != "settings" {
				all = append(all, i.Do)
			}
		}
		return all
	}
	if got := menu(State{State: "alone", Model: "gemma"}, l, true); !slices.Equal(got, []string{"open", "press stop", "pause", "quit"}) {
		t.Errorf("menu %v", got)
	}
	// its Hetu removed this computer, and these boards go on
	l = mineList(true, true)
	if got := menu(State{State: "alone"}, l, true); !slices.Contains(got, "repair") || !slices.Contains(got, "pause") {
		t.Errorf("menu after it was removed: %v", got)
	}
	if p := Window(State{State: "alone"}, l, true, mac); p.Dot != "orange" || !p.May("repair", -1) || !p.May("mine open", -1) {
		t.Errorf("after it was removed: %s %v", p.Dot, does(p))
	}
	p = Window(State{State: "connected"}, l, true, mac)
	if !p.May("mine unshare gemma", -1) || !p.May("share gemma", -1) || p.May("share far", -1) { // theirs has gemma, a Hetu's doesn't
		t.Error("the two lists of models aren’t apart")
	}
	if !Window(State{}, mineList(true, false), true, mac).May("mine on", -1) {
		t.Error("no way to begin beside a Hetu")
	}
}

func TestPressesWithoutAnAccount(t *testing.T) {
	told := "" // where the newest app's service writes
	try := func(l List, state string, running bool) (*App, *fakeUI, *fakeBoards) {
		a, u, _ := anApp(t)
		b, _ := json.Marshal(l)
		told = toldFile(a)
		_ = os.WriteFile(told+".list", b, 0o600)
		a.System.Offline = true
		a.Service.list, a.Service.now, a.Service.wanted = l, State{State: state}, running
		a.Draw()
		return a, u, a.Boards.(*fakeBoards)
	}
	press := func(u *fakeUI, begin func()) { // until it's over
		n := u.said
		for begin(); u.said == n; {
			select {
			case f := <-u.work:
				f()
			case <-time.After(30 * time.Second):
				t.Fatal("nothing ended")
			}
		}
	}
	lines := func() []string {
		b, _ := os.ReadFile(told)
		return strings.Split(string(b), "\n")
	}
	page := func(a *App, do string) { a.FromPage(a.page.N, do, -1) }

	a, u, b := try(mineList(false, true), "alone", true)
	press(u, func() { page(a, "mine share far") })
	if got := lines(); got[0] != "mine share far" || len(u.asked) != 0 {
		t.Errorf("told %q, asked %q", got, u.asked)
	}
	press(u, func() { a.Do("open") })
	if !slices.Equal(b.did, []string{"open /m"}) || !slices.Equal(u.opened, []string{"http://127.0.0.1:47611/open/1"}) {
		t.Errorf("did %q, opened %q", b.did, u.opened)
	}
	u.typed = "/x/board.json"
	press(u, func() { page(a, "mine file") })
	b.fail = errors.New("It holds\nno board.")
	press(u, func() { page(a, "mine file") })
	if len(u.opened) != 2 || b.did[1] != "take /x/board.json" || !slices.Equal(u.asked, []string{"That didn’t work"}) {
		t.Errorf("did %q, opened %q, asked %q", b.did, u.opened, u.asked)
	}

	a, u, b = try(mineList(false, true), "alone", true)
	u.yes = false
	page(a, "mine delete")
	if len(b.did) != 0 || len(u.work) != 0 {
		t.Error("deleted after a no")
	}
	u.yes = true
	press(u, func() { page(a, "mine delete") })
	if got := lines(); got[0] != "mine delete" || !slices.Equal(b.did, []string{"stop"}) {
		t.Errorf("told %q, did %q", got, b.did)
	}
	if _, _, running := a.Service.Look(); running {
		t.Error("the service goes on for nothing")
	}

	a, u, b = try(mineList(true, true), "paused", false) // someone paused it, for their Hetu
	press(u, func() { page(a, "mine open") })
	press(u, func() { a.Do("mine on") })
	if _, _, running := a.Service.Look(); running || len(b.did) != 2 {
		t.Error("a pause ended by itself")
	}
	a.Do("open")
	if last := u.opened[len(u.opened)-1]; last != "https://hetu.example" {
		t.Errorf("opened %s", last)
	}

	s := &Service{Changed: func() {}, wanted: true, alone: true, now: State{State: "alone"}}
	if got := s.Update("1", "/f"); !slices.Equal(got, []string{"update", "1", "/f", "--alone"}) {
		t.Errorf("update: %q", got)
	}
	s.Paired()
	if now, _, _ := s.Look(); now.State != "connecting" || s.alone || s.run != 0 {
		t.Errorf("after pairing: %+v", s)
	}
}

// A service whose Hetu removed this computer goes on for the boards that live here, if there are any.
func TestRemovedGoesOnAlone(t *testing.T) {
	told := filepath.Join(t.TempDir(), "told")
	t.Setenv("HETU_TEST_REMOVED", told)
	for _, on := range []bool{false, true} {
		_ = os.Remove(told)
		s := &Service{Path: os.Args[0], Changed: func() {}}
		s.list = mineList(true, on)
		s.wanted = true
		if again := s.once(0); again != on || s.wanted != on {
			t.Fatalf("on %v: again %v", on, again)
		}
		if on {
			s.once(0)
		}
		b, _ := os.ReadFile(told)
		if want := map[bool]string{false: "start --front\n", true: "start --front\nstart --front --alone\n"}[on]; string(b) != want {
			t.Errorf("ran %q", b)
		}
	}
}
