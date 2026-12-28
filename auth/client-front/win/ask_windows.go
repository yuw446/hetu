package win

import (
	"os"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"

	"hetu-client-front"
)

// A question in Hetu's look: a window of its own with a page of its own (../page/ask.html), never inside the Settings window. When the press of a
// button counts is worked out in ../asking.go. Where the page can't be shown, Windows' own dialog asks (dialog_windows.go).

type question struct {
	*front.Asking
	hwnd   uintptr
	view   *view
	hetu   bool // Hetu asks, so it can be taken back
	seen   bool
	broke  bool
	done   bool
	answer int
}

const (
	askClassName = "HetuClientAsks"
	askWide      = 500
	askBrief     = 15 * time.Second // then it closes by itself, if it's such a one
	wmMove       = 0x0003
	wmKeyDown    = 0x0100
	wmTimer      = 0x0113
	wmSetIcon    = 0x0080
)

var (
	asks     []*question // the last one is in front. One of Hetu's can come up over one of the app's own
	askKnown bool
)

// put asks, and gives the answer's place. 0 is no, and so is closing it.
func (a *app) put(q front.Ask, hetu bool) int {
	if a.front != nil && !a.window.never {
		if got, ok := a.ask(q, hetu); ok {
			return got
		}
	}
	return a.dialog(q.Title, q.Plain(), q.Buttons(), hetu)
}

func (a *app) Busy() bool { return len(asks)+len(dialogs) > 0 }

// over is the window a question belongs to, which can't be used while it's open.
func (a *app) over() uintptr {
	if n := len(asks); n > 0 {
		return asks[n-1].hwnd
	}
	return a.window.owner()
}

func (a *app) ask(ask front.Ask, hetu bool) (int, bool) {
	q := &question{Asking: front.NewAsking(ask), hetu: hetu}
	below := a.over()
	owner := below
	if hetu { // on its own, with a button in the taskbar: Windows hides a window whose owner is minimized
		owner = 0
	}
	if !q.open(owner) {
		return 0, false
	}
	asks = append(asks, q)
	if below != 0 {
		_, _, _ = enableWindow.Call(below, 0)
	}
	began, ended := time.Now(), false
	var m message
	for !q.done && !q.broke {
		if got, _, _ := getMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0); int32(got) <= 0 {
			ended, q.done, q.answer = true, true, 0
			break
		}
		_, _, _ = translateMessage.Call(uintptr(unsafe.Pointer(&m)))
		_, _, _ = dispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
		if q.hetu && a.taken { // nobody waits for the answer any more
			q.done, q.answer = true, 0
		}
		if !q.seen && time.Since(began) > front.Waits || q.Blank(time.Now()) { // then Windows' own dialog asks
			q.broke = true
		} else if q.Brief && time.Since(began) > askBrief {
			q.done, q.answer = true, 0
		}
	}
	asks = asks[:len(asks)-1]
	if below != 0 { // before this one goes, or Windows puts another app in front
		_, _, _ = enableWindow.Call(below, 1)
	}
	if q.view != nil {
		q.view.close()
	}
	h := q.hwnd
	q.hwnd = 0
	_, _, _ = destroyWindow.Call(h)
	if len(dialogs) > 0 {
		dialogs[len(dialogs)-1].hold() // it's in front again, where this one just was
	}
	if ended {
		_, _, _ = postQuit.Call(0) // the loop outside has to hear it too
	}
	a.calm()
	return q.answer, q.done
}

func (q *question) open(owner uintptr) bool {
	if !askKnown {
		class := windowClass{Proc: syscall.NewCallback(askHeard), Instance: module(), Name: utf(askClassName)}
		class.Cursor, _, _ = loadCursor.Call(0, 32512)
		class.Size = uint32(unsafe.Sizeof(class))
		if ok, _, _ := registerClass.Call(uintptr(unsafe.Pointer(&class))); ok == 0 {
			return false
		}
		askKnown = true
	}
	cache, err := os.UserCacheDir()
	if err != nil {
		return false
	}
	h, _, _ := createWindow.Call(askLook, uintptr(unsafe.Pointer(utf(askClassName))), uintptr(unsafe.Pointer(utf(title))), askFrame, 0, 0, 100, 100, owner, 0, module(), 0)
	if h == 0 {
		return false
	}
	q.hwnd = h
	_, _, _ = sendMessage.Call(h, wmSetIcon, 1, icon(1, metric(11))) // for the taskbar. The page has its own
	paint(h)
	q.size(400)
	const every = 100 // ms
	_, _, _ = setTimer.Call(h, 1, every, 0)
	q.view, err = newView(h, filepath.Join(cache, "Hetu Client", "window"), front.AskHTML(), q.heard, func() { q.broke = true })
	if err != nil {
		_, _, _ = destroyWindow.Call(h)
		return false
	}
	return true
}

const (
	askFrame = 0x00C80000 // a caption with a button to close it, and no other size
	askLook  = 0x00000001 // no small icon in the caption
)

