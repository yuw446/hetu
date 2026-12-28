package win

import (
	"errors"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

// WebView2, the part of Windows that shows a web page in an app, called directly: its own loader would be one more library to bring along.
// It's found where Microsoft's loader looks. The numbers are places in each object's table of functions, in the order of WebView2.h.

type object struct{ table *[128]uintptr }

// call uses the object's nth function. What the arguments point to stays where it is meanwhile.
//
//go:uintptrescapes
func (o *object) call(n int, args ...uintptr) error {
	all := append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)
	if got, _, _ := syscall.SyscallN(o.table[n], all...); int32(got) < 0 {
		return syscall.Errno(uint32(got))
	}
	return nil
}

const (
	addRef, release = 1, 2

	envMakeController = 3

	ctlPutVisible = 4
	ctlPutBounds  = 6
	ctlMoveFocus  = 12
	ctlClose      = 24
	ctlGetView    = 25

	viewGetSettings  = 3
	viewShowText     = 6
	viewOnNavigation = 7
	viewOnFailed     = 25
	viewRun          = 29
	viewOnMessage    = 34
	viewOnNewWindow  = 44

	eventGetAddress = 3 // of a navigation
	eventPutCancel  = 8
	eventGetSource  = 3 // of a message: the page's address
	eventGetText    = 5
	eventPutHandled = 6 // of a new window
)

// answerer is an object of ours that WebView2 calls. All of them are kept for good: they are small, and a window needs seven.
type answerer struct {
	table *[4]uintptr
	then  func(a, b uintptr) uintptr
}

var (
	answerers []*answerer
	answers   = [4]uintptr{
		syscall.NewCallback(func(me, _ uintptr, out *uintptr) uintptr { // whatever it's asked to be, it is
			if out == nil {
				return 0x80004003
			}
			*out = me
			return 0
		}),
		syscall.NewCallback(func(uintptr) uintptr { return 1 }),
		syscall.NewCallback(func(uintptr) uintptr { return 1 }),
		syscall.NewCallback(func(me *answerer, a, b uintptr) uintptr { return me.then(a, b) }),
	}
)

func answer(then func(a, b uintptr) uintptr) uintptr {
	x := &answerer{&answers, then}
	answerers = append(answerers, x)
	return uintptr(unsafe.Pointer(x))
}

func objectAt(p uintptr) *object { return *(**object)(unsafe.Pointer(&p)) }

type view struct {
	control, page *object
	hwnd          uintptr
	begun, over   bool
	broke         func()
}

var errNoView = errors.New("WebView2 isn’t on this PC.")

// library is where WebView2 is, as its installer wrote down: for everyone on this PC, or for this person.
func library() (string, error) {
	const key = `\Microsoft\EdgeUpdate\ClientState\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`
	for _, at := range []struct {
		root uintptr
		key  string
	}{{localMachine, `SOFTWARE\WOW6432Node` + key}, {localMachine, `SOFTWARE` + key}, {currentUser, `Software` + key}} {
		if folder, ok := readText(at.root, at.key, "EBWebView"); ok && filepath.IsAbs(folder) {
			return filepath.Join(folder, "EBWebView", "x64", "EmbeddedBrowserWebView.dll"), nil
		}
	}
	return "", errNoView
}

// newView puts the page in the window. It's empty until the page says so itself through said. broke: it can't be shown.
func newView(hwnd uintptr, folder, html string, said func(string), broke func()) (*view, error) {
	hush()
	at, err := library()
	if err != nil {
		return nil, err
	}
	const itsFolder, windowsOwn = 0x100, 0x800
	lib, _, err := loadLibraryEx.Call(uintptr(unsafe.Pointer(utf(at))), 0, itsFolder|windowsOwn)
	if lib == 0 {
		return nil, err
	}
	begin, err := syscall.GetProcAddress(syscall.Handle(lib), "CreateWebViewEnvironmentWithOptionsInternal")
	if err != nil {
		return nil, err
	}
	v := &view{hwnd: hwnd, broke: broke}
	fail := func() uintptr {
		if !v.over {
			v.over = true
			v.broke()
		}
		return 0
	}
	controlled := answer(func(failed, control uintptr) uintptr {
		if v.over {
			if int32(failed) >= 0 && control != 0 {
				_ = objectAt(control).call(ctlClose)
			}
			return 0
		}
		if int32(failed) < 0 || control == 0 {
			return fail()
		}
		v.control = objectAt(control)
		_ = v.control.call(addRef)
		if v.fill(html, said, fail) != nil {
			return fail()
		}
		return 0
	})
	made := answer(func(failed, env uintptr) uintptr {
		if v.over {
			return 0
		}
		if int32(failed) < 0 || env == 0 {
			return fail()
		}
		_ = objectAt(env).call(addRef)
		if objectAt(env).call(envMakeController, hwnd, controlled) != nil {
			return fail()
		}
		return 0
	})
	if failed, _, _ := syscall.SyscallN(begin, 1, 0, uintptr(unsafe.Pointer(utf(folder))), 0, made); int32(failed) < 0 {
		return nil, syscall.Errno(uint32(failed))
	}
	return v, nil
}

