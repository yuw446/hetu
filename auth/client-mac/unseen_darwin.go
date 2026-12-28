package main

import (
	"fmt"
	"strconv"
	"time"

	"github.com/ebitengine/purego/objc"

	"hetu-client-front"
)

// For when macOS doesn't draw the Settings page. It draws pages with helpers of its own and ends one that is slow to start, as when the Mac's sound
// system hangs; after a few of those it gives the page up. The window then says so in macOS's own letters, which need no helper, and has the same
// rows as a menu.

// watch looks once a second until the page is drawn or gone.
func (w *window) watch(v *view) {
	for over := make(chan bool, 1); ; {
		time.Sleep(front.DrawingTick)
		it.Main(func() { over <- w.view != v || !w.tick() })
		if <-over {
			return
		}
	}
}

func (w *window) tick() bool {
	const onScreen = 1 << 1 // NSWindowOcclusionStateVisible
	slow, broke := w.drawing.Tick(objc.Send[uint](w.ns, sel("occlusionState"))&onScreen != 0)
	if broke {
		w.lost()
	} else if slow && w.cover != 0 && objc.Send[int](w.cover.Send(sel("subviews")), sel("count")) == 0 {
		words := label(front.Opening, 13, false, true, 200)
		words.Send(sel("setFrame:"), middle(objc.Send[rect](w.cover, sel("bounds")).Size, objc.Send[rect](words, sel("frame")).Size))
		words.Send(sel("setAutoresizingMask:"), uint(stays))
		w.cover.Send(sel("addSubview:"), words)
	}
	return !broke && !w.drawing.Drawn()
}

// late tries once more with a new page, and then says it.
func (w *window) late() {
	v := w.view
	it.Main(func() { // not from in here: this page goes
		if w.view != v || v == nil {
			return
		} else if w.second {
			w.lost()
			return
		}
		w.second = true
		w.load()
	})
}

// hide puts an empty sheet in the window's colour over the page.
func (w *window) hide() {
	const wider, higher = 2, 16
	w.cover = plain(objc.Send[rect](w.view.web, sel("bounds")))
	w.cover.Send(sel("setAutoresizingMask:"), uint(wider|higher))
	w.cover.Send(sel("setWantsLayer:"), true)
	w.cover.Send(sel("layer")).Send(sel("setBackgroundColor:"), paper().Send(sel("CGColor")))
	w.view.web.Send(sel("addSubview:"), w.cover)
}

// arrived takes it away.
func (w *window) arrived() {
	if w.cover != 0 {
		w.cover.Send(sel("removeFromSuperview"))
		w.cover = 0
	}
}

const (
	stays = 1 | 4 | 8 | 32 // in the middle, whatever size the window gets
	wide  = 400
)

func middle(in, own size) rect {
	return rect{Origin: point{X: float64(int((in.W - own.W) / 2)), Y: float64(int((in.H - own.H) / 2))}, Size: own}
}

// label is a text of the system's own, as high as it needs to be.
func label(words string, points float64, bold, dim bool, w float64) objc.ID {
	l := class("NSTextField").Send(sel("wrappingLabelWithString:"), str(words))
	weight := 0.0
	if bold {
		weight = 0.3 // semibold
	}
	l.Send(sel("setFont:"), class("NSFont").Send(sel("systemFontOfSize:weight:"), points, weight))
	l.Send(sel("setSelectable:"), false)
	l.Send(sel("setAlignment:"), 1) // centred: NSTextAlignmentCenter on Apple's chips
	if dim {
		l.Send(sel("setTextColor:"), class("NSColor").Send(sel("secondaryLabelColor")))
	}
	high := objc.Send[size](l, sel("sizeThatFits:"), size{W: w, H: 10_000}).H
	l.Send(sel("setFrame:"), rect{Size: size{W: w, H: high}})
	return l
}

// lost puts the reason and two buttons where the page was. The window stays.
func (w *window) lost() {
	v := w.view
	if v == nil {
		return
	}
	w.arrived()
	w.view, w.shown = nil, 0
	all := objc.Send[rect](w.ns.Send(sel("contentView")), sel("bounds")).Size
	title, words := label(front.NoPage, 15, true, false, wide), label(front.NoPageWhy, 13, false, true, wide)
	menu, again := button(front.ShowAsAMenu, "asAMenu:"), button(front.TryAgain, "tryAgain:")
	again.Send(sel("setKeyEquivalent:"), str("\r"))
	again.Send(sel("setBezelColor:"), colour(0xd8, 0x59, 0x0f)) // the accent: ../client-front/page/base.css
	of := func(id objc.ID) size { return objc.Send[rect](id, sel("frame")).Size }
	t, b, m, a := of(title), of(words), of(menu), of(again)
	const near, far = 8, 20
	row := m.W + near + a.W
	column := size{W: wide, H: t.H + near + b.H + far + max(m.H, a.H)}
	place := func(id objc.ID, x, y float64, s size) {
		id.Send(sel("setFrame:"), rect{Origin: point{X: x, Y: y}, Size: s})
	}
	place(title, 0, column.H-t.H, t)
	place(words, 0, column.H-t.H-near-b.H, b)
	place(menu, (wide-row)/2, 0, m)
	place(again, (wide-row)/2+m.W+near, 0, a)
	inside := plain(middle(all, column))
	inside.Send(sel("setAutoresizingMask:"), uint(stays))
	for _, x := range []objc.ID{title, words, menu, again} {
		inside.Send(sel("addSubview:"), x)
	}
	outside := plain(rect{Size: all})
	outside.Send(sel("addSubview:"), inside)
	w.ns.Send(sel("setContentView:"), outside)
	v.close()
}

