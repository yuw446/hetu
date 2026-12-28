package main

import (
	"time"

	"github.com/ebitengine/purego/objc"

	"hetu-client-front"
)

// A question in Hetu's look: a window of its own with a page of its own (../client-front/page/ask.html), never inside the Settings window. When the
// press of a button counts is worked out in ../client-front/asking.go. Where the page can't be shown, macOS's own alert asks (dialog_darwin.go).

type question struct {
	*front.Asking
	modal
	view  *view
	high  int
	at    rect // where the window was, to know that it moved
	began time.Time
	broke bool
	done  bool
	got   int
}

const (
	askWide  = 500
	askBrief = 15 * time.Second // then it closes by itself, if it's such a one
	askTicks = 100 * time.Millisecond
)

var questions []*question // the last one is in front

// ask gives the answer's place, or not ok when the page can't be shown.
func (a *app) ask(ask front.Ask, hetu bool) (got int, ok bool) {
	const titled, closable = 1, 2
	q := &question{Asking: front.NewAsking(ask), began: time.Now()}
	q.hetu = hetu
	q.window = newWindow("Hetu", titled|closable, askWide, 400)
	questions = append(questions, q)
	a.during(&q.modal, func() {
		q.view = newView(q.window, front.AskHTML(), q.heard, func() { q.end(true, 0) })
		until(func() bool { return q.high > 0 || q.done || q.broke || q.taken }, front.Waits) // out of sight until it has its size
		if q.high == 0 {
			q.broke = true
		}
		if !q.done && !q.broke && !q.taken {
			q.show()
			go q.ticks()
			a.ns.Send(sel("runModalForWindow:"), q.window)
		}
	})
	questions = questions[:len(questions)-1]
	q.window.Send(sel("orderOut:"), objc.ID(0))
	q.window.Send(sel("setDelegate:"), objc.ID(0))
	q.window.Send(sel("setContentView:"), objc.ID(0))
	q.view.close()
	q.window.Send(sel("release"))
	if q.taken {
		return -1, true
	}
	return q.got, q.done
}

// show puts it in front of everything, in the middle of the screen the mouse is on.
func (q *question) show() {
	onTop(q.window)
	screen := q.window.Send(sel("screen"))
	mouse, all := objc.Send[point](class("NSEvent"), sel("mouseLocation")), class("NSScreen").Send(sel("screens"))
	for i := range objc.Send[int](all, sel("count")) {
		s := all.Send(sel("objectAtIndex:"), uint(i))
		if f := objc.Send[rect](s, sel("frame")); mouse.X >= f.Origin.X && mouse.X < f.Origin.X+f.Size.W && mouse.Y >= f.Origin.Y && mouse.Y < f.Origin.Y+f.Size.H {
			screen = s
		}
	}
	scale := objc.Send[float64](q.window, sel("backingScaleFactor")) // the page counted with this one
	inside := size{W: askWide, H: float64(q.high) / max(scale, 1)}
	if screen != 0 {
		there := objc.Send[rect](screen, sel("visibleFrame"))
		f := objc.Send[rect](q.window, sel("frameRectForContentRect:"), rect{Size: inside})
		f.Size.H = min(f.Size.H, there.Size.H)
		f.Origin = point{X: there.Origin.X + (there.Size.W-f.Size.W)/2, Y: there.Origin.Y + (there.Size.H-f.Size.H)/2}
		q.window.Send(sel("setFrame:display:"), f, true)
	} else {
		q.window.Send(sel("setContentSize:"), inside)
	}
	q.at = objc.Send[rect](q.window, sel("frame"))
	it.ns.Send(sel("activateIgnoringOtherApps:"), true)
	q.window.Send(sel("makeKeyAndOrderFront:"), objc.ID(0))
	q.window.Send(sel("orderFrontRegardless")) // macOS may leave another app the active one
	q.window.Send(sel("makeFirstResponder:"), q.view.web)
}

// onTop is for a window that stays over those of other apps, on the space in use and beside an app that fills the screen.
func onTop(window objc.ID) {
	const modalPanel, activeSpace, besideFullScreen = 8, 1 << 1, 1 << 8
	window.Send(sel("setLevel:"), modalPanel)
	window.Send(sel("setCollectionBehavior:"), uint(activeSpace|besideFullScreen))
}

// ticks looks at the window ten times a second for as long as the question is there.
func (q *question) ticks() {
	over := make(chan bool, 1)
	for range time.Tick(askTicks) {
		it.Main(func() { over <- !q.tick() })
		if <-over {
			return
		}
	}
}

func (q *question) tick() bool {
	n := len(questions)
	if n == 0 || q.done || q.broke || q.taken {
		return false
	}
	now := time.Now()
	if at := objc.Send[rect](q.window, sel("frame")); at != q.at {
		q.at = at
		q.Again(now)
	}
	first := it.modals[len(it.modals)-1] == &q.modal && objc.Send[bool](it.ns, sel("isActive")) && objc.Send[bool](q.window, sel("isKeyWindow"))
	q.Front(first, now)
	if script := q.Tick(now); script != "" {
		q.view.run(script)
	}
	if q.Blank(now) { // then macOS's own alert asks
		q.end(true, 0)
	} else if q.Brief && now.Sub(q.began) > askBrief {
		q.end(false, 0)
	}
	return true
}

// end is the last word on a question: an answer, or that its page doesn't work.
func (q *question) end(broke bool, got int) {
	if q.done || q.broke {
		return
	}
	q.broke, q.done, q.got = broke, !broke, got
	q.stop()
}

// heard gets what the page says.
func (q *question) heard(text string) {
	if q.done || q.broke {
		return
	}
	switch h := q.Hear(text, time.Now()); {
	case h.Ready:
		q.view.run(q.Script())
	case h.High > 0:
		q.high = h.High
	case h.Link:
		_ = it.Open(q.Link)
	case h.Done:
		q.end(false, h.Answer)
	}
}