// paint gives the frame the page's colours (../page/base.css). Its title is there for whoever has the screen read out; the page says it larger.
func paint(h uintptr) {
	back, on := uint32(0xf8fafb), uint32(0) // blue, green, red
	if dark() {
		back, on = 0x0e1112, 1
	}
	const darkFrame, captionColour, textColour = 20, 35, 36 // Windows 10 doesn't know the last two, and shows a usual frame
	for what, how := range map[uintptr]uint32{darkFrame: on, captionColour: back, textColour: back} {
		_, _, _ = dwmSetAttribute.Call(h, what, uintptr(unsafe.Pointer(&how)), 4)
	}
}

// size gives the page so much height, in the screen's points, or what there is, and puts the window in the middle of the screen the mouse is on.
func (q *question) size(high int) {
	var at point
	_, _, _ = getCursorPos.Call(uintptr(unsafe.Pointer(&at)))
	const nearest = 2
	screen, _, _ := monitorFromPoint.Call(uintptr(*(*uint64)(unsafe.Pointer(&at))), nearest)
	info := monitorInfo{}
	info.Size = uint32(unsafe.Sizeof(info))
	if ok, _, _ := getMonitorInfo.Call(screen, uintptr(unsafe.Pointer(&info))); ok == 0 {
		return
	}
	work := info.Work
	const noZ, noActivate = 0x4, 0x10
	_, _, _ = setWindowPos.Call(q.hwnd, 0, uintptr(work.Left), uintptr(work.Top), 0, 0, noZ|noActivate|1) // there first, for that screen's scale
	dpi, _, _ := getDpiForWindow.Call(q.hwnd)
	if dpi == 0 {
		dpi = 96
	}
	r := rect{0, 0, int32(askWide * dpi / 96), int32(high)}
	_, _, _ = adjustRect.Call(uintptr(unsafe.Pointer(&r)), askFrame, 0, askLook, dpi)
	w, h := r.Right-r.Left, min(r.Bottom-r.Top, work.Bottom-work.Top)
	_, _, _ = setWindowPos.Call(q.hwnd, 0, uintptr(work.Left+(work.Right-work.Left-w)/2), uintptr(work.Top+(work.Bottom-work.Top-h)/2), uintptr(w), uintptr(h), noZ|noActivate)
}

// heard gets what the page says.
func (q *question) heard(text string) {
	if q.done || q.hwnd == 0 {
		return
	}
	switch h := q.Hear(text, time.Now()); {
	case h.Ready:
		q.view.run(q.Script())
	case h.High > 0:
		q.seen = true
		q.size(h.High)
		if q.hetu {
			onTop(q.hwnd)
		}
		_, _, _ = showWindow.Call(q.hwnd, 1)
		q.view.visible()
		_, _, _ = setForeground.Call(q.hwnd)
		if q.hetu && !inFront(q.hwnd) {
			flash(q.hwnd)
		}
		q.view.focus()
	case h.Link:
		link := q.Link
		it.Main(func() { _ = it.Open(link) }) // not from in here: WebView2 waits until this is over
	case h.Done:
		q.done, q.answer = true, h.Answer
	}
}

func askHeard(hwnd, msg, w, l uintptr) uintptr {
	var q *question
	for _, x := range asks {
		if x.hwnd == hwnd {
			q = x
		}
	}
	if q != nil {
		switch msg {
		case wmTimer:
			q.Front(asks[len(asks)-1] == q && inFront(hwnd), time.Now())
			if script := q.Tick(time.Now()); script != "" && q.view != nil {
				q.view.run(script)
			}
			return 0
		case wmActivate:
			q.Front(false, time.Now()) // if it came to the front, the next tick says so, and the second begins there
			if script := q.Tick(time.Now()); script != "" && q.view != nil {
				q.view.run(script)
			}
		case wmClose:
			q.done, q.answer = true, 0
			return 0
		case wmKeyDown: // while the page doesn't have the keyboard
			if (w == 0x0D || w == 0x1B) && !q.Early(time.Now()) {
				q.done, q.answer = true, 0
				return 0
			}
		case wmMove:
			q.Again(time.Now())
		case wmSize:
			q.Again(time.Now())
			if q.view != nil {
				q.view.fit(hwnd)
			}
		case wmSetFocus:
			if q.view != nil && q.seen {
				q.view.focus()
			}
		case wmDpiChanged:
			r := *(*rect)(unsafe.Add(unsafe.Pointer(nil), l))
			_, _, _ = setWindowPos.Call(hwnd, 0, uintptr(r.Left), uintptr(r.Top), uintptr(r.Right-r.Left), uintptr(r.Bottom-r.Top), 0x14)
			return 0
		}
	}
	r, _, _ := defWindowProc.Call(hwnd, msg, w, l)
	return r
}

func inFront(hwnd uintptr) bool {
	h, _, _ := getForeground.Call()
	return h == hwnd
}
