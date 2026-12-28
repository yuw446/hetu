package front

import (
	"errors"
	"path/filepath"
)

// Boards that live on this computer alone, without an account: ../client-go/own.go. The app runs the program that opens them (../home, with --mine).

// Mine is what the service says of them.
type Mine struct {
	On, Here bool   // someone chose to use this computer that way; there are boards
	Home     string // where
	Models   []struct {
		Model string
		On    bool // these boards may use it. No Hetu gets it by that
	}
}

// Boards is the program that opens them, as the app runs it. An address it gives opens once.
type Boards interface {
	Open(home string) (at string, err error)
	Take(home, file string) (at string, err error) // takes in a board file, and opens on it
	Stop()                                         // and waits until it has ended
}

const (
	aboutMine = "Boards stay here, without an account. "
	aboutNews = "Once a day the app asks hetu.faye.run for its newest version. It sends nothing about this computer, but that server sees its internet address."
)

// alone: the service runs, and for these boards only.
func alone(now State) bool { return now.State == "alone" }

// left: its Hetu removed this computer. The boards that live here go on.
func left(now State, l List) bool { return l.Paired && (now.State == "removed" || alone(now)) }

// hereOnly: Open Hetu means the boards on this computer.
func hereOnly(now State, l List) bool { return l.Mine.On && (!l.Paired || alone(now)) }

// useHere is how to begin with them.
func useHere(title string, sys System) Row {
	if !sys.Offline {
		return Row{Kind: "words", Title: title, Icon: "laptop", Note: OnlyMac}
	}
	r := button(title, "mine on", "laptop")
	r.Note = aboutMine + aboutNews
	return r
}

// mineModels is the models they may use, which are picked apart from those for a Hetu.
func mineModels(l List) (rows []Row) {
	for _, m := range l.Mine.Models {
		rows = append(rows, shares(m.Model, "mine ", m.On))
	}
	if len(rows) == 0 {
		rows = []Row{{Kind: "words", Title: "None found", Note: "Open Ollama or LM Studio, and its models show up here"}}
	}
	return rows
}

// mineCopies is their rows in Copies.
func mineCopies(l List, sys System) (rows []Row) {
	const without = "Boards without an account"
	if !l.Mine.On && !l.Mine.Here || !sys.Offline {
		return []Row{useHere(without+dots(sys.Offline), sys)}
	}
	if l.Paired { // otherwise the menu opens them
		rows = append(rows, button("Open the boards without an account", "mine open", "window"))
	}
	file := button("Open a board file…", "mine file", "plus")
	file.Note = "It becomes a board without an account"
	return append(rows, file, button("Delete the boards on "+sys.Here+"…", "mine delete", "trash"))
}

func dots(on bool) string {
	if on {
		return "…"
	}
	return ""
}

// mine is a press for them. began: whether something goes on that ends with Said.
func (a *App) mine(do, with string, l List) bool {
	what, model := split(with)
	switch what {
	case "share", "unshare":
		a.say(do, "mine", what, model)
		return true
	}
	if a.Boards == nil {
		return false
	}
	switch what {
	case "on":
		a.run(do, func() error {
			if err := a.Service.Do("mine", "on"); err != nil {
				return err
			}
			l, err := a.Service.Read()
			if err != nil {
				return err
			}
			if now, _, running := a.Service.Look(); !running && (!l.Paired || now.State == "removed") { // a pause stays
				a.Service.Start()
			}
			return a.show(a.Boards.Open(l.Mine.Home))
		})
	case "open":
		a.run(do, func() error { return a.show(a.Boards.Open(l.Mine.Home)) })
	case "file":
		file := a.UI.Pick("Choose a board file", ".json")
		if !filepath.IsAbs(file) {
			return false
		}
		a.run(do, func() error { return a.show(a.Boards.Take(l.Mine.Home, file)) })
	case "delete":
		if !a.UI.Sure("Delete the boards on "+a.System.Here+"?", "Every board without an account goes, with its notes and all versions. They’re only here, so nobody can bring them back.\n\nBoards in your Hetu, and copies of them kept here, stay.", "Cancel", "Delete Them") {
			return false
		}
		a.run(do, func() error {
			a.Boards.Stop()
			if err := a.Service.Do("mine", "delete"); err != nil {
				return err
			}
			l, err := a.Service.Read()
			if now, _, _ := a.Service.Look(); err == nil && (!l.Paired || alone(now)) {
				a.Service.Stop() // nothing is left for it to do
			}
			return err
		})
	default:
		return false
	}
	return true
}

// show opens what the program gave. What it says went wrong may hold words from a file.
func (a *App) show(at string, err error) error {
	if err != nil {
		return errors.New(name(err.Error()))
	}
	a.UI.Main(func() { a.open(at) })
	return nil
}
