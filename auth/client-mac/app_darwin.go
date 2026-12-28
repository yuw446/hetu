package main

import (
	_ "embed"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"structs"
	"sync"
	"time"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"

	"hetu-client-front"
)

// The Mac's own menu, windows and icon, called through the Objective-C runtime, so it's built without a Mac. What they say and do is worked out in
// ../client-front, which every system shares. Everything here runs on the main thread; other goroutines hand their work over with Main.

//go:embed menubar.png
var menubar []byte

type size struct {
	_    structs.HostLayout
	W, H float64
}
type point struct {
	_    structs.HostLayout
	X, Y float64
}
type rect struct {
	_      structs.HostLayout
	Origin point
	Size   size
}

func init() { runtime.LockOSThread() }

func class(name string) objc.ID { return objc.ID(objc.GetClass(name)) }
func sel(name string) objc.SEL  { return objc.RegisterName(name) }
func str(text string) objc.ID   { return class("NSString").Send(sel("stringWithUTF8String:"), text) }
func text(id objc.ID) string    { return objc.Send[string](id, sel("UTF8String")) }
func has(id objc.ID, name string) bool {
	return objc.Send[bool](id, sel("respondsToSelector:"), sel(name))
}

type app struct {
	front   *front.App
	offline *Offline
	mine    *Offline // the same for the boards without an account
	updater *Updater

	ns      objc.ID // NSApplication
	handler objc.ID // gets the menu's presses, and what windows and pages tell the app
	item    objc.ID // what is in the menu bar
	menu    objc.ID
	pressed []string // by an item's tag
	shown   []front.Item

	window   window
	noCentre bool   // this macOS has no notifications
	mayAsks  bool   // macOS is asking whether they may show
	newsAsks string // the last question's notification

	modals []*modal // the windows that wait for an answer. The last one is in front

	mu    sync.Mutex
	queue []func()
}

var it app

// Main puts work in the queue. A window that waits for an answer lets it go on.
func (a *app) Main(f func()) {
	a.mu.Lock()
	a.queue = append(a.queue, f)
	a.mu.Unlock()
	a.handler.Send(sel("performSelectorOnMainThread:withObject:waitUntilDone:"), sel("drain:"), objc.ID(0), false)
}

func drain(objc.ID, objc.SEL, objc.ID) {
	it.mu.Lock()
	work := it.queue
	it.queue = nil
	it.mu.Unlock()
	for _, f := range work {
		f()
	}
}

// sleeping: with the Mac asleep nobody could put the lamps back.
func sleeping(objc.ID, objc.SEL, objc.ID) { it.front.Service.Dark(5 * time.Second) }

func woke(objc.ID, objc.SEL, objc.ID) { it.front.Service.Press("awake") }

