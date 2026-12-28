package front

import (
	"fmt"
	"strings"
)

// News is something Hetu tells whoever isn't looking at it: see News in ../client-go/news.go. The words are written here.
type News struct {
	N          int    // its number: a new one is shown once
	Kind, Name string // yes, done, failed, answer or over, and the card's name
	Shut       bool   // a private card, which has no name here
	Other      bool   // nor has one that came from someone else
	Count      int    // so many wait, if it's more than one
	Link       string // the card's address, or Hetu's
}

// Words is the notification. The title is always one of these, so a card's name can't pass for something Hetu says.
func (n News) Words() (title, words string) {
	card := "“" + name(n.Name) + "”"
	named := n.Name != "" && !n.Shut && !n.Other
	switch {
	case n.Shut:
		card = "A private card"
	case n.Other:
		card = "A card from someone else"
	case !named && n.Kind == "yes":
		card = "Something"
	case !named:
		card = "A card"
	}
	switch n.Kind {
	case "yes":
		if n.Count > 1 {
			return "Hetu needs your yes", fmt.Sprintf("%d things are waiting for you.", n.Count)
		}
		return "Hetu needs your yes", card + " is waiting for you."
	case "done":
		return "Finished", card + " is done."
	case "failed":
		return "Didn’t finish", card + " stopped with a problem."
	case "answer":
		if !named {
			return "New answer", "There’s an answer in a card’s chat."
		}
		return "New answer", "There’s an answer in the chat of " + card + "."
	}
	return "", ""
}

// tellNews shows those that are new, and takes a question's away once nothing waits any more.
func (a *App) tellNews(now State) {
	if n := len(now.News); n == 0 || now.News[n-1].N < a.told {
		a.told = 0 // a service that was started again counts from 1 again
	}
	for _, n := range now.News {
		if n.N <= a.told {
			continue
		}
		a.told = n.N
		if n.Kind == "over" {
			a.UI.Unnotify()
		} else if title, words := n.Words(); title != "" {
			a.UI.Notify(n.Kind == "yes", title, words, n.Link)
		}
	}
}

// FromNews is a press on a notification. It opens a page of the Hetu this computer is paired with, and nothing else.
func (a *App) FromNews(link string) {
	_, list, _ := a.Service.Look()
	if list.Hetu != "" && (link == list.Hetu || strings.HasPrefix(link, strings.TrimSuffix(list.Hetu, "/")+"/?card=")) {
		a.open(link)
		return
	}
	a.press("open", -1)
}

// notifications is their part of the page.
func notifications(l List, sys System) Part {
	p := Part{Title: "Notifications", Tip: "They come while " + sys.Here + " is awake and Hetu Client runs, and not for what’s in view in Hetu already. They never say what’s in a card. A private card, or one from someone else, isn’t named."}
	on := false
	for _, x := range []struct{ kind, title, note string }{
		{"yes", "When something needs your yes", "An AI’s question, or a card that waits"},
		{"done", "When something long is over", "A render, a clip, or a chain over a minute"},
		{"answer", "When a message gets its answer", "In a card’s chat, or a wish that’s ready"},
	} {
		r := tick(x.title, "news "+x.kind, strings.Contains(" "+strings.Join(l.News, " ")+" ", " "+x.kind+" "))
		r.Note = x.note
		on = on || r.Checked
		p.Rows = append(p.Rows, r)
	}
	p.Rows = append(p.Rows, words("They name the card, also on the lock screen", ""))
	if on && sys.Muted != "" {
		p.Rows = append(p.Rows, Row{Kind: "words", Title: "They don’t show yet", Note: sys.Muted, Warn: true})
	}
	return p
}
