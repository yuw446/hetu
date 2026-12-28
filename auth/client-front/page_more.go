package front

import (
	"fmt"
	"slices"
	"strings"
)

// The rest of the window: what may run or change something here, and what is kept here.

func programs(now State, l List, sys System) []Part {
	p := Part{Title: "May open here, after asking you", Tip: "Hetu can only ask. You answer in a window on " + sys.Here + " each time."}
	if browser := tick("A browser, for Browser cards", "browser", l.Browser); l.Browses {
		p.Rows = append(p.Rows, browser)
		if l.MayRead && (l.Browser || l.BrowserReads) {
			r := tick("Let your AI read a page there", "browser reads", l.BrowserReads)
			r.Note = "Only one you let it read on the card, for up to an hour"
			p.Rows = append(p.Rows, r)
		}
	} else if !sys.Browser {
		p.Rows = append(p.Rows, Row{Kind: "tick", Title: browser.Title, Note: OnlyMac})
	}
	if l.MayDraw && l.Draws {
		p.Rows = append(p.Rows, tick("Draw heavy cards for another screen", "cards", l.Cards))
	}
	if l.MayOpen {
		for _, x := range l.Opens {
			r := tick(x.Name, "opens "+x.ID, x.On)
			r.Right = "files from your boards"
			p.Rows = append(p.Rows, r)
		}
	}
	if len(p.Rows) == 0 {
		return nil
	}
	return append([]Part{p}, travel(l, sys)...)
}

func renders(l List, sys System) []Part {
	if l.Render == nil && sys.Scenes {
		return nil
	}
	p := Part{Title: "Blender scenes your AI may render", Tip: "Your AI can ask for a render of these files and no others, and you’re asked each time. Add only files you trust."}
	if l.Render == nil {
		p.Rows = []Row{{Kind: "words", Title: "None", Note: "Only on Windows so far"}}
		return []Part{p}
	}
	if l.Render.Why != "" {
		p.Rows = append(p.Rows, Row{Kind: "words", Title: "Blender isn’t ready", Note: l.Render.Why, Warn: true})
	}
	for _, x := range l.Render.Scenes {
		p.Rows = append(p.Rows, Row{Kind: "words", Title: x.Name, Note: fmt.Sprintf("Frames %d to %d, %d × %d", x.First, x.Last, x.Wide, x.High), Do: "scene remove " + x.Name, Icon: "trash"})
	}
	p.Rows = append(p.Rows, button("Add a scene…", "scene add", "plus"))
	if len(l.Render.Scenes) > 0 || l.Render.Sends {
		r := tick("Let the pictures go to your Hetu", "render send", l.Render.Sends)
		r.Note = "For the AI that asked. The question about each render says so"
		p.Rows = append(p.Rows, r)
	}
	if len(l.Render.Scenes) > 0 {
		p.Rows = append(p.Rows, button("Show the finished pictures", "rendered", "folder"))
	}
	return []Part{p}
}

func tools(l List, sys System) []Part {
	if !l.MayTool {
		return nil
	}
	t := l.Tools
	if t == nil {
		t = &Tools{}
	}
	p := Part{Title: "Tools for the AI connected to Hetu", Tip: "From MCP servers on " + sys.Here + ". You’re asked each time, unless you let one through."}
	if t.Off {
		r := button("Let tools be used again", "tools on", "play")
		r.Note, r.Warn = "Stopped", true
		p.Rows = append(p.Rows, r)
	}
	for _, s := range t.Servers {
		r, on := words(s.Name, ""), 0
		for _, x := range s.Tools {
			if x.On {
				on++
			}
			r.Inside = append(r.Inside, toolRows(x)...)
		}
		r.Right = fmt.Sprintf("%d of %d", on, len(s.Tools))
		r.Inside = append(r.Inside, button("Look again for tools", "tools look "+s.ID, "reload"), button("Remove…", "untool "+s.ID, "trash"))
		p.Rows = append(p.Rows, r)
	}
	p.Rows = append(p.Rows, button("Add an MCP server…", "tooladd", "plus"))
	if t.Log != "" {
		p.Rows = append(p.Rows, button("Show what was used", "toollog", "history"))
	}
	return []Part{p}
}

