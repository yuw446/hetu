package front

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

// besideUI is a UI that can open its window without taking the keyboard.
type besideUI struct {
	*fakeUI
	free bool
}

func (u *besideUI) Free() bool { return u.free }
func (u *besideUI) Aside()     { u.opened = append(u.opened, "aside") }

func TestHetuOpensTheWindow(t *testing.T) {
	a, f, _ := anApp(t)
	u := &besideUI{fakeUI: f, free: true}
	a.Service.list.Agent.Models[0].On = true
	var told strings.Builder
	a.Service.in = nopClose{&told}
	work := func() {
		for len(f.work) > 0 {
			(<-f.work)()
		}
	}
	ask := func(n int) { a.Service.now.Show = n; a.Draw(); a.Draw(); work() }

	ask(1)
	if len(f.opened) != 0 {
		t.Fatal("this UI can’t:", f.opened)
	}
	a.UI = u
	u.free = false
	ask(2)
	u.free = true
	a.Draw()
	work()
	if len(f.opened) != 0 {
		t.Fatal("it doesn’t wait for a better moment:", f.opened)
	}
	f.busy = true
	ask(3)
	f.busy = false
	if len(f.opened) != 0 {
		t.Fatal("over a question:", f.opened)
	}
	ask(4)
	if !slices.Equal(f.opened, []string{"aside"}) {
		t.Fatal(f.opened)
	}
	b, _ := json.Marshal(f.drawn.Page)
	if to := f.drawn.Page.Lead; to == nil || to.N != 4 || to.Group != "ai" || !strings.Contains(string(b), "hetu.example asked for this window") {
		t.Fatalf("%s", b)
	}
	if !f.drawn.Page.May("agentday chats", 60) {
		t.Error("the number can be changed there")
	}
	ask(0)
	if len(f.opened) != 1 || f.drawn.Page.Lead == nil {
		t.Error("the window stays as it is")
	}
	a.Closed()
	a.Closed()
	work()
	if told.String() != "shut\n" || f.drawn.Page.Lead != nil {
		t.Errorf("%q %v", told.String(), f.drawn.Page.Lead)
	}
}

type nopClose struct{ *strings.Builder }

func (nopClose) Close() error { return nil }
