package front

import (
	"fmt"
	"slices"
	"strings"
)

// The Settings window's contents, worked out here and only drawn by the page in page/. Every row that can be pressed says what it does, and
// a press counts only if it's one of those (May): the page can't make anything up.

// System is what differs between a Mac and a PC, in words and in what there is.
type System struct {
	Here    string // "this Mac"
	Login   bool   // whether the app opens by itself
	Card    bool   // whether a graphics card’s load can be read here
	Offline bool   // whether it came with the program that opens boards without the internet
	Browser bool   // whether Browser cards can open a browser on such a computer
	Scenes  bool   // whether an AI can ask for renders of whole scenes on such a computer
	Loose   bool   // whether this copy of the app isn’t the installed one, so an update has no place to go to
	Failed  string // a version that was put in place here and didn’t start, so the one before came back
	Muted   string // how to let notifications show, when the system was told not to show this app's
	Nearby  string // what the system may ask when something at home is connected
}

type Page struct {
	N      int     `json:"n"`   // which drawing this is. A press on an older one doesn't count: rows may have moved under the pointer
	Dot    string  `json:"dot"` // green, blue, orange or grey
	Title  string  `json:"title"`
	Name   string  `json:"name"`
	Groups []Group `json:"groups"`
	Lead   *Lead   `json:"lead,omitempty"` // where to go once: aside.go
}

type Group struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Icon  string `json:"icon"`
	Parts []Part `json:"parts"`
}

type Part struct {
	Title string `json:"title"`
	Tip   string `json:"tip,omitempty"` // behind the info icon
	Rows  []Row  `json:"rows"`
}

// Row is one line. Kind: "tick", "number", "words" or "button".
type Row struct {
	Kind    string `json:"kind"`
	Title   string `json:"title"`
	Note    string `json:"note,omitempty"` // under it, small
	Warn    bool   `json:"warn,omitempty"` // the note is something to see to
	Right   string `json:"right,omitempty"`
	Checked bool   `json:"checked,omitempty"`
	Do      string `json:"do,omitempty"`    // nothing: it can't be pressed
	Icon    string `json:"icon,omitempty"`  // for a button
	Value   int    `json:"value,omitempty"` // for a number, which is added to Do
	Unit    string `json:"unit,omitempty"`
	Choices []Row  `json:"choices,omitempty"` // of which one is checked
	Inside  []Row  `json:"inside,omitempty"`  // folded away under it
}

const (
	mostNumber = 100_000
	letMore    = "Let Hetu do more…"
)

func tick(title, do string, on bool) Row {
	return Row{Kind: "tick", Title: title, Checked: on, Do: do + " " + other(on)}
}
func words(title, right string) Row { return Row{Kind: "words", Title: title, Right: right} }
func button(title, do, icon string) Row {
	return Row{Kind: "button", Title: title, Do: do, Icon: icon}
}
func most(title, do string, value int, unit string) Row {
	return Row{Kind: "number", Title: title, Do: do, Value: value, Unit: unit}
}

// daily is a limit a day, with how much of it is used.
func daily(title, do string, used, limit int) Row {
	r := most(title, do, limit, "a day")
	r.Note = fmt.Sprintf("%d so far today", used)
	return r
}

// Window is all of it, for what the service said last.
func Window(now State, l List, running bool, sys System) Page {
	p := Page{Name: called(l, sys)}
	p.Dot, p.Title = status(now, l, running)
	p.Groups = []Group{{"general", "General", "laptop", general(now, l, running, sys)}}
	if !l.Paired && !l.Mine.On {
		return p
	}
	add := func(id, name, icon string, parts ...[]Part) {
		if all := slices.Concat(parts...); len(all) > 0 {
			p.Groups = append(p.Groups, Group{id, name, icon, all})
		}
	}
	if !l.Paired {
		add("ai", "AI", "spark", models(l))
		add("copies", "Copies", "disk", copies(l, sys))
		return p
	}
	if l.Work {
		p.Groups = inWork(now, l, running, sys)
		return p
	}
	add("ai", "AI", "spark", models(l), claude(l, sys), pictures(l), friends(l), google(now, l, running))
	add("programs", "Programs", "window", programs(now, l, sys), renders(l, sys), tools(l, sys))
	add("lights", "Lights", "bulb", lamps(l), strip(l))
	add("copies", "Copies", "disk", copies(l, sys))
	return p
}

