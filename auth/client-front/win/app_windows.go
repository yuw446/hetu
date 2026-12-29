// Package win is the Windows app around the service in ../../client-go: an icon by the clock, its menu, dialogs, and the Settings window. What they
// say and do is worked out in the package above, which every system shares.
package win

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"unsafe"

	"hetu-client-front"
)

const (
	title     = "Hetu Client"
	className = "HetuClient"

	wmDestroy    = 0x0002
	wmSize       = 0x0005
	wmClose      = 0x0010
	wmEndSession = 0x0016
	wmActivate   = 0x0006
	wmSetFocus   = 0x0007
	wmSetFont    = 0x0030
	wmCommand    = 0x0111
	wmInitDialog = 0x0110
	wmPower      = 0x0218
	wmDpiChanged = 0x02E0
	wmApp        = 0x8000
	wmWork       = wmApp + 1 // something waits in the queue
	wmIcon       = wmApp + 2 // the icon was pressed
	wmShow       = wmApp + 3 // another start of this app asks it to show itself
)

type app struct {
	front    *front.App
	hwnd     uintptr // never seen. It gets what Windows tells the app
	drawn    front.Drawn
	icons    [2]uintptr // grey, and connected
	large    uintptr    // for a notification
	added    bool
	dots     map[string]uintptr
	created  uintptr // the message that says the taskbar was started again
	window   window
	taken    bool // the question that is open was taken back
	folder   string
	newsLink string // where a press on the last notification goes
	newsAsks bool   // and whether it's a question's
	only     only
	swaps    only // held while a version goes in another's place
	version  string
	from     string // the version that a new one replaces

	mu    sync.Mutex
	queue []func()
}

var it app

// Run is the whole app. folder is where the settings are: one app runs for each.
func Run(version, folder string) error {
	me, err := os.Executable()
	if err != nil {
		return err
	}
	_, _, _ = coInitialize.Call(0, 2) // the kind that windows need
	if asAdministrator() {
		it.Tell("Start it without administrator rights", "What Hetu Client opens for you would have those rights too. Close this, and open it as usual.")
		return nil
	}
	sum := sha256.Sum256([]byte(strings.ToLower(folder)))
	name := className + " " + hex.EncodeToString(sum[:8])
	it.only.name = name
	if slices.Contains(os.Args[1:], "--app-remove") {
		return removeHere(me)
	}
	version = strings.TrimSpace(version)
	it.version, it.folder = version, folder
	if !it.only.hold() {
		if x, is := it.other(); os.Getenv("HETU_CLIENT_HOME") == "" && !samePlace(me, installed()) && !(is && samePlace(me, x.file)) {
			it.from = versionThere()
			return it.setUp(me, version, x, true)
		}
		if h, _, _ := findWindow.Call(uintptr(unsafe.Pointer(utf(className))), uintptr(unsafe.Pointer(utf(name)))); h != 0 {
			_, _, _ = allowForeground.Call(^uintptr(0))
			_, _, _ = postMessage.Call(h, wmShow, 0, 0)
		}
		return nil
	}
	loose := !samePlace(me, installed()) // not the installed one
	if os.Getenv("HETU_CLIENT_HOME") != "" {
		loose = true
		// With a folder of its own it's a try beside the installed one, and leaves that alone.
	} else if loose {
		if it.from = versionThere(); it.offers(version, false) {
			return it.setUp(me, version, other{}, false)
		}
	}

	it.front = &front.App{UI: &it, Own: it.own, System: front.System{Here: "this PC", Card: true, Scenes: true, Loose: loose}}
	it.front.Service = &front.Service{Path: me, Changed: func() { it.Main(it.front.Draw) }}
	it.created, _, _ = registerMessage.Call(uintptr(unsafe.Pointer(utf("TaskbarCreated"))))
	class := windowClass{Proc: syscall.NewCallback(heard), Instance: module(), Name: utf(className)}
	class.Size = uint32(unsafe.Sizeof(class))
	if ok, _, err := registerClass.Call(uintptr(unsafe.Pointer(&class))); ok == 0 {
		return err
	}
	it.hwnd, _, err = createWindow.Call(0, uintptr(unsafe.Pointer(utf(className))), uintptr(unsafe.Pointer(utf(name))), 0, 0, 0, 0, 0, 0, 0, module(), 0)
	if it.hwnd == 0 {
		return err
	}
	for i := range it.icons {
		it.icons[i] = icon(2-i, metric(49)) // SM_CXSMICON
	}
	fresh := slices.Contains(os.Args[1:], justNow) // it shows itself once it runs well: the one before it may come back
	if !fresh {
		it.front.Draw()
	}
	paused := slices.Contains(os.Args[1:], stayPaused) // it was before the update, and stays so until someone presses Resume
	if !paused && !fresh && anOlderOne(folder) {
		paused = !it.Sure("An older Hetu client is running", "It’s in a terminal window. Close that window first, or the two push each other out of Hetu. If it’s rendering, wait until it’s done.\n\nYour pairing stays, so there’s nothing to set up again.", "Stay Paused", "It’s Closed")
	}
	if loose {
		it.front.Begin(paused)
	} else {
		it.front.System.Failed, _ = readText(currentUser, appKey, triedKey)
		go it.begin(version, paused, fresh)
	}
	failed := loop()
	it.mark(2) // NIM_DELETE
	if failed {
		return errors.New("The Hetu client in it didn’t start.")
	}
	return nil
}