func (v *view) fill(html string, said func(string), fail func() uintptr) error {
	if err := v.control.call(ctlGetView, uintptr(unsafe.Pointer(&v.page))); err != nil || v.page == nil {
		return errNoView
	}
	var set *object
	if err := v.page.call(viewGetSettings, uintptr(unsafe.Pointer(&set))); err != nil || set == nil {
		return errNoView
	}
	for _, off := range []int{8, 10, 12, 14, 16, 18} { // its own dialogs, the status bar, tools for developers, its menus, objects of ours, zooming
		if err := set.call(off, 0); err != nil {
			return err
		}
	}
	// Newer versions can switch off more: the browser's own keys, and files dropped on the page.
	off(set, guid{Data1: 0xfdb5ab74, Data2: 0xaf33, Data3: 0x4854, Data4: [8]byte{0x84, 0xf0, 0x0a, 0x63, 0x1d, 0xeb, 0x5e, 0xba}}, 24)
	off(v.control, guid{Data1: 0x97d418d5, Data2: 0xa426, Data3: 0x4e49, Data4: [8]byte{0xa1, 0x51, 0xe1, 0xa1, 0x0f, 0x32, 0x7d, 0x9e}}, 37)
	_ = set.call(release)
	var token int64
	// The one page is the text it's given. Whatever would lead away from it, such as a file dropped on the window, is refused.
	for _, x := range []struct {
		on   int
		then func(a, b uintptr) uintptr
	}{
		{viewOnNavigation, func(_, event uintptr) uintptr {
			var text *uint16
			_ = objectAt(event).call(eventGetAddress, uintptr(unsafe.Pointer(&text)))
			to := textAt(text)
			_, _, _ = coFree.Call(uintptr(unsafe.Pointer(text)))
			if ours := strings.HasPrefix(to, "data:text/html"); ours && !v.begun {
				v.begun = true
			} else if to != "about:blank" {
				_ = objectAt(event).call(eventPutCancel, 1)
			}
			return 0
		}},
		{viewOnNewWindow, func(_, event uintptr) uintptr {
			_ = objectAt(event).call(eventPutHandled, 1)
			return 0
		}},
		{viewOnFailed, func(uintptr, uintptr) uintptr { return fail() }},
		{viewOnMessage, func(_, event uintptr) uintptr {
			var from, text *uint16
			_ = objectAt(event).call(eventGetSource, uintptr(unsafe.Pointer(&from)))
			page := textAt(from)
			_, _, _ = coFree.Call(uintptr(unsafe.Pointer(from)))
			if page != "about:blank" && !strings.HasPrefix(page, "data:text/html") { // where a page is that was given as text
				return 0
			}
			if objectAt(event).call(eventGetText, uintptr(unsafe.Pointer(&text))) == nil && text != nil {
				words := textAt(text)
				_, _, _ = coFree.Call(uintptr(unsafe.Pointer(text)))
				if !v.over {
					said(words)
				}
			}
			return 0
		}},
	} {
		if err := v.page.call(x.on, answer(x.then), uintptr(unsafe.Pointer(&token))); err != nil {
			return err
		}
	}
	v.fit(v.hwnd)
	return v.page.call(viewShowText, uintptr(unsafe.Pointer(utf(html))))
}

// off switches something off that an object has only as the newer kind called id.
func off(o *object, id guid, n int) {
	var newer *object
	if o.call(0, uintptr(unsafe.Pointer(&id)), uintptr(unsafe.Pointer(&newer))) == nil && newer != nil {
		_ = newer.call(n, 0)
		_ = newer.call(release)
	}
}

func (v *view) fit(hwnd uintptr) {
	if v.control != nil {
		var r rect
		_, _, _ = getClientRect.Call(hwnd, uintptr(unsafe.Pointer(&r)))
		_ = v.control.call(ctlPutBounds, uintptr(unsafe.Pointer(&r)))
	}
}

// visible has to be called once its window is shown, if the page was made while that was hidden. It stays white otherwise: WebView2 doesn't notice.
func (v *view) visible() {
	if v.control != nil {
		_ = v.control.call(ctlPutVisible, 0)
		_ = v.control.call(ctlPutVisible, 1)
	}
}

func (v *view) focus() {
	if v.control != nil {
		_ = v.control.call(ctlMoveFocus, 0)
	}
}

func (v *view) run(script string) {
	if v.page != nil {
		_ = v.page.call(viewRun, uintptr(unsafe.Pointer(utf(script))), 0)
	}
}

func (v *view) close() {
	v.over = true
	if v.control != nil {
		_ = v.control.call(ctlClose)
		if v.page != nil {
			_ = v.page.call(release)
		}
		_ = v.control.call(release)
	}
	v.control, v.page = nil, nil
}