// status is the first line of the menu and of the window.
func status(now State, l List, running bool) (dot, title string) {
	switch {
	case !l.Paired && !l.Mine.On:
		return "grey", "Not paired yet"
	case left(now, l):
		return "orange", "Removed in Hetu’s Settings"
	case now.State == "replaced":
		return "grey", "Running elsewhere on this computer"
	case !l.Paired && !running:
		return "grey", "Paused: no models for your boards"
	case !l.Paired && alone(now):
		return "green", "Ready, no account"
	case !l.Paired:
		return "orange", "Not ready yet. Trying…"
	case !running:
		return "grey", "Paused: not connected to Hetu"
	case now.State == "connected":
		return "green", "Connected to Hetu"
	}
	return "orange", "Not connected yet. Trying…"
}

// called is this computer's name in Hetu. It's in quotes and never in one sentence with how things are: one PC is called “Not”.
func called(l List, sys System) string {
	if l.Name == "" {
		return ""
	}
	return capital(sys.Here) + ": “" + name(l.Name) + "”"
}

func general(now State, l List, running bool, sys System) (all []Part) {
	hetu := strings.TrimPrefix(l.Hetu, "https://")
	first := Part{Title: "Your Hetu"}
	switch {
	case !l.Paired && l.Mine.On:
		pair := button("Pair with your Hetu…", "pair", "link")
		pair.Note = "The boards here stay as they are, and your Hetu gets none of them"
		first.Rows = []Row{{Kind: "words", Title: "Used without an account", Icon: "laptop", Note: aboutMine + aboutNews}, pair}
	case !l.Paired:
		first.Rows = []Row{button("Pair with your Hetu…", "pair", "link"), useHere("Use it on "+sys.Here, sys)}
	case left(now, l):
		first.Rows = []Row{button("Pair again…", "repair", "link")}
		if l.Mine.On {
			first.Rows = append(first.Rows, Row{Kind: "words", Title: "The boards without an account go on", Icon: "laptop", Note: aboutNews})
		}
	default:
		first.Rows = []Row{{Kind: "words", Title: hetu, Icon: "link"}}
		if l.Name != "" {
			first.Rows = append(first.Rows, words("Its name for "+sys.Here, "“"+name(l.Name)+"”"))
		}
		if now.Held {
			first.Rows = append(first.Rows, button("Hetu asked too often. Let it ask again", "press ask", "bell"))
		}
		if now.Allowed {
			first.Rows = append(first.Rows, button("Allowed until midnight. Ask me again", "press ask", "bell"))
		}
		if len(l.Lacks) > 0 {
			r := button(letMore, "renew", "plus")
			r.Note = "This version could also " + list(l.Lacks) + ". It takes a code from Hetu, and all of it starts switched off."
			first.Rows = append(first.Rows, r)
		}
	}
	all = []Part{first, {Title: capital(sys.Here), Rows: []Row{{Kind: "tick", Title: "Open when I sign in", Checked: sys.Login, Do: "login"}}}}
	if !l.Paired {
		return all
	}
	all[1].Rows = append(all[1].Rows, awake(l, sys)...)
	r := tick("Show its performance in Hetu", "figures", l.Figures)
	r.Note = "How busy the processor is, and how full the memory and disk are"
	if sys.Card {
		r.Note += ". An NVIDIA graphics card too"
	}
	plans := tick("Show my AI plans in Hetu", "plans", l.Plans)
	plans.Note = "How much of them is used, as Claude Code and Codex say"
	all[1].Rows = append(all[1].Rows, r, plans)
	more := Part{Title: "Other Hetus", Tip: "Another Hetu gets only the models you tick for it, and yours goes first. Nothing else on " + sys.Here + "."}
	for _, o := range l.Others {
		more.Rows = append(more.Rows, another(now, o, running))
	}
	more.Rows = append(more.Rows, button("Add another Hetu…", "another", "plus"))
	return append(all, notifications(l, sys), more)
}

