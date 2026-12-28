package win

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"hetu-client-front"
)

// The Settings window: a frame of Windows' own with the page in it. Without WebView2 the same rows come as a menu.

type window struct {
	hwnd  uintptr
	view  *view
	page  front.Page
	shown int  // the drawing the page has
	ready bool // the page can take one
	never bool // WebView2 isn't there
}

const windowClassName = "HetuClientSettings"

func (a *app) Settings() {
	w := &a.window
	if w.never {
		a.options()
		return
	}
	if w.hwnd != 0 {
		const restore = 9
		_, _, _ = showWindow.Call(w.hwnd, restore)
		_, _, _ = setForeground.Call(w.hwnd)
		return
	}
	if err := w.open(); err != nil {
		w.without()
	}
}

// options shows the rows as a menu.
func (a *app) options() {
	m := newMenu()
	m.options(a.window.page)
	x, ok := m.track(a.hwnd)
	if !ok {
		return
	}
	if x.counted != "" {
		typed := a.Ask(x.counted, "Now "+itoa(x.value)+". Type a whole number.", itoa(x.value), "Set")
		n, ok := whole(typed)
		if !ok {
			return
		}
		x.value = n
	}
	a.front.FromPage(x.n, x.do, x.value)
}

func whole(s string) (n int, ok bool) {
	for _, r := range s {
		if r < '0' || r > '9' || n > 1_000_000 {
			return 0, false
		}
		n = n*10 + int(r-'0')
	}
	return n, s != ""
}

// without: the window can't be shown, so the options come as a menu from now on.
func (w *window) without() {
	w.close()
	w.never = true
	it.Tell("The Settings window needs WebView2", "Windows 11 has it, and so do most PCs with Windows 10. It’s a part of Windows by Microsoft, and it isn’t on this PC or didn’t start.\n\nUntil it’s there, Settings opens as a menu with the same options.")
	it.options()
}

func (w *window) open() error {
	class := windowClass{Proc: syscall.NewCallback(settingsHeard), Instance: module(), Name: utf(windowClassName), Icon: icon(1, metric(11)), SmallIcon: icon(1, metric(49))}
	class.Cursor, _, _ = loadCursor.Call(0, 32512)
	class.Size = uint32(unsafe.Sizeof(class))
	if !registered {
		if ok, _, err := registerClass.Call(uintptr(unsafe.Pointer(&class))); ok == 0 {
			return err
		}
		registered = true
	}
	dpi, _, _ := getDpiForSystem.Call()
	if dpi == 0 {
		dpi = 96
	}
	const overlapped, anywhere = 0x00CF0000, 0x80000000
	h, _, err := createWindow.Call(0, uintptr(unsafe.Pointer(utf(windowClassName))), uintptr(unsafe.Pointer(utf(title+" Settings"))), overlapped, anywhere, anywhere, 820*dpi/96, 640*dpi/96, 0, 0, module(), 0)
	if h == 0 {
		return err
	}
	w.hwnd = h
	if dark() {
		on := uint32(1)
		_, _, _ = dwmSetAttribute.Call(h, 20, uintptr(unsafe.Pointer(&on)), 4)
	}
	_, _, _ = showWindow.Call(h, 1)
	_, _, _ = setForeground.Call(h)
	cache, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	return w.look(filepath.Join(cache, "Hetu Client", "window"))
}

var registered bool

// look starts WebView2 in it.
func (w *window) look(folder string) error {
	v, err := newView(w.hwnd, folder, front.HTML(), func(text string) {
		var said struct {
			Do       string
			Value, N int
		}
		if json.Unmarshal([]byte(text), &said) != nil {
			return
		}
		if said.Do == "ready" {
			w.ready, w.shown = true, 0
			w.draw(w.page)
			return
		}
		if said.Do == "drawn" { // the Mac's window waits for it
			return
		}
		it.Main(func() { it.front.FromPage(said.N, said.Do, said.Value) }) // not from in here: WebView2 waits until this is over
	}, func() { it.Main(w.without) })
	w.view = v
	return err
}

func (w *window) draw(p front.Page) {
	w.page = p
	if !w.ready || w.view == nil || w.shown == p.N {
		return
	}
	b, err := json.Marshal(p) // with every < and > written out
	if err == nil {
		w.shown = p.N
		w.view.run("hetu.show(" + string(b) + ")")
	}
}

func (w *window) said(do string) {
	if w.ready && w.view != nil {
		b, _ := json.Marshal(do)
		w.view.run("hetu.done(" + string(b) + ")")
	}
}

// owner is the window a dialog belongs to, which can't be used while it's open.
func (w *window) owner() uintptr { return w.hwnd }

func (w *window) close() {
	v, h := w.view, w.hwnd
	w.view, w.hwnd, w.ready, w.shown = nil, 0, false, 0
	if v != nil {
		v.close()
	}
	if h != 0 {
		_, _, _ = destroyWindow.Call(h)
	}
}

func settingsHeard(hwnd, msg, wp, lp uintptr) uintptr {
	w := &it.window
	if hwnd == w.hwnd && hwnd != 0 {
		switch msg {
		case wmClose:
			w.close()
			return 0
		case wmSize:
			if w.view != nil {
				w.view.fit(hwnd)
			}
		case wmActivate:
			if wp&0xffff != 0 {
				it.calm()
			}
		case wmSetFocus:
			if w.view != nil {
				w.view.focus()
			}
		case wmDpiChanged:
			r := *(*rect)(unsafe.Add(unsafe.Pointer(nil), lp))
			_, _, _ = setWindowPos.Call(hwnd, 0, uintptr(r.Left), uintptr(r.Top), uintptr(r.Right-r.Left), uintptr(r.Bottom-r.Top), 0x14)
			return 0
		}
	}
	r, _, _ := defWindowProc.Call(hwnd, msg, wp, lp)
	return r
}

// dark: whether apps are to be dark, as chosen in Windows.
func dark() bool {
	n, ok := readNumber(`Software\Microsoft\Windows\CurrentVersion\Themes\Personalize`, "AppsUseLightTheme")
	return ok && n == 0
}

// hush takes away what would change how WebView2 runs: one of these can open a door for debugging it. Set to nothing, they also
// keep what the registry says from counting.
func hush() {
	for _, e := range os.Environ() {
		if name, _, _ := strings.Cut(e, "="); strings.HasPrefix(strings.ToUpper(name), "WEBVIEW2_") {
			_ = os.Unsetenv(name)
		}
	}
	for _, name := range []string{"PIPE_FOR_SCRIPT_DEBUGGER", "ADDITIONAL_BROWSER_ARGUMENTS", "BROWSER_EXECUTABLE_FOLDER", "USER_DATA_FOLDER"} {
		_ = os.Setenv("WEBVIEW2_"+name, "")
	}
	_ = os.Setenv("WEBVIEW2_RELEASE_CHANNEL_PREFERENCE", "0")
}
