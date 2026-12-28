package win

import (
	"encoding/binary"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"

	"hetu-client-front"
)

// Questions and notes have a page in Hetu's look (ask_windows.go). These are Windows' own dialogs, for where there is none. In every one, the first button says no or nothing, has the keyboard, and is what Return, Space and Escape press.

func itoa(n int) string { return strconv.Itoa(n) }

const firstButton = 100

func (a *app) Tell(head, words string) {
	a.put(front.Ask{From: title, Title: head, Why: words, No: "Close"}, false)
}

func (a *app) Sure(head, words, no, yes string) bool {
	return a.put(front.Own(head, words, no, yes), false) == 1
}

func (a *app) Choose(q front.Ask) int {
	a.taken = false
	got := a.put(q, true)
	if a.taken {
		return -1
	}
	return got
}

func (a *app) Unask() { a.taken = true } // its timer sees that

// dialogConfig is TASKDIALOGCONFIG, which Windows lays out without gaps.
type dialogConfig [160]byte

func (c *dialogConfig) number(at int, n uint32)   { binary.LittleEndian.PutUint32(c[at:], n) }
func (c *dialogConfig) address(at int, p uintptr) { binary.LittleEndian.PutUint64(c[at:], uint64(p)) }

// open is what's known of a dialog on the screen. One of Hetu's questions can come up while another dialog is open, so there may be two.
type open struct {
	window       uintptr
	buttons      int
	asked, top   bool // asked: it's Hetu's question, which can be taken back
	dead         bool // only the first button can be pressed
	since, ticks uintptr
	over         <-chan struct{} // it only says that something goes on, and closes when that's over
}

const press, enable, moves = 0x400 + 102, 0x400 + 111, 0x400 + 107 // moves: the bar

// hold leaves only the button that says no, for a second: a click meant for something else may be on its way.
func (o *open) hold() {
	o.dead, o.since = true, o.ticks
	for i := 1; i < o.buttons; i++ {
		_, _, _ = sendMessage.Call(o.window, enable, uintptr(firstButton+i), 0)
	}
}

func (o *open) tick(at uintptr) {
	o.ticks = at
	select {
	case <-o.over: // never, where there is none
		_, _, _ = sendMessage.Call(o.window, press, firstButton, 0)
		return
	default:
	}
	if o.asked && !o.top { // in front of everything, once it has its place
		o.top = true
		onTop(o.window)
		if !inFront(o.window) {
			flash(o.window)
		}
	}
	if o.asked && it.taken { // nobody waits for the answer any more
		_, _, _ = sendMessage.Call(o.window, press, firstButton, 0)
	} else if o.dead && at-o.since >= 1000 {
		o.dead = false
		for i := 1; i < o.buttons; i++ {
			_, _, _ = sendMessage.Call(o.window, enable, uintptr(firstButton+i), 1)
		}
	}
}

var (
	dialogs    []*open // the last one is in front
	dialogSays = syscall.NewCallback(func(hwnd, msg, w, _, at uintptr) uintptr {
		const created, timer = 0, 4
		if at >= uintptr(len(dialogs)) {
			return 0
		}
		switch o := dialogs[at]; msg {
		case created:
			o.window = hwnd
			if o.over != nil {
				_, _, _ = sendMessage.Call(hwnd, moves, 1, 0)
			}
			o.hold()
			_, _, _ = setForeground.Call(hwnd)
		case timer:
			o.tick(w)
		}
		return 0
	})
)

// dialog gives the place of the button that was pressed. Closing it counts as the first.
func (a *app) dialog(head, words string, buttons []string, asked bool) int {
	return a.opens(&open{buttons: len(buttons), asked: asked}, head, words, buttons)
}

// during does something that takes a moment, away from the main goroutine, and shows that it goes on.
func (a *app) during(head string, f func()) {
	done := make(chan struct{})
	go func() { f(); close(done) }()
	select {
	case <-done: // too quick to say anything
	case <-time.After(500 * time.Millisecond):
		a.opens(&open{buttons: 1, over: done}, head, "", []string{"Hide"})
		<-done
	}
}