func plain(at rect) objc.ID {
	return class("NSView").Send(sel("alloc")).Send(sel("initWithFrame:"), at).Send(sel("autorelease"))
}

func button(title, does string) objc.ID {
	b := class("NSButton").Send(sel("buttonWithTitle:target:action:"), str(title), it.handler, sel(does))
	b.Send(sel("sizeToFit"))
	return b
}

func tryAgain(objc.ID, objc.SEL, objc.ID) {
	it.Main(func() { // not from in here: the button goes
		if w := &it.window; w.ns != 0 && w.view == nil {
			it.Settings()
		}
	})
}

// ---------- the same rows as a menu, as on a PC that can't show the page ----------

type picked struct {
	n       int
	do      string
	value   int    // -1 for all but a number
	counted string // the name of a number, which is typed next
}

type options struct {
	all  []picked
	menu objc.ID
}

var choosing *options // the menu that was opened last

func asAMenu(_ objc.ID, _ objc.SEL, sender objc.ID) {
	choosing = optionsOf(it.window.page)
	choosing.menu.Send(sel("popUpMenuPositioningItem:atLocation:inView:"), objc.ID(0), point{X: 0, Y: -4}, sender)
}

func option(_ objc.ID, _ objc.SEL, sender objc.ID) {
	at := objc.Send[int](sender, sel("tag"))
	if choosing == nil || at < 0 || at >= len(choosing.all) {
		return
	}
	x := choosing.all[at]
	it.Main(func() { // not from in here: a question may wait for long
		if x.counted != "" {
			typed := it.Ask(x.counted, fmt.Sprintf("Now %d. Type a whole number.", x.value), strconv.Itoa(x.value), "Set")
			n, err := strconv.ParseUint(typed, 10, 31)
			if err != nil {
				return
			}
			x.value = int(n)
		}
		it.front.FromMenu(x.n, x.do, x.value)
	})
}

func optionsOf(p front.Page) *options {
	o := &options{menu: newMenu()}
	for _, g := range p.Groups {
		in := o.sub(o.menu, g.Name)
		for i, part := range g.Parts {
			if i > 0 {
				in.Send(sel("addItem:"), class("NSMenuItem").Send(sel("separatorItem")))
			}
			o.add(in, part.Title, picked{}, false)
			o.rows(in, part.Rows, p.N)
		}
	}
	return o
}

func newMenu() objc.ID {
	m := class("NSMenu").Send(sel("new")).Send(sel("autorelease"))
	m.Send(sel("setAutoenablesItems:"), false)
	return m
}

func (o *options) sub(in objc.ID, title string) objc.ID {
	m, holder := newMenu(), in.Send(sel("addItemWithTitle:action:keyEquivalent:"), str(title), objc.SEL(0), str(""))
	holder.Send(sel("setSubmenu:"), m)
	return m
}

func (o *options) add(in objc.ID, title string, x picked, on bool) {
	m := in.Send(sel("addItemWithTitle:action:keyEquivalent:"), str(title), sel("option:"), str(""))
	m.Send(sel("setTarget:"), it.handler)
	m.Send(sel("setTag:"), len(o.all))
	m.Send(sel("setEnabled:"), x.do != "")
	if on {
		m.Send(sel("setState:"), 1)
	}
	o.all = append(o.all, x)
}

func (o *options) rows(in objc.ID, all []front.Row, n int) {
	for _, r := range all {
		title, x := r.Title, picked{n: n, do: r.Do, value: -1}
		if r.Kind == "number" {
			title += fmt.Sprintf(": %d %s", r.Value, r.Unit)
			x.counted, x.value = r.Title, r.Value
		} else if r.Right != "" {
			title += " (" + r.Right + ")"
		}
		if len(r.Inside)+len(r.Choices) > 0 {
			s := o.sub(in, title)
			if r.Do != "" {
				o.add(s, r.Title, x, r.Checked)
			}
			o.rows(s, r.Choices, n)
			o.rows(s, r.Inside, n)
			continue
		}
		if r.Kind == "words" && r.Do != "" {
			title = "Remove " + title
		}
		o.add(in, title, x, r.Checked)
		if r.Warn && r.Note != "" {
			o.add(in, r.Note, picked{}, false)
		}
	}
}
