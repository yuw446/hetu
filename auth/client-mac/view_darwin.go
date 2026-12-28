package main

import (
	"time"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
)

// WKWebView, the part of macOS that shows a web page in an app. It shows the one page it's given: nothing here can take it to another, and it keeps
// nothing on the disk.

type view struct {
	web   objc.ID
	begun bool // its one page is on its way
	said  func(string)
	broke func()
}

var views []*view

func viewOf(web objc.ID) *view {
	for _, v := range views {
		if v.web == web {
			return v
		}
	}
	return nil
}

// newView fills the window with the page. It's empty until the page says so itself through said. broke: it can't be shown any more.
func newView(window objc.ID, html string, said func(string), broke func()) *view {
	how := class("WKWebViewConfiguration").Send(sel("new"))
	how.Send(sel("setWebsiteDataStore:"), class("WKWebsiteDataStore").Send(sel("nonPersistentDataStore")))
	how.Send(sel("userContentController")).Send(sel("addScriptMessageHandler:name:"), it.handler, str("hetu"))
	inside := objc.Send[rect](window.Send(sel("contentView")), sel("bounds"))
	v := &view{said: said, broke: broke}
	v.web = class("WKWebView").Send(sel("alloc")).Send(sel("initWithFrame:configuration:"), inside, how)
	how.Send(sel("release"))
	views = append(views, v)
	v.web.Send(sel("setNavigationDelegate:"), it.handler)
	v.web.Send(sel("setAllowsLinkPreview:"), false)
	v.web.Send(sel("setUnderPageBackgroundColor:"), window.Send(sel("backgroundColor")))
	window.Send(sel("setContentView:"), v.web)
	v.web.Send(sel("loadHTMLString:baseURL:"), str(html), objc.ID(0))
	return v
}

func (v *view) run(script string) {
	v.web.Send(sel("evaluateJavaScript:completionHandler:"), str(script), objc.ID(0))
}

func (v *view) close() {
	for i, x := range views {
		if x == v {
			views = append(views[:i:i], views[i+1:]...)
			break
		}
	}
	v.web.Send(sel("stopLoading:"), objc.ID(0))
	v.web.Send(sel("setNavigationDelegate:"), objc.ID(0))
	v.web.Send(sel("configuration")).Send(sel("userContentController")).Send(sel("removeScriptMessageHandlerForName:"), str("hetu")) // or it's kept for good
	v.web.Send(sel("release"))
}

// pageSaid gets what a page sends: text, and only from the page itself, never from a frame in it.
func pageSaid(_ objc.ID, _ objc.SEL, _, message objc.ID) {
	v, body := viewOf(message.Send(sel("webView"))), message.Send(sel("body"))
	if v == nil || !objc.Send[bool](message.Send(sel("frameInfo")), sel("isMainFrame")) || !objc.Send[bool](body, sel("isKindOfClass:"), class("NSString")) {
		return
	}
	v.said(text(body))
}

// mayGo lets a view load its one page, and nothing after it.
func mayGo(_ objc.ID, _ objc.SEL, web, _ objc.ID, answer objc.Block) {
	allow := 0
	if v := viewOf(web); v != nil && !v.begun {
		v.begun, allow = true, 1
	}
	call(answer, uintptr(allow))
}

// call runs a block that macOS made. purego's own Invoke only knows the blocks made in Go, and ends the app on any other. What a block runs is kept
// after its class, 8 bytes, and two numbers of 4 (Apple's block ABI); it gets the block itself first.
func call(b objc.Block, with ...uintptr) {
	inside := *(*unsafe.Pointer)(unsafe.Pointer(&b))
	runs := *(*uintptr)(unsafe.Add(inside, 16))
	purego.SyscallN(runs, append([]uintptr{uintptr(b)}, with...)...)
}

func pageBroke(_ objc.ID, _ objc.SEL, web objc.ID) {
	if v := viewOf(web); v != nil {
		it.Main(v.broke)
	}
}

// newWindow is one with a caption that has the page's colour (../client-front/page/base.css). It isn't on the screen yet. Its title is there for
// whoever has the screen read out.
func newWindow(title string, style uint, w, h float64) objc.ID {
	const buffered = uint(2)
	n := class("NSWindow").Send(sel("alloc")).Send(sel("initWithContentRect:styleMask:backing:defer:"), rect{Size: size{W: w, H: h}}, style, buffered, false)
	n.Send(sel("setReleasedWhenClosed:"), false)
	n.Send(sel("setTitle:"), str(title))
	n.Send(sel("setTitleVisibility:"), 1) // hidden
	n.Send(sel("setTitlebarAppearsTransparent:"), true)
	n.Send(sel("setDelegate:"), it.handler)
	n.Send(sel("setBackgroundColor:"), paper())
	return n
}

// paper is the page's own colour.
func paper() objc.ID {
	if dark() {
		return colour(0x12, 0x11, 0x0e)
	}
	return colour(0xfb, 0xfa, 0xf8)
}

func colour(red, green, blue float64) objc.ID {
	return class("NSColor").Send(sel("colorWithSRGBRed:green:blue:alpha:"), red/255, green/255, blue/255, float64(1))
}

// dark: whether apps are to be dark now.
func dark() bool {
	names := class("NSArray").Send(sel("arrayWithObjects:count:"), &[]objc.ID{str("NSAppearanceNameAqua"), str("NSAppearanceNameDarkAqua")}[0], uint(2))
	best := it.ns.Send(sel("effectiveAppearance")).Send(sel("bestMatchFromAppearancesWithNames:"), names)
	return best != 0 && text(best) == "NSAppearanceNameDarkAqua"
}

// until lets macOS go on, pages included, until something is so or the time is over. What is pressed meanwhile waits.
func until(is func() bool, most time.Duration) bool {
	loop, mode := class("NSRunLoop").Send(sel("currentRunLoop")), str("kCFRunLoopDefaultMode")
	for end := time.Now().Add(most); !is(); {
		if time.Now().After(end) {
			return false
		}
		loop.Send(sel("runMode:beforeDate:"), mode, class("NSDate").Send(sel("dateWithTimeIntervalSinceNow:"), 0.05))
	}
	return true
}
