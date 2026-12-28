package front

import "time"

// Drawing follows whether the system really draws the Settings page. A page can load and say it's ready while its window stays empty: macOS draws it
// with programs of its own, and ends those that are slow to start. Only the Mac's window uses this.
type Drawing struct {
	Ready  bool // the page runs
	drawn  bool // the system asked it for a picture, twice
	waited time.Duration
	Late   bool // it says that it's drawn, but WebKit may have given up waiting for its helper by then, and go on without a picture
}

const (
	DrawingTick = time.Second // how often Tick is called
	patience    = 2 * Waits
)

// Hear takes what a page says about itself, and says whether it was that. The rest are presses.
func (d *Drawing) Hear(do string) bool {
	switch do {
	case "ready":
		d.Ready = true
	case "drawn":
		if d.Ready && !d.drawn {
			d.Late = d.waited >= Waits // it takes half a second when all is well. A new page finds out
			d.drawn = !d.Late
		}
	default:
		return false
	}
	return true
}

// Tick is one more second. seen: the window is on the screen, for a system draws no other. slow: say that it's on its way. broke: it won't come.
func (d *Drawing) Tick(seen bool) (slow, broke bool) {
	if d.drawn {
		return false, false
	}
	if seen || !d.Ready {
		d.waited += DrawingTick
	}
	return d.waited > 0, d.waited >= patience
}

// Drawn: there is nothing to wait for any more.
func (d *Drawing) Drawn() bool { return d.drawn }

// What the window says in place of a page that can't be drawn.
const (
	Opening     = "Opening Settings…"
	NoPage      = "Settings can’t be drawn right now"
	NoPageWhy   = "macOS took too long to draw this window. An app that changes the Mac’s sound can cause that: quit it and try again, or restart this Mac. Your settings are as you left them."
	TryAgain    = "Try Again"
	ShowAsAMenu = "Show as a Menu"
)
