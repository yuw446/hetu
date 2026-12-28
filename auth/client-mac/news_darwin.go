package main

import (
	"crypto/rand"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
)

// Notifications, through macOS's own centre for them. It asks once whether this app may show any, when the first kind is switched on, and
// answers on a thread of its own, so everything it says goes through Main.

const (
	banner       = 2 | 8 | 16 // a sound, the list, and on the screen, also while the Settings window is in front
	mayNews      = 1<<1 | 1<<2
	deniedStatus = 1
)

// centre is macOS's, or nothing where there's none: asking for it outside an app ends the program.
func (a *app) centre() objc.ID {
	if a.noCentre || class("NSBundle").Send(sel("mainBundle")).Send(sel("bundleIdentifier")) == 0 {
		return 0
	}
	return class("UNUserNotificationCenter").Send(sel("currentNotificationCenter"))
}

// listens has to come before the app runs, so that a press on an older notification, which can start the app, arrives.
func (a *app) listens() {
	if _, err := purego.Dlopen("/System/Library/Frameworks/UserNotifications.framework/UserNotifications", purego.RTLD_GLOBAL|purego.RTLD_LAZY); err != nil {
		a.noCentre = true
		return
	}
	a.centre().Send(sel("setDelegate:"), a.handler)
	a.lookMuted()
}

// lookMuted finds out whether someone said no to them, for the Settings window to say so. While macOS still asks, its status can already read as a no.
func (a *app) lookMuted() {
	c := a.centre()
	if c == 0 || a.mayAsks {
		return
	}
	heard := objc.NewBlock(func(_ objc.Block, settings objc.ID) {
		no := objc.Send[int](settings, sel("authorizationStatus")) == deniedStatus
		a.Main(func() {
			if a.front.System.Muted = ""; no {
				a.front.System.Muted = "Allow them in System Settings, under Notifications, Hetu Client"
			}
			a.front.Draw()
		})
	})
	c.Send(sel("getNotificationSettingsWithCompletionHandler:"), heard) // macOS keeps its own copy of it
	heard.Release()
}

// MayNotify has macOS ask, if it hasn't yet.
func (a *app) MayNotify() {
	c := a.centre()
	if c == 0 {
		return
	}
	a.mayAsks = true
	heard := objc.NewBlock(func(_ objc.Block, _ bool, _ objc.ID) {
		a.Main(func() {
			a.mayAsks = false
			a.lookMuted()
		})
	})
	c.Send(sel("requestAuthorizationWithOptions:completionHandler:"), uint(mayNews), heard)
	heard.Release()
}

func (a *app) Notify(asks bool, title, words, link string) {
	c := a.centre()
	if c == 0 {
		return
	}
	n := class("UNMutableNotificationContent").Send(sel("new"))
	n.Send(sel("setTitle:"), str(title))
	n.Send(sel("setBody:"), str(words))
	n.Send(sel("setSound:"), class("UNNotificationSound").Send(sel("defaultSound")))
	if asks {
		a.Unnotify()
	}
	id := rand.Text() + " " + link // the link goes along, so that a press still opens it after the app was started again
	c.Send(sel("addNotificationRequest:withCompletionHandler:"), class("UNNotificationRequest").Send(sel("requestWithIdentifier:content:trigger:"), str(id), n, objc.ID(0)), objc.ID(0))
	n.Send(sel("release"))
	if asks {
		a.newsAsks = id
	}
	a.lookMuted()
}

// Unnotify takes the last question's away.
func (a *app) Unnotify() {
	if c := a.centre(); c != 0 && a.newsAsks != "" {
		c.Send(sel("removeDeliveredNotificationsWithIdentifiers:"), class("NSArray").Send(sel("arrayWithObject:"), str(a.newsAsks)))
		a.newsAsks = ""
	}
}

// newsShows: macOS asks how to show one while this app is in front.
func newsShows(_ objc.ID, _ objc.SEL, _, _ objc.ID, answer objc.Block) { call(answer, banner) }

// newsPressed: someone pressed one. FromNews opens only a page of the paired Hetu, whatever the text says.
func newsPressed(_ objc.ID, _ objc.SEL, _, response objc.ID, answer objc.Block) {
	id := text(response.Send(sel("notification")).Send(sel("request")).Send(sel("identifier")))
	it.Main(func() { it.front.FromNews(linkIn(id)) })
	call(answer)
}