func another(now State, o Hetu, running bool) Row {
	do := "other " + o.Host
	remove := button("Remove…", "leave "+o.Host, "trash")
	if o.Gone {
		return Row{Kind: "words", Title: o.Host, Note: "It removed this computer", Warn: true, Inside: []Row{remove}}
	}
	r := tick(o.Host, do, o.On)
	if i := slices.IndexFunc(now.Others, func(x Other) bool { return x.Host == o.Host }); i >= 0 && o.On && running {
		r.Right = map[string]string{"connected": "connected", "replaced": "running elsewhere"}[now.Others[i].State]
		if r.Right == "" {
			r.Right = "connecting"
		}
	}
	for _, m := range o.Models {
		r.Inside = append(r.Inside, shares(m.Model, do+" ", m.On))
	}
	r.Inside = append(r.Inside, daily("Answers", "otherdaily "+o.Host, o.Used, o.Daily), remove)
	return r
}

func shares(model, before string, on bool) Row {
	what := "share "
	if on {
		what = "unshare "
	}
	return Row{Kind: "tick", Title: model, Checked: on, Do: before + what + model}
}

func models(l List) []Part {
	p := Part{Title: "Models your boards can use", Tip: "Models in Ollama, LM Studio and other programs for AI models on this computer."}
	quickens := false
	if !l.Paired {
		p.Rows = mineModels(l)
		quickens = slices.ContainsFunc(l.Models, func(m Model) bool { return m.Place == "Ollama" })
	}
	for _, m := range l.Models {
		if !l.Paired {
			break // what a Hetu would get
		}
		if m.Makes || m.Place == claudeCode {
			continue
		}
		r := shares(m.Model, "", m.Shared)
		r.Right = m.Place
		if m.Away {
			r.Note = "In the cloud: what your boards ask it leaves this computer"
		}
		if !m.On {
			r.Right, r.Note, r.Warn = "", "Not running", true
		}
		quickens = quickens || m.Place == "Ollama"
		p.Rows = append(p.Rows, r)
	}
	if len(p.Rows) == 0 {
		p.Rows = []Row{{Kind: "words", Title: "None found", Note: "Open Ollama or LM Studio, and its models show up here"}}
	}
	if l.Paired && l.Mine.On {
		rows := mineModels(l)
		p.Rows = append(p.Rows, Row{Kind: "words", Title: "For the boards without an account", Right: chosen(rows), Inside: rows})
	}
	if quickens || l.Keep || l.Quick {
		keep, quick := tick("Keep a model loaded for an hour", "keep", l.Keep), tick("Answer without thinking first", "quick", l.Quick)
		keep.Note, quick.Note = "The next answer starts sooner, and the memory stays in use", "Faster, and weaker on hard questions"
		p.Rows = append(p.Rows, Row{Kind: "words", Title: "How Ollama answers", Inside: []Row{keep, quick}})
	}
	p.Rows = append(p.Rows, button("Look at another address…", "place", "plus"))
	return []Part{p}
}

// claude is everything that uses the Claude plan, which was in two places.
func claude(l List, sys System) []Part {
	p := Part{Title: claudePart, Tip: "Through Claude Code on this computer. It counts against your Claude plan’s own limits. The numbers a day are for " + sys.Here + " alone: each of your computers counts its own."}
	any := false
	rows, on := []Row{}, false
	for _, m := range l.Models {
		if m.Place == claudeCode {
			rows, on = append(rows, shares(m.Model, "", m.Shared)), on || m.Shared
		}
	}
	if len(rows) > 0 {
		any = true
		r := Row{Kind: "words", Title: "In your cards", Right: chosen(rows), Inside: rows}
		if on {
			limit := daily("Answers", "daily", l.Used, l.Daily)
			if l.Full {
				limit.Note, limit.Warn = "Your plan’s limit is reached for today", true
			}
			r.Inside = append(r.Inside, limit)
		}
		p.Rows = append(p.Rows, r)
	}
	if l.Agent != nil && l.MayAgent {
		any, on = true, false
		rows = []Row{}
		for _, m := range l.Agent.Models {
			rows, on = append(rows, Row{Kind: "tick", Title: m.Name, Checked: m.On, Do: "agent " + other(m.On) + " " + m.ID}), on || m.On
		}
		r := Row{Kind: "words", Title: chatsRow, Right: chosen(rows), Inside: rows}
		if on {
			r.Inside = append(r.Inside, daily("Answers in chats", "agentday chats", l.Agent.UsedChats, l.Agent.Chats), daily("Answers about a board", "agentday looks", l.Agent.UsedLooks, l.Agent.Looks),
				Row{Kind: "words", Title: "Routines", Note: "One you turn on in Hetu starts Claude Code here by itself, at the times you set there. Each run is one of the answers in chats."})
		}
		p.Rows = append(p.Rows, r)
	}
	if !any {
		return nil
	}
	return []Part{p}
}