func quitting(objc.ID, objc.SEL, objc.ID) { it.front.Service.Stop() } // the programs with the boards end with the app, as their input closes

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	for _, f := range []string{"Cocoa", "ServiceManagement", "WebKit"} {
		if _, err := purego.Dlopen("/System/Library/Frameworks/"+f+".framework/"+f, purego.RTLD_GLOBAL|purego.RTLD_LAZY); err != nil {
			return err
		}
	}
	made, err := objc.RegisterClass("HetuHandler", objc.GetClass("NSObject"), nil, nil, []objc.MethodDef{
		{Cmd: sel("press:"), Fn: press}, {Cmd: sel("drain:"), Fn: drain}, {Cmd: sel("menuWillOpen:"), Fn: willOpen},
		{Cmd: sel("applicationWillTerminate:"), Fn: quitting}, {Cmd: sel("willSleep:"), Fn: sleeping}, {Cmd: sel("didWake:"), Fn: woke},
		{Cmd: sel("windowShouldClose:"), Fn: closing}, {Cmd: sel("windowDidBecomeKey:"), Fn: cameUp},
		{Cmd: sel("userContentController:didReceiveScriptMessage:"), Fn: pageSaid},
		{Cmd: sel("webView:decidePolicyForNavigationAction:decisionHandler:"), Fn: mayGo},
		{Cmd: sel("webViewWebContentProcessDidTerminate:"), Fn: pageBroke},
		{Cmd: sel("userNotificationCenter:willPresentNotification:withCompletionHandler:"), Fn: newsShows},
		{Cmd: sel("userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:"), Fn: newsPressed},
		{Cmd: sel("tryAgain:"), Fn: tryAgain}, {Cmd: sel("asAMenu:"), Fn: asAMenu}, {Cmd: sel("option:"), Fn: option},
	})
	if err != nil {
		return err
	}
	me, err := os.Executable()
	if err != nil {
		return err
	}
	beside := filepath.Dir(me)
	it.handler = objc.ID(made).Send(sel("new"))
	it.offline = &Offline{node: filepath.Join(beside, "node"), program: filepath.Join(beside, "..", "Resources", "hetu", "home", "index.js")}
	it.mine = &Offline{node: it.offline.node, program: it.offline.program, args: []string{"--mine"}}
	it.updater = newUpdater(me)
	it.front = &front.App{UI: &it, Own: it.own, System: front.System{Here: "this Mac", Offline: it.offline.Here(), Browser: true,
		Nearby: "\n\nmacOS may ask whether this app may find devices on your network. If it does, allow it and connect again."}}
	if it.mine.Here() {
		it.front.Boards = it.mine
	}
	it.front.Service = &front.Service{Path: filepath.Join(beside, "hetu-client"), Changed: func() { it.Main(it.front.Draw) }, Shows: true}

	it.ns = class("NSApplication").Send(sel("sharedApplication"))
	it.ns.Send(sel("setActivationPolicy:"), 1) // no icon in the Dock
	it.ns.Send(sel("setDelegate:"), it.handler)
	it.editKeys()
	it.listens()
	power := class("NSWorkspace").Send(sel("sharedWorkspace")).Send(sel("notificationCenter"))
	power.Send(sel("addObserver:selector:name:object:"), it.handler, sel("willSleep:"), str("NSWorkspaceWillSleepNotification"), objc.ID(0))
	power.Send(sel("addObserver:selector:name:object:"), it.handler, sel("didWake:"), str("NSWorkspaceDidWakeNotification"), objc.ID(0))
	it.icon()
	it.front.Draw()

	paused := slices.Contains(os.Args[1:], stayPaused) // it was before the update, and stays so until someone presses Resume
	go func() {
		list := it.front.Service.Refresh()
		noLine(list.Mine.Home)
		noLine(list.Home)                       // from before this Mac lost power, say
		if it.front.Service.Do("help") == nil { // both halves run, so what an update replaced can go
			if was, fresh := it.updater.Settled(); fresh {
				defer it.front.Updated(was, it.updater.version(it.updater.app), paused, func(q front.Ask) { it.put(q, false) })
			}
		}
		it.front.Begin(paused)
	}()
	it.ns.Send(sel("run"))
	return nil
}

// editKeys makes ⌘V work in the boxes that ask for something. A Mac app gets those keys from its Edit menu, even one nobody sees.
func (a *app) editKeys() {
	bar := class("NSMenu").Send(sel("new"))
	for _, m := range [][][3]string{
		{{"Close Window", "performClose:", "w"}},
		{{"Cut", "cut:", "x"}, {"Copy", "copy:", "c"}, {"Paste", "paste:", "v"}, {"Select All", "selectAll:", "a"}},
	} {
		holder, inside := class("NSMenuItem").Send(sel("new")), class("NSMenu").Send(sel("new"))
		for _, k := range m {
			inside.Send(sel("addItemWithTitle:action:keyEquivalent:"), str(k[0]), sel(k[1]), str(k[2]))
		}
		holder.Send(sel("setSubmenu:"), inside)
		bar.Send(sel("addItem:"), holder)
	}
	a.ns.Send(sel("setMainMenu:"), bar)
}

// Open opens a web page, a folder or a text file. A text file goes to the text editor, whatever its name ends with.
func (a *app) Open(what string) error {
	args := []string{what}
	if !strings.HasPrefix(what, "https://") && !strings.HasPrefix(what, "http://") {
		is, err := os.Stat(what)
		if !filepath.IsAbs(what) || err != nil {
			return errors.New("It isn’t there any more.")
		}
		if is.Mode()&fs.ModeType == 0 {
			args = []string{"-e", what}
		}
	}
	go func() { _ = exec.Command("/usr/bin/open", args...).Run() }()
	return nil
}

func (a *app) Copy(line string) {
	board := class("NSPasteboard").Send(sel("generalPasteboard"))
	board.Send(sel("clearContents"))
	board.Send(sel("setString:forType:"), str(line), str("public.utf8-plain-text"))
}

func (a *app) Quit() { a.ns.Send(sel("terminate:"), objc.ID(0)) }

// ---------- opening at login: macOS's own list, which System Settings shows too ----------

func (a *app) AtLogin() bool {
	return objc.Send[int](class("SMAppService").Send(sel("mainAppService")), sel("status")) == 1
}

func (a *app) SetAtLogin(on bool) error {
	how := "unregisterAndReturnError:"
	if on {
		how = "registerAndReturnError:"
	}
	var why objc.ID
	if !objc.Send[bool](class("SMAppService").Send(sel("mainAppService")), sel(how), &why) {
		if why == 0 {
			return errors.New("macOS didn’t say why. Move the app to Applications and try again.")
		}
		return errors.New(text(why.Send(sel("localizedDescription"))))
	}
	return nil
}
