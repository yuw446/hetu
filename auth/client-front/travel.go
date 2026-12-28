package front

import (
	"fmt"
	"strings"
	"time"
)

// Travel mode: Browser cards opened from afar, with nobody here to say yes (../client-go/travel.go). It's got ready here, once, and turned on in Hetu.

// Travel is how far that is. Until is its last day, while it's on.
type Travel struct {
	Keys   int
	Waits  bool // for a passkey, for ten minutes
	Until  string
	Opened []struct{ At, Device, Host string } // the newest first
}

func travel(l List, sys System) []Part {
	t := l.Travel
	if sys.Browser && (t == nil || !l.Browses) {
		return nil
	}
	p := Part{Title: "While you travel", Tip: "With travel mode on, you open Browser cards on " + sys.Here + " from afar, and nobody has to press Allow here. You turn it on in Hetu’s Settings, with your passkey, for 30 days at most. What an AI asks for still needs a yes here."}
	add := func(rows ...Row) { p.Rows = append(p.Rows, rows...) }
	switch {
	case !sys.Browser:
		add(Row{Kind: "button", Title: "Get ready to travel…", Icon: "plus", Note: OnlyMac})
		return []Part{p}
	case !l.Browser:
		add(Row{Kind: "button", Title: "Get ready to travel…", Icon: "plus", Note: "First let Browser cards open a browser, above"})
		return []Part{p}
	case t.Waits:
		r := button("Waiting for your passkey", "travel go", "link")
		r.Note = "Press to open Hetu’s Settings, and use it there within ten minutes"
		add(r)
	case t.Keys == 0:
		r := button("Get ready to travel…", "travel on", "plus")
		r.Note = "Then your passkey turns travel mode on from anywhere"
		add(r)
		return []Part{p}
	}
	if t.Keys > 0 {
		if t.Until != "" {
			add(Row{Kind: "words", Title: "Travel mode is on", Icon: "check", Right: "until " + dayWords(t.Until)}, button("End it now", "travel end", "stop"))
		} else if !t.Waits {
			add(Row{Kind: "words", Title: "Ready", Icon: "check", Note: "Turn travel mode on in Hetu’s Settings, under Computers"})
		}
	}
	if len(t.Opened) > 0 {
		r := Row{Kind: "words", Title: "Opened from afar", Right: fmt.Sprint(len(t.Opened))}
		for _, o := range t.Opened {
			where := name(o.Host)
			if where == "" {
				where = "No page"
			}
			r.Inside = append(r.Inside, Row{Kind: "words", Title: where, Right: name(o.Device), Note: o.At})
		}
		add(r)
	}
	if t.Keys > 0 {
		if !t.Waits {
			add(button("Add another passkey…", "travel on", "plus"))
		}
		add(button("Don’t allow travel mode any more", "travel off", "trash"))
	}
	return []Part{p}
}

// dayWords is a day in words, such as January 4.
func dayWords(day string) string {
	d, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return "its last day"
	}
	return d.Format("January 2")
}

func travelWords(l List, sys System) string {
	words := "With your passkey, you can then turn travel mode on in Hetu from anywhere, for 30 days at most. While it’s on, Browser cards open here without asking anyone on " + sys.Here + ".\n\nWhile it’s on, someone who has broken into Hetu could use your next Face ID to open a browser on this computer."
	if l.Travel != nil && l.Travel.Keys > 0 {
		return words
	}
	return words + "\n\nIt goes off by itself when you don’t use travel mode for 90 days."
}

// travel gets it ready, ends it or takes it back. Ready means that Hetu’s Settings has to be opened next, for the passkey.
func (a *App) travel(do, what string, l List) {
	at := strings.TrimSuffix(l.Hetu, "/") + "/?settings=computers"
	a.run(do, func() error {
		if what != "go" {
			if err := a.Service.Do("travel", what); err != nil {
				return err
			}
		}
		if (what == "on" || what == "go") && (strings.HasPrefix(at, "https://") || strings.HasPrefix(at, "http://")) {
			a.UI.Main(func() { a.open(at) })
		}
		return nil
	})
}
