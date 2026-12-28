package front

import (
	"fmt"
)

// Item is one line of the menu, before it's drawn. A line with no Do can't be pressed.
type Item struct {
	Title, Do string
	Dot       string // green, blue, orange or grey
	Line      bool   // a line between two parts, and nothing else
}

// Menu is short on purpose: how things are, what runs and how to stop it, and a few things to press. What is chosen once is in the Settings
// window (page.go), so something new gets a row there and not here, unless it runs.
//
// updating: a newer app is on its way.
func Menu(now State, l List, running, updating bool, sys System) (items []Item) {
	add := func(more ...Item) { items = append(items, more...) }
	line := Item{Line: true}
	dot, title := status(now, l, running)
	add(Item{Title: title, Dot: dot, Do: "settings"}) // a line that can't be pressed is drawn grey, as if nothing were there
	if by := called(l, sys); by != "" {
		add(Item{Title: by, Do: "settings"})
	}
	add(line, Item{Title: "Open Hetu", Do: "open"})
	if l.Paired {
		add(offline(l, sys)...)
	}
	switch {
	case !l.Paired && !l.Mine.On:
		add(line, Item{Title: "Pair with Your Hetu…", Do: "pair"})
	case left(now, l):
		add(line, Item{Title: "Pair Again…", Do: "repair"})
		if alone(now) {
			add(underWayItems(now)...)
		}
	case now.State == "replaced":
		add(line, Item{Title: "Use This One", Do: "start"})
	case running:
		add(underWayItems(now)...)
	}
	if now.Newer != "" {
		add(line)
		switch {
		case updating:
			add(Item{Title: "Updating to Version " + now.Newer + "…"})
		case now.Ready && !sys.Loose && now.Newer == sys.Failed:
			add(Item{Title: "Version " + now.Newer + " Didn’t Start Here"}, Item{Title: "Try It Again…", Do: "update"})
		case now.Ready && !sys.Loose:
			add(Item{Title: "Update to Version " + now.Newer + "…", Do: "update"})
		default:
			add(Item{Title: "Get Version " + now.Newer + " in Hetu’s Settings", Do: "open"})
		}
	}
	add(line)
	if updating && !running { // the service rests until the new version runs, or this one goes on
		if now.Newer == "" {
			add(Item{Title: "Updating…"})
		}
	} else if (l.Paired || l.Mine.On) && now.State != "removed" && now.State != "replaced" {
		if running {
			add(Item{Title: "Pause", Do: "pause"})
		} else {
			add(Item{Title: "Resume", Do: "start"})
		}
	}
	add(Item{Title: "Settings…", Do: "settings"}, line, Item{Title: "Quit Hetu Client", Do: "quit"})
	return items
}

// offline is always there, so that it's found before it's needed. Where it can't open anything yet, it's grey and the line under it says why.
func offline(l List, sys System) []Item {
	why := ""
	switch {
	case !sys.Offline:
		why = OnlyMac
	case !l.Boards:
		why = "Choose Boards in Settings, Copies first"
	case l.Kept == 0:
		why = "No board is kept here yet"
	default:
		return []Item{{Title: "Open Hetu Offline", Do: "offline"}}
	}
	return []Item{{Title: "Open Hetu Offline"}, {Title: "    " + why}}
}

// OnlyMac is said of what only the Mac's app has so far.
const OnlyMac = "Only on a Mac so far"

// underWayItems is what runs here for Hetu, each with its own way to stop it, and what waits for someone.
func underWayItems(now State) (items []Item) {
	add := func(dot, title, stop, do string) {
		items = append(items, Item{Line: true}, Item{Title: title, Dot: dot, Do: "settings"})
		if do != "" {
			items = append(items, Item{Title: stop, Do: do})
		}
	}
	if now.Model != "" {
		words := "Answering with " + now.Model
		if now.For != "" {
			words += " for " + now.For
		}
		if now.Line > 1 {
			words += fmt.Sprintf(", %d more waiting", now.Line-1)
		}
		add("blue", words, "Stop This Answer", "press stop")
	}
	if now.Lent != "" {
		add("blue", "Making a Picture for "+name(now.Lent), "Stop This Picture", "press lent")
		items = append(items, Item{Title: "Stop Lending", Do: "lend off"})
	}
	if now.Rendering != "" {
		add("blue", "Rendering "+now.Rendering, "Stop the Render", "press render")
	}
	if now.Live > 0 && now.Ask == 0 { // whoever sits here sees it, whatever the card says
		words := "A Browser Is Open for Hetu"
		if now.Host != "" {
			words = "Browser Open at " + now.Host
		}
		add("blue", words, "Close the Browser", "press close")
	}
	if now.Drawn != "" && now.Ask == 0 {
		add("blue", "Drawing “"+name(now.Drawn)+"” for Another Screen", "Stop Drawing", "press cards")
	}
	if by := now.Lights; by != "" || now.Strip != "" {
		if by == "" {
			by = now.Strip
		} else if now.Strip != "" && now.Strip != by {
			by += " and " + now.Strip
		}
		add("blue", "Lights Follow "+by, "Stop the Lights", "press lights")
	}
	if now.Using != "" {
		add("blue", "Your AI Uses "+now.Using, "Stop the Tools", "press tools")
	}
	if now.Agents > 0 {
		words := "Claude Code Answers in a Card’s Chat"
		if now.Agents > 1 {
			words = fmt.Sprintf("Claude Code Answers in %d Chats", now.Agents)
		}
		add("blue", words, "Stop Claude Code", "press agents")
	}
	if now.Google != "" {
		add("blue", "Asking Google for "+now.Google, "Stop Asking Google", "press google")
	}
	for _, f := range now.Files {
		dot, words := "blue", fmt.Sprintf("%s in %s, %d %s back", f.Name, f.In, f.Saves, many(f.Saves, "save"))
		if f.Note != "" {
			dot, words = "orange", f.Name+": "+f.Note
		}
		add(dot, words, "Stop Sending Its Saves", "press end "+f.Job)
	}
	if now.Unsent > 0 {
		add("orange", fmt.Sprintf("%d saved %s that Hetu doesn’t have", now.Unsent, many(now.Unsent, "file")), "Show…", "files")
	}
	if now.Travel != "" {
		add("blue", "Travel Mode Is On Until "+dayWords(now.Travel), "End Travel Mode", "travel end")
	}
	if now.Held {
		add("orange", "Hetu Asked Too Often", "Let It Ask Again", "press ask")
	}
	return items
}