type windowClass struct {
	Size, Style                        uint32
	Proc                               uintptr
	ClsExtra, WndExtra                 int32
	Instance, Icon, Cursor, Background uintptr
	Menu, Name                         *uint16
	SmallIcon                          uintptr
}

type message struct {
	Hwnd    uintptr
	Message uint32
	W, L    uintptr
	Time    uint32
	At      point
	_       uint32
}

// loop goes on until the app quits, and says whether that is because it doesn't work.
func loop() (failed bool) {
	var m message
	for {
		if got, _, _ := getMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0); int32(got) <= 0 {
			return m.W != 0
		}
		_, _, _ = translateMessage.Call(uintptr(unsafe.Pointer(&m)))
		_, _, _ = dispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
}

func metric(n uintptr) uintptr { v, _, _ := getSystemMetrics.Call(n); return v }

// icon is one of the pictures in resources.json.
func icon(id int, size uintptr) uintptr {
	h, _, _ := loadImage.Call(module(), uintptr(id), 1, size, size, 0)
	return h
}

// Main puts work in the queue. A dialog that is open hands it on too, as it passes messages to every window.
func (a *app) Main(f func()) {
	a.mu.Lock()
	a.queue = append(a.queue, f)
	a.mu.Unlock()
	_, _, _ = postMessage.Call(a.hwnd, wmWork, 0, 0)
}

func (a *app) work() {
	a.mu.Lock()
	all := a.queue
	a.queue = nil
	a.mu.Unlock()
	for _, f := range all {
		f()
	}
}

// heard gets what Windows tells the app.
func heard(hwnd, msg, w, l uintptr) uintptr {
	switch msg {
	case wmWork:
		it.work()
		return 0
	case wmShow:
		it.Settings()
		return 0
	case wmIcon:
		switch l & 0xffff {
		case 0x007b, 0x0400, 0x0401: // the menu's button or key, a press, Enter
			it.showMenu()
		case 0x0405: // a press on a notification
			it.front.FromNews(it.newsLink)
		}
		return 0
	case wmPower:
		switch w {
		case 4: // it's about to sleep
			it.front.Asleep()
		case 7, 0x12:
			it.front.Service.Press("awake")
		}
		return 1
	case wmEndSession:
		if w != 0 { // Windows ends or someone signs out
			it.front.Service.Stop()
		}
		return 0
	}
	if msg == it.created && msg != 0 {
		it.added = false
		it.show()
		return 0
	}
	r, _, _ := defWindowProc.Call(hwnd, msg, w, l)
	return r
}