func toolRows(x Tool) (all []Row) {
	r := tick(x.Name, "tools use "+x.ID, x.On)
	if r.Note = x.Habit; x.Why != "" {
		r.Note, r.Do = x.Why, ""
	}
	all = append(all, r)
	if x.On && x.Always != "" {
		all = append(all, Row{Kind: "words", Title: "It asks each time", Note: x.Always})
	} else if x.On {
		all = append(all, tick("Let "+x.Name+" through without asking", "tools free "+x.ID, x.Free))
	}
	for i, f := range x.Set {
		title := "Set “" + f.Name + "”…"
		b := button(title, fmt.Sprintf("toolset %s %d", x.ID, i), "pencil")
		if f.Fixed != "" {
			b.Note = "Now " + f.Fixed
		}
		all = append(all, b)
	}
	return all
}

func lamps(l List) []Part {
	if !l.MayLight {
		return nil
	}
	p := Part{Title: "Hue lamps"}
	x := l.Lights
	if x == nil {
		p.Rows = []Row{button("Connect a Hue Bridge…", "bridge", "plus")}
		return []Part{p}
	}
	if x.Off {
		p.Rows = append(p.Rows, stopped("lights on"))
	}
	ticks := []Row{}
	for _, lamp := range x.Lamps {
		ticks = append(ticks, tick(lamp.Name, "lights lamp "+lamp.ID, lamp.On))
	}
	n := 0
	for _, t := range ticks {
		if t.Checked {
			n++
		}
	}
	p.Rows = append(p.Rows, Row{Kind: "words", Title: "Lamps cards may ask for", Right: fmt.Sprintf("%d of %d", n, len(ticks)), Inside: append(ticks, button("Look for new lamps", "lights look", "reload"))})
	p.Rows = append(p.Rows, cards(x.Cards, "Cards that may change them", "lights stop ")...)
	p.Rows = append(p.Rows, most("Brightness at most", "lights most", x.Most, "%"), tick("Good night may put them out", "lights night", x.Night), button("Forget the Hue Bridge…", "unbridge", "trash"))
	return []Part{p}
}

func strip(l List) []Part {
	if !l.MayLight {
		return nil
	}
	p := Part{Title: "LED strip"}
	s := l.Strip
	if s == nil {
		p.Rows = []Row{button("Connect an LED strip…", "wled", "plus")}
		return []Part{p}
	}
	p.Title = "LED strip “" + s.Name + "”"
	if s.Off {
		p.Rows = append(p.Rows, stopped("strip on"))
	}
	p.Rows = append(p.Rows, cards(s.Cards, "Cards that may play on it", "strip stop ")...)
	p.Rows = append(p.Rows, most("Brightness at most", "strip most", s.Most, "%"), most("Length", "strip blocks", s.Blocks, "blocks"), button("Forget the LED strip…", "unstrip", "trash"))
	return []Part{p}
}

func stopped(do string) Row {
	r := button("Let cards use them again", do, "play")
	r.Note, r.Warn = "Stopped", true
	return r
}

func cards(all []Program, title, do string) []Row {
	if len(all) == 0 {
		return nil
	}
	r := Row{Kind: "words", Title: title, Right: fmt.Sprint(len(all))}
	for _, c := range all {
		r.Inside = append(r.Inside, Row{Kind: "words", Title: c.Name, Do: do + c.ID, Icon: "close"})
	}
	return []Row{r}
}

func copies(l List, sys System) []Part {
	p := Part{Title: "Kept on " + sys.Here, Tip: "Plain files, so whoever can use this computer can open them."}
	boards := tick("Boards you choose in Hetu", "boards", l.Boards)
	boards.Note = "To open without the internet"
	switch {
	case !sys.Offline: // in the same place on every system, and it can't be pressed
		boards.Do, boards.Checked, boards.Note = "", false, OnlyMac
	case l.Boards:
		boards.Right = fmt.Sprintf("%d kept", l.Kept)
	}
	r := tick("Large files from your notes", "copies", l.Copies != nil)
	if l.Copies != nil {
		r.Right = fmt.Sprintf("%d GB at most", l.Copies.GB)
	}
	if l.Paired {
		p.Rows = []Row{boards, r}
	}
	p.Rows = append(p.Rows, mineCopies(l, sys)...)
	parts := []Part{p}
	if l.Paired {
		parts = append(parts, hands(l)...)
	}
	return parts
}