func (a *app) opens(o *open, head, words string, buttons []string) int {
	const canCancel, timer, fits, bar = 0x8, 0x800, 0x01000000, 0x400
	var c dialogConfig
	// Windows gets these as bare addresses inside c, so each is pinned: while the dialog is open, Go may move what isn't.
	var held runtime.Pinner
	defer held.Unpin()
	list, says := make([]byte, 12*len(buttons)), [...]*uint16{utf(title), utf(head), utf(words)}
	held.Pin(&list[0])
	for _, p := range says {
		held.Pin(p)
	}
	for i, b := range buttons {
		p := utf(twice(b))
		held.Pin(p)
		binary.LittleEndian.PutUint32(list[12*i:], uint32(firstButton+i))
		binary.LittleEndian.PutUint64(list[12*i+4:], uint64(uintptr(unsafe.Pointer(p))))
	}
	c.number(0, uint32(len(c)))
	if below := a.over(); !o.asked {
		c.address(4, below)
	} else if below != 0 { // on its own, as in ask_windows.go
		_, _, _ = enableWindow.Call(below, 0)
		defer enableWindow.Call(below, 1)
	}
	c.address(12, module())
	how := uint32(canCancel | timer | fits)
	if o.over != nil {
		how |= bar
	}
	c.number(20, how)
	c.address(28, uintptr(unsafe.Pointer(says[0])))
	c.address(44, uintptr(unsafe.Pointer(says[1])))
	c.address(52, uintptr(unsafe.Pointer(says[2])))
	c.number(60, uint32(len(buttons)))
	c.address(64, uintptr(unsafe.Pointer(&list[0])))
	c.number(72, firstButton)
	c.address(140, dialogSays)
	c.address(148, uintptr(len(dialogs)))
	dialogs = append(dialogs, o)
	var got int32
	failed, _, _ := taskDialog.Call(uintptr(unsafe.Pointer(&c)), uintptr(unsafe.Pointer(&got)), 0, 0)
	dialogs = dialogs[:len(dialogs)-1]
	if len(dialogs) > 0 {
		dialogs[len(dialogs)-1].hold() // it's in front again, where this one just was
	}
	a.calm()
	if n := int(got) - firstButton; int32(failed) >= 0 && n > 0 && n < len(buttons) {
		return n
	}
	return 0
}

func (a *app) calm() {
	if a.front != nil {
		a.front.Calm()
	}
}

// ---------- one with a line to type in ----------

type typing struct {
	head, example, got string
	font               uintptr
}

var (
	typed     typing
	typedSays = syscall.NewCallback(func(hwnd, msg, w, l uintptr) uintptr {
		const ok, cancel = 1, 2
		switch msg {
		case wmInitDialog:
			dpi, _, _ := getDpiForWindow.Call(hwnd)
			if dpi == 0 {
				dpi = 96
			}
			typed.font, _, _ = createFont.Call(uintptr(-int32(12*dpi/72)), 0, 0, 0, 600, 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(utf("Segoe UI"))))
			if h, _, _ := getDlgItem.Call(hwnd, 11); h != 0 && typed.font != 0 {
				_, _, _ = sendMessage.Call(h, wmSetFont, typed.font, 1)
			}
			if h, _, _ := getDlgItem.Call(hwnd, 10); h != 0 {
				const example = 0x1501 // EM_SETCUEBANNER
				_, _, _ = sendMessage.Call(h, example, 1, uintptr(unsafe.Pointer(utf(typed.example))))
			}
			_, _, _ = setForeground.Call(hwnd)
			return 1
		case wmCommand:
			switch w & 0xffff {
			case ok:
				var text [4096]uint16
				_, _, _ = getDlgItemText.Call(hwnd, 10, uintptr(unsafe.Pointer(&text[0])), uintptr(len(text)))
				typed.got = strings.TrimSpace(syscall.UTF16ToString(text[:]))
				_, _, _ = endDialog.Call(hwnd, ok)
				return 1
			case cancel:
				_, _, _ = endDialog.Call(hwnd, cancel)
				return 1
			}
		case wmClose:
			_, _, _ = endDialog.Call(hwnd, cancel)
			return 1
		}
		return 0
	})
)

