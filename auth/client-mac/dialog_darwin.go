package main

import (
	"path/filepath"
	"strings"
	"time"

	"github.com/ebitengine/purego/objc"

	"hetu-client-front"
)

// The windows that wait for an answer. Questions come in Hetu's look (ask_darwin.go); macOS's own alert says how something went, takes what is typed,
// asks before an update, and asks wherever the page can't be shown.

// modal is a window that everything else waits for.
type modal struct {
	window objc.ID
	hetu   bool // Hetu asks, so it can be taken back
	taken  bool // it was
	ends   bool // it waits no more, though another may still be over it
}

// during runs f, which waits for an answer in that window.
func (a *app) during(m *modal, f func()) {
	a.modals = append(a.modals, m)
	f()
	a.modals = a.modals[:len(a.modals)-1]
	if n := len(a.modals); n > 0 && a.modals[n-1].ends { // it was over while this one was in front of it
		a.modals[n-1].stop()
	}
	a.front.Calm()
}

// stop ends the wait. A window with another over it goes once that is closed: during. The event is for a loop that sleeps: it only looks up after one.
func (m *modal) stop() {
	m.ends = true
	if it.ns.Send(sel("modalWindow")) != m.window {
		return
	}
	const stopped, applicationDefined = -1000, 15
	it.ns.Send(sel("stopModalWithCode:"), stopped)
	wake := class("NSEvent").Send(sel("otherEventWithType:location:modifierFlags:timestamp:windowNumber:context:subtype:data1:data2:"),
		applicationDefined, point{}, uint(0), float64(0), 0, objc.ID(0), int16(0), 0, 0)
	it.ns.Send(sel("postEvent:atStart:"), wake, true)
}

func (a *app) Busy() bool { return len(a.modals) > 0 }

func (a *app) Unask() {
	for _, m := range a.modals {
		if m.hetu {
			m.taken = true
			m.stop()
		}
	}
}

func (a *app) Sure(title, words, no, yes string) bool {
	return a.put(front.Own(title, words, no, yes), false) == 1
}

func (a *app) Choose(q front.Ask) int { return a.put(q, true) }

// put asks, and gives the answer's place. 0 is no, and so is closing it. -1: the question was taken back.
func (a *app) put(q front.Ask, hetu bool) int {
	if got, ok := a.ask(q, hetu); ok {
		return got
	}
	return a.alert(q.Title, q.Plain(), q.Buttons(), hetu)
}

func newAlert(title, words string) objc.ID {
	al := class("NSAlert").Send(sel("new"))
	al.Send(sel("setMessageText:"), str(title))
	al.Send(sel("setInformativeText:"), str(words))
	it.ns.Send(sel("activateIgnoringOtherApps:"), true)
	return al
}

// alert is a question in macOS's own window. The first answer is no, and what Return presses. A yes can't be pressed for a second: a click meant for
// something else may be on its way.
func (a *app) alert(title, words string, answers []string, hetu bool) int {
	al := newAlert(title, words)
	yes := []objc.ID{}
	for i, x := range answers {
		if b := al.Send(sel("addButtonWithTitle:"), str(x)); i > 0 {
			b.Send(sel("setEnabled:"), false)
			yes = append(yes, b)
		}
	}
	over := false // read and written on the main thread alone
	time.AfterFunc(front.Dead, func() {
		a.Main(func() {
			for _, b := range yes {
				if !over {
					b.Send(sel("setEnabled:"), true)
				}
			}
		})
	})
	m, got := &modal{window: al.Send(sel("window")), hetu: hetu}, 0
	if hetu {
		onTop(m.window)
		a.Main(func() { // once it's there: macOS may leave another app the active one
			if !over {
				m.window.Send(sel("orderFrontRegardless"))
			}
		})
	}
	a.during(m, func() { got = objc.Send[int](al, sel("runModal")) })
	over = true
	al.Send(sel("release"))
	if m.taken {
		return -1
	}
	if at := got - 1000; at > 0 && at < len(answers) { // 1000 is the first button
		return at
	}
	return 0
}

func (a *app) Tell(title, words string) {
	al := newAlert(title, words)
	a.during(&modal{window: al.Send(sel("window"))}, func() { al.Send(sel("runModal")) })
	al.Send(sel("release"))
}

func (a *app) Ask(title, words, example, yes string) string {
	al := newAlert(title, words)
	al.Send(sel("addButtonWithTitle:"), str(yes))
	al.Send(sel("addButtonWithTitle:"), str("Cancel"))
	field := class("NSTextField").Send(sel("alloc")).Send(sel("initWithFrame:"), rect{Size: size{W: 240, H: 24}})
	field.Send(sel("setPlaceholderString:"), str(example))
	al.Send(sel("setAccessoryView:"), field)
	al.Send(sel("window")).Send(sel("setInitialFirstResponder:"), field)
	got := ""
	a.during(&modal{window: al.Send(sel("window"))}, func() {
		if objc.Send[int](al, sel("runModal")) == 1000 { // the first button
			got = strings.TrimSpace(text(field.Send(sel("stringValue"))))
		}
	})
	field.Send(sel("release"))
	al.Send(sel("release"))
	return got
}

func (a *app) Pick(title, kind string) (file string) {
	it.ns.Send(sel("activateIgnoringOtherApps:"), true)
	p := class("NSOpenPanel").Send(sel("openPanel")) // one file, and no folder, unless it's told otherwise
	p.Send(sel("setMessage:"), str(title))
	p.Send(sel("setAllowedFileTypes:"), class("NSArray").Send(sel("arrayWithObject:"), str(strings.TrimPrefix(kind, "."))))
	a.during(&modal{window: p}, func() {
		if objc.Send[int](p, sel("runModal")) == 1 {
			file = text(p.Send(sel("URL")).Send(sel("path")))
		}
	})
	if !strings.EqualFold(filepath.Ext(file), kind) {
		return ""
	}
	return file
}