// friends is pictures made here for friends. What's kept can be opened and deleted also while it's off.
func friends(l List) []Part {
	x := l.Lend
	if x == nil {
		return nil
	}
	p := Part{Title: "Friends", Tip: "Your own jobs and games come first: a friend’s picture stops when you need the graphics card."}
	r := tick("Lend pictures to friends", "lend", x.On)
	r.Note = "Only to the people you choose in Hetu’s Settings, under Computers"
	if x.Why != "" {
		r.Note, r.Warn = lendsWith+": "+x.Why, true
		if !x.On {
			r.Do = ""
		}
	}
	p.Rows = append(p.Rows, r)
	if x.On {
		limit := daily("Pictures for friends", "lendday", x.Used, x.Most)
		limit.Note += ", for all of them"
		p.Rows = append(p.Rows, limit)
	}
	if x.Kept > 0 {
		open := button("Open their words and pictures", "lentfolder", "folder")
		open.Note = "Kept here for 7 days, then deleted"
		p.Rows = append(p.Rows, open, button("Delete them now…", "lentclear", "trash"))
	}
	return []Part{p}
}

const lendsWith = "FLUX.2 klein 4B" // the only model that's lent: ../client-go/lent.go

// hands is the files that are put here for an AI.
func hands(l List) []Part {
	if l.Hands == nil {
		return nil
	}
	p := Part{Title: "Files for your AI", Tip: "An AI you connected to Hetu can ask for a file from your cards and notes, and gets it in a folder here. At most 20 a day."}
	r := tick("Put files here when it asks", "hand", l.Hands.On)
	r.Note = "They’re deleted after a day"
	p.Rows = append(p.Rows, r)
	if n := len(l.Hands.Files); n > 0 {
		r := words("Here now", fmt.Sprint(n))
		for _, f := range l.Hands.Files {
			called := f.Called
			if called == "" {
				called = f.Name
			}
			r.Inside = append(r.Inside, Row{Kind: "words", Title: name(called), Note: f.Name, Right: f.Size})
		}
		p.Rows = append(p.Rows, r, button("Show the folder", "handed", "folder"), button("Delete them now", "hand clear", "trash"))
	}
	return []Part{p}
}

// May: whether the window shows a row that does this. value is what was typed, for a number.
func (p Page) May(do string, value int) bool {
	var in func([]Row) bool
	in = func(rows []Row) bool {
		return slices.ContainsFunc(rows, func(r Row) bool {
			return r.Do != "" && r.Do == do && (r.Kind == "number") == (value >= 0) && value <= mostNumber || in(r.Inside) || in(r.Choices)
		})
	}
	for _, g := range p.Groups {
		for _, x := range g.Parts {
			if in(x.Rows) {
				return true
			}
		}
	}
	return false
}

// list says abilities in words.
func list(all []string) string {
	say := map[string]string{"agent": "answer in cards’ chats with Claude Code", "browser": "open a browser", "read": "let your AI read a page you allow", "card": "draw heavy cards for another screen", "open": "open files in programs", "light": "change your lights", "tool": "lend tools to your AI", "render": "render with Blender"}
	out := []string{}
	for _, a := range all {
		if w := say[a]; w != "" {
			out = append(out, w)
		}
	}
	if len(out) < 2 {
		return strings.Join(out, "")
	}
	return strings.Join(out[:len(out)-1], ", ") + " and " + out[len(out)-1]
}

func capital(s string) string { return strings.ToUpper(s[:1]) + s[1:] }

func other(on bool) string {
	if on {
		return "off"
	}
	return "on"
}

func many(n int, word string) string {
	if n == 1 {
		return word
	}
	return word + "s"
}