// ---------- the icon by the clock ----------

type notifyData struct {
	Size             uint32
	Hwnd             uintptr
	ID, Flags, Call  uint32
	Icon             uintptr
	Tip              [128]uint16
	State, StateMask uint32
	Info             [256]uint16
	Version          uint32
	InfoTitle        [64]uint16
	InfoFlags        uint32
	GUID             guid
	BalloonIcon      uintptr
}

func (a *app) mark(how uintptr) bool {
	d := notifyData{Hwnd: a.hwnd, ID: 1, Flags: 1 | 2 | 4 | 0x80, Call: wmIcon, Icon: a.icons[0]} // message, icon, tip, and show the tip
	d.Size = uint32(unsafe.Sizeof(d))
	if a.drawn.Lit {
		d.Icon = a.icons[1]
	}
	tip, _ := syscall.UTF16FromString(strings.ReplaceAll(title+"\n"+a.drawn.Tip, "\x00", ""))
	copy(d.Tip[:len(d.Tip)-1], tip)
	if how == 4 {
		d.Version = 4
	}
	ok, _, _ := notifyIcon.Call(how, uintptr(unsafe.Pointer(&d)))
	return ok != 0
}

func (a *app) show() {
	if a.added {
		a.mark(1)
		return
	}
	if a.added = a.mark(0); a.added {
		a.mark(4) // the newer kind of messages
	}
}

func (a *app) Draw(d front.Drawn) {
	changed := a.drawn.Lit != d.Lit || a.drawn.Tip != d.Tip || !a.added
	a.drawn = d
	if changed {
		a.show()
	}
	a.window.draw(d.Page)
}

func (a *app) showMenu() {
	a.front.Service.Press("awake") // whoever opens the menu isn't asleep, if Windows didn't say so
	go a.front.Service.Refresh()
	m := newMenu()
	m.grey = true
	for _, x := range a.drawn.Menu {
		if x.Line {
			m.line()
		} else {
			m.add(x.Title, x.Do, -1, x.Dot, false)
		}
	}
	if x, ok := m.track(a.hwnd); ok {
		a.front.Do(x.do)
	}
}

func (a *app) Said(do string) { a.window.said(do) }

func (a *app) Quit() {
	a.front.Service.Stop() // it gives lamps back by itself, after this has ended
	a.window.close()
	_, _, _ = postQuit.Call(0)
}

// Copy puts a line on the clipboard, for PowerShell.
func (a *app) Copy(line string) { copyText(line) }

// Open: a web page, a folder, or a text file, and nothing that could run.
func (a *app) Open(what string) error {
	if strings.HasPrefix(what, "https://") || strings.HasPrefix(what, "http://") {
		return execute(what, "")
	}
	info, err := os.Stat(what)
	if err != nil || !filepath.IsAbs(what) {
		return errors.New("There’s nothing there yet.")
	}
	if info.IsDir() {
		return execute(filepath.Join(windowsDir(), "explorer.exe"), `"`+what+`"`)
	}
	return execute(filepath.Join(windowsDir(), "System32", "notepad.exe"), `"`+what+`"`)
}

func execute(what, with string) error {
	const normally = 1
	if got, _, _ := shellExecute.Call(0, uintptr(unsafe.Pointer(utf("open"))), uintptr(unsafe.Pointer(utf(what))), uintptr(unsafe.Pointer(utf(with))), 0, normally); got <= 32 {
		return errors.New("Windows couldn’t open that.")
	}
	return nil
}

func windowsDir() string {
	var at [260]uint16
	_, _, _ = kernel32.NewProc("GetSystemWindowsDirectoryW").Call(uintptr(unsafe.Pointer(&at[0])), 260)
	return syscall.UTF16ToString(at[:])
}