// Ask gives what was typed. Here Return means yes, as someone has just typed something.
func (a *app) Ask(head, words, example, yes string) string {
	typed = typing{head: head, example: example}
	const wide, edge = 280, 12
	high := func(text string, chars, line int) (h int) { // room enough: nothing here is ever cut off
		for _, l := range strings.Split(text, "\n") {
			h += line * (1 + len([]rune(l))/chars)
		}
		return h
	}
	top := high(head, 38, 14)
	mid := high(words, 62, 9)
	all := edge + top + 4 + mid + 8 + 14 + 14 + 14 + edge
	t := &template{}
	const popup, caption, menu, modal, font, centre, foreground = 0x80000000, 0x00C00000, 0x00080000, 0x80, 0x48, 0x800, 0x200
	t.long(popup | caption | menu | modal | font | centre | foreground)
	t.long(0)
	t.short(5, 0, 0, wide, all, 0, 0)
	t.text(title)
	t.short(9)
	t.text("Segoe UI")
	const visible, stop, border, scrolls, main = 0x50000000, 0x10000, 0x800000, 0x80, 1
	const static, edit, button, plain = 0x82, 0x81, 0x80, 0x80 // plain: an “&” is only that
	t.item(visible|plain, edge, edge, wide-2*edge, top, 11, static, head)
	t.item(visible|plain, edge, edge+top+4, wide-2*edge, mid, 12, static, words)
	t.item(visible|stop|border|scrolls, edge, edge+top+4+mid+8, wide-2*edge, 14, 10, edit, "")
	t.item(visible|stop|main, wide-edge-2*72-6, all-edge-14, 72, 14, 1, button, twice(yes))
	t.item(visible|stop, wide-edge-72, all-edge-14, 72, 14, 2, button, "Cancel")
	_, _, _ = dialogBox.Call(module(), uintptr(unsafe.Pointer(&t.b[0])), a.over(), typedSays, 0)
	runtime.KeepAlive(t)
	if typed.font != 0 {
		_, _, _ = deleteObject.Call(typed.font)
	}
	a.calm()
	return typed.got
}

// template is a dialog's plan, as DialogBoxIndirectParam reads it.
type template struct{ b []byte }

func (t *template) long(n uint32) { t.b = binary.LittleEndian.AppendUint32(t.b, n) }
func (t *template) short(all ...int) {
	for _, n := range all {
		t.b = binary.LittleEndian.AppendUint16(t.b, uint16(n))
	}
}
func (t *template) text(s string) {
	for _, u := range utf16.Encode([]rune(s)) {
		t.short(int(u))
	}
	t.short(0)
}
func (t *template) item(style uint32, x, y, w, h, id, class int, text string) {
	for len(t.b)%4 != 0 {
		t.b = append(t.b, 0)
	}
	t.long(style)
	t.long(0)
	t.short(x, y, w, h, id, 0xffff, class)
	t.text(text)
	t.short(0)
}

// ---------- choosing a file ----------

type openFile struct {
	Size              uint32
	Owner, Instance   uintptr
	Filter, Custom    *uint16
	MaxCustom, Index  uint32
	File              *uint16
	MaxFile           uint32
	Title             *uint16
	MaxTitle          uint32
	Start, Caption    *uint16
	Flags             uint32
	Offset, Extension uint16
	Default           *uint16
	Data, Hook        uintptr
	Template          *uint16
	Reserved          uintptr
	More, FlagsEx     uint32
}

func (a *app) Pick(head, kind string) string {
	var at [2048]uint16
	filter := utf16.Encode([]rune("*" + kind + "\x00*" + kind + "\x00\x00"))
	const exists, folder, stay, noReadOnly, newer = 0x1000, 0x800, 0x8, 0x4, 0x80000
	o := openFile{Owner: a.over(), Filter: &filter[0], File: &at[0], MaxFile: uint32(len(at)), Caption: utf(head), Flags: exists | folder | stay | noReadOnly | newer}
	o.Size = uint32(unsafe.Sizeof(o))
	ok, _, _ := getOpenFileName.Call(uintptr(unsafe.Pointer(&o)))
	a.calm()
	if file := syscall.UTF16ToString(at[:]); ok != 0 && strings.EqualFold(file[max(0, len(file)-len(kind)):], kind) {
		return file
	}
	return ""
}