// chosen names what is ticked.
func chosen(rows []Row) string {
	all := []string{}
	for _, r := range rows {
		if r.Checked {
			all = append(all, strings.TrimPrefix(r.Title, "Claude "))
		}
	}
	if len(all) == 0 {
		return "off"
	}
	return strings.Join(all, ", ")
}

func pictures(l List) []Part {
	p := Part{Title: "Pictures", Tip: "If a cloud service or another server is on in Draw Things, what your boards ask goes there."}
	any := false
	for _, m := range l.Models {
		if !m.Makes {
			continue
		}
		any = any || m.Shared
		r := shares(m.Model, "", m.Shared)
		i := slices.IndexFunc(l.Painters, func(x Painter) bool { return x.Name == m.Model })
		switch {
		case i >= 0 && m.On:
			r.Right = "Graphics card"
			r.Note = fmt.Sprintf("%s. Joins up to %d", l.Painters[i].About, m.Joins)
		case i >= 0:
			r.Note, r.Warn = l.Painters[i].Why, true
		case m.Why != "":
			r.Note, r.Warn = m.Why, true
		case !m.On:
			r.Note, r.Warn = "Open it, with its API Server on and a model chosen", true
		case m.Joins == 0:
			r.Note = "Takes one picture. To join several, set its API Server to gRPC"
		default:
			r.Note = fmt.Sprintf("Joins up to %d pictures", m.Joins)
		}
		p.Rows = append(p.Rows, r)
		if len(m.Brushes) > 1 {
			c := Row{Kind: "choice", Title: "Joins them with"}
			for _, b := range m.Brushes {
				c.Choices = append(c.Choices, Row{Title: b.Name, Checked: b.File == m.Brush, Do: "draw " + b.File})
			}
			p.Rows = append(p.Rows, c)
		}
	}
	for _, x := range l.Painters {
		if x.Why != "" && !slices.ContainsFunc(l.Models, func(m Model) bool { return m.Makes && m.Model == x.Name }) {
			p.Rows = append(p.Rows, Row{Kind: "words", Title: x.Name, Right: "Graphics card", Note: x.Why})
		}
	}
	if any {
		p.Rows = append(p.Rows, daily("Pictures", "pictures", l.Made, l.Pictures))
	}
	if len(p.Rows) == 0 {
		return nil
	}
	return []Part{p}
}

func google(now State, l List, running bool) []Part {
	g := l.Google
	if g == nil {
		return nil
	}
	p := Part{Title: "Google", Tip: "For when Google refuses your Hetu’s server because of where it is. It’s paid with the key you saved in Hetu.", Rows: []Row{tick("Ask Google through this computer", "google", g.On)}}
	if !g.On {
		return []Part{p}
	}
	code := words("Its code", g.Code)
	switch {
	case g.Code == "":
		code = Row{Kind: "words", Title: "Its code can’t be read", Note: "Switch it off and on again", Warn: true}
	case now.Agreed:
		code.Note = "Allowed in Hetu’s Settings"
	case running && now.State == "connected":
		code.Note, code.Warn = "Compare it in Hetu’s Settings, under API keys, Google Gemini", true
	}
	p.Rows = append(p.Rows, code, daily("Pictures", "googleday pictures", g.MadePictures, g.Pictures),
		daily("Texts", "googleday texts", g.MadeTexts, g.Texts), daily("Clips", "googleday clips", g.MadeClips, g.Clips))
	return []Part{p}
}
