package main

import (
	"slices"

	"github.com/ebitengine/purego/objc"

	"hetu-client-front"
)

// The icon in the menu bar and its menu.

func (a *app) icon() {
	a.menu = class("NSMenu").Send(sel("new"))
	a.menu.Send(sel("setAutoenablesItems:"), false)
	a.menu.Send(sel("setDelegate:"), a.handler)
	a.item = class("NSStatusBar").Send(sel("systemStatusBar")).Send(sel("statusItemWithLength:"), float64(-1)).Send(sel("retain"))
	data := class("NSData").Send(sel("dataWithBytes:length:"), &menubar[0], len(menubar))
	image := class("NSImage").Send(sel("alloc")).Send(sel("initWithData:"), data)
	image.Send(sel("setSize:"), size{W: 18, H: 18})
	image.Send(sel("setTemplate:"), true) // black or white, as the menu bar needs
	image.Send(sel("setAccessibilityDescription:"), str("Hetu"))
	a.item.Send(sel("button")).Send(sel("setImage:"), image)
	a.item.Send(sel("setMenu:"), a.menu)
}

func press(_ objc.ID, _ objc.SEL, sender objc.ID) {
	if n := objc.Send[int](sender, sel("tag")); n >= 0 && n < len(it.pressed) {
		it.front.Do(it.pressed[n])
	}
}

func willOpen(objc.ID, objc.SEL, objc.ID) {
	it.front.Service.Press("awake") // whoever opens the menu isn't asleep, if macOS didn't say so
	go it.front.Service.Refresh()
}

func (a *app) Draw(d front.Drawn) {
	button := a.item.Send(sel("button"))
	button.Send(sel("setAppearsDisabled:"), !d.Lit)
	button.Send(sel("setToolTip:"), str("Hetu Client\n"+d.Tip))
	a.window.draw(d.Page)
	if slices.Equal(d.Menu, a.shown) { // someone may be about to press something in it
		return
	}
	a.shown = d.Menu
	a.menu.Send(sel("removeAllItems"))
	a.pressed = a.pressed[:0]
	keys := map[string]string{"Settings…": ",", "Quit Hetu Client": "q"}
	for _, x := range d.Menu {
		if x.Line {
			a.menu.Send(sel("addItem:"), class("NSMenuItem").Send(sel("separatorItem")))
			continue
		}
		m := a.menu.Send(sel("addItemWithTitle:action:keyEquivalent:"), str(x.Title), sel("press:"), str(keys[x.Title]))
		m.Send(sel("setTarget:"), a.handler)
		m.Send(sel("setTag:"), len(a.pressed))
		m.Send(sel("setEnabled:"), x.Do != "")
		if x.Dot != "" {
			m.Send(sel("setImage:"), dot(x.Dot))
		}
		a.pressed = append(a.pressed, x.Do)
	}
}

func dot(colour string) objc.ID {
	of := map[string]string{"green": "systemGreenColor", "blue": "systemBlueColor", "orange": "systemOrangeColor", "grey": "systemGrayColor"}[colour]
	image := class("NSImage").Send(sel("imageWithSystemSymbolName:accessibilityDescription:"), str("circle.fill"), objc.ID(0))
	colours := class("NSArray").Send(sel("arrayWithObject:"), class("NSColor").Send(sel(of)))
	small := class("NSImageSymbolConfiguration").Send(sel("configurationWithPointSize:weight:"), float64(8), float64(0))
	return image.Send(sel("imageWithSymbolConfiguration:"), small.Send(sel("configurationByApplyingConfiguration:"),
		class("NSImageSymbolConfiguration").Send(sel("configurationWithPaletteColors:"), colours)))
}
