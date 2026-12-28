package main

import (
	"encoding/json"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"

	"hetu-client-front"
)

// The Settings window: a frame of macOS's own with the page in it.

type window struct {
	ns      objc.ID
	view    *view // none while the window says that its page can't be drawn: unseen_darwin.go
	page    front.Page
	shown   int // the drawing the page has
	drawing *front.Drawing
	second  bool    // it's the second page in a row, for the first came late
	cover   objc.ID // over the page until it's drawn, for WebKit is white until then
}

func (a *app) Settings() {
	w := &a.window
	w.make()
	a.ns.Send(sel("activateIgnoringOtherApps:"), true)
	w.ns.Send(sel("makeKeyAndOrderFront:"), objc.ID(0))
	w.ns.Send(sel("makeFirstResponder:"), w.view.web)
}

// Aside shows the window over the others and leaves the keyboard where it is.
func (a *app) Aside() {
	a.window.make()
	a.window.ns.Send(sel("orderFrontRegardless"))
}

// Free: nobody types in the window or put it away in the Dock, and the screen is on and not locked.
func (a *app) Free() bool {
	if ns := a.window.ns; ns != 0 && (objc.Send[bool](ns, sel("isKeyWindow")) || objc.Send[bool](ns, sel("isMiniaturized"))) {
		return false
	}
	return seen()
}

// seen asks macOS whether someone could see a window now. When it doesn't say, nobody can.
func seen() bool {
	session, err := purego.Dlsym(purego.RTLD_DEFAULT, "CGSessionCopyCurrentDictionary")
	if err != nil {
		return false
	}
	asleep, err := purego.Dlsym(purego.RTLD_DEFAULT, "CGDisplayIsAsleep")
	if err != nil {
		return false
	}
	display, err := purego.Dlsym(purego.RTLD_DEFAULT, "CGMainDisplayID")
	if err != nil {
		return false
	}
	at, _, _ := purego.SyscallN(session)
	if at == 0 {
		return false
	}
	of := objc.ID(at) // a CFDictionary is an NSDictionary
	defer of.Send(sel("release"))
	yes := func(key string) bool {
		v := of.Send(sel("objectForKey:"), str(key))
		return v != 0 && objc.Send[bool](v, sel("boolValue"))
	}
	main, _, _ := purego.SyscallN(display)
	off, _, _ := purego.SyscallN(asleep, main)
	return yes("kCGSSessionOnConsoleKey") && !yes("CGSSessionScreenIsLocked") && uint32(off) == 0
}

func (w *window) make() {
	if w.ns == 0 {
		const titled, closable, small, sizes = 1, 2, 4, 8
		w.ns = newWindow("Hetu Client Settings", titled|closable|small|sizes, 820, 640)
		w.ns.Send(sel("setContentMinSize:"), size{W: 520, H: 360})
		w.ns.Send(sel("center"))
	}
	if w.view == nil {
		w.second = false
		w.load()
	}
}

// load puts a new page in the window, in place of one that's there, and watches whether it's drawn.
func (w *window) load() {
	w.arrived()
	if old := w.view; old != nil {
		defer old.close()
	}
	var made *view
	w.shown, w.drawing = 0, &front.Drawing{}
	made = newView(w.ns, front.HTML(), w.heard, func() {
		if w.view == made {
			w.lost()
		}
	})
	w.view = made
	w.hide()
	go w.watch(made)
}

func (w *window) heard(text string) {
	var said struct {
		Do       string
		Value, N int
	}
	if json.Unmarshal([]byte(text), &said) != nil {
		return
	}
	if w.drawing.Hear(said.Do) {
		if said.Do == "ready" {
			w.shown = 0
			w.draw(w.page)
		} else if w.drawing.Late {
			w.late()
		} else {
			w.arrived()
		}
		return
	}
	it.Main(func() { it.front.FromPage(said.N, said.Do, said.Value) }) // not from in here: a question may wait for long
}

func (w *window) draw(p front.Page) {
	w.page = p
	if w.view == nil || !w.drawing.Ready || w.shown == p.N {
		return
	}
	if b, err := json.Marshal(p); err == nil { // with every < and > written out
		w.shown = p.N
		w.view.run("hetu.show(" + string(b) + ")")
	}
}

func (a *app) Said(do string) {
	if w := &a.window; w.view != nil && w.drawing.Ready {
		b, _ := json.Marshal(do)
		w.view.run("hetu.done(" + string(b) + ")")
	}
}

func (w *window) close() {
	v, n := w.view, w.ns
	w.arrived()
	w.view, w.ns, w.shown = nil, 0, 0
	n.Send(sel("orderOut:"), objc.ID(0))
	n.Send(sel("setDelegate:"), objc.ID(0))
	n.Send(sel("setContentView:"), objc.ID(0))
	if v != nil {
		v.close()
	}
	n.Send(sel("autorelease")) // it may be in the middle of closing
	it.front.Closed()
}

// closing: someone pressed the button that closes a window. On a question that's a no. Each goes in its own way, so never by macOS's.
func closing(_ objc.ID, _ objc.SEL, sender objc.ID) bool {
	for _, q := range questions {
		if q.window == sender {
			q.end(false, 0)
			return false
		}
	}
	if sender == it.window.ns && sender != 0 {
		it.window.close()
	}
	return false
}

// cameUp: a click that brought the Settings window to the front isn't a press in it.
func cameUp(_ objc.ID, _ objc.SEL, note objc.ID) {
	if n := note.Send(sel("object")); n == it.window.ns && n != 0 {
		it.front.Calm()
	}
}
