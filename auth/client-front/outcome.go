package front

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"syscall"
	"time"
)

// How an update or an installation ended, in a window of its own: that the new version runs, or what went wrong, where, and what to do.

// Trouble is what went wrong. Its parts are the app's own words, a version, a place and the system's error. None of them holds a key.
type Trouble struct {
	Step  string // what was being done: “put the new version in place”
	Words string // what happened, and how things are now
	Next  string // what the person can do, if Words doesn't say so
	Cause error  // the system's own error, if there is one
}

func (t *Trouble) Error() string { return t.Words }
func (t *Trouble) Unwrap() error { return t.Cause }

// NotNow is a reason to wait, and nothing went wrong.
type NotNow struct{ Words string }

func (n NotNow) Error() string { return n.Words }

// Report is a Trouble with what was wanted, for the window and to copy.
type Report struct {
	Title    string // “Not updated”
	From, To string // versions. From is empty when there was none, and To until it's known
	Place    string // where the app is installed
	System   string // the system's name and version
	When     time.Time
	Err      error
}

func (r Report) trouble() Trouble {
	if t := (*Trouble)(nil); errors.As(r.Err, &t) {
		return *t
	}
	return Trouble{Step: "Find the update", Words: r.Err.Error()}
}

func (r Report) versions() string {
	switch {
	case r.From != "" && r.To != "":
		return r.From + " to " + r.To
	case r.To != "":
		return r.To
	}
	return r.From
}

// facts are the lines of both the window and the copy.
func (r Report) facts() []Fact {
	t := r.trouble()
	all := []Fact{{Name: "Step", Is: t.Step}, {Name: "Error", Is: cause(t.Cause)}, {Name: "Version", Is: r.versions()}, {Name: "Place", Is: short(r.Place)}}
	kept := all[:0]
	for _, f := range all {
		if f.Is = strings.TrimSpace(clean(f.Is)); f.Is != "" {
			kept = append(kept, f)
		}
	}
	return kept
}

// Ask is the window. Its first yes copies the details, and what's in more comes after that.
func (r Report) Ask(more ...string) Ask {
	t := r.trouble()
	q := Ask{From: "Hetu Client", Title: r.Title, Why: strings.TrimSpace(t.Words + "\n\n" + t.Next), Facts: r.facts(), No: "Close", Yes: []Yes{{Title: "Copy Details", Icon: "copy"}}}
	for _, m := range more {
		q.Yes = append(q.Yes, Yes{Title: m})
	}
	return q
}

// Details is the same as a text, to send to whoever helps. Every line begins with a name and a colon, so none of them is a command.
func (r Report) Details() string {
	all := []string{"Hetu Client: " + r.Title}
	for _, f := range append(r.facts(), Fact{Name: "What it said", Is: r.trouble().Words}, Fact{Name: "System", Is: r.System}, Fact{Name: "Time", Is: r.When.Format("2006-01-02 15:04:05 -07:00")}) {
		all = append(all, f.Name+": "+clean(f.Is))
	}
	return strings.Join(all, "\n")
}

// cause is the system's error with its number, and without the paths Go puts before it.
func cause(err error) string {
	if err == nil {
		return ""
	}
	if n := syscall.Errno(0); errors.As(err, &n) {
		return fmt.Sprintf("%s (%d)", strings.TrimSuffix(n.Error(), "."), n)
	}
	return short(strings.TrimSuffix(err.Error(), "."))
}

// short writes a place without the person's name in it.
func short(words string) string {
	home, err := os.UserHomeDir()
	if err != nil || len(home) < 4 {
		return words
	}
	return strings.ReplaceAll(words, home, "~")
}

// Updated says that the version that was just put in place runs. was is the one before it, or nothing. It waits a moment for the line to Hetu, so
// that it can say how that is too. show is for the main goroutine.
func (a *App) Updated(was, version string, paused bool, show func(Ask)) {
	go func() {
		wait := a.Service.Refresh().Paired && !paused
		for until := time.Now().Add(settles); wait && time.Now().Before(until); time.Sleep(100 * time.Millisecond) {
			now, _, running := a.Service.Look()
			wait = !running || now.State == "connecting"
		}
		a.UI.Main(func() {
			now, list, running := a.Service.Look()
			show(updated(was, version, now, list, running, a.System))
		})
	}()
}

const settles = 8 * time.Second

func updated(was, version string, now State, l List, running bool, sys System) Ask {
	q := Ask{From: "Hetu Client", Title: "Hetu Client is updated", Why: "The new version runs on " + sys.Here + ". Your pairing and settings are as they were.", No: "Close"}
	q.Facts = []Fact{{Name: "Version", Is: version}}
	switch {
	case was == "":
		q.Title, q.Why = "Hetu Client is installed", "It runs on "+sys.Here+". You find it by the clock, maybe behind the small arrow there."
	case was == version:
		q.Title = "Hetu Client is installed again"
		q.Why = strings.Replace(q.Why, "The new version", "It", 1)
	case Older(version, was):
		q.Title, q.Why = "The older Hetu Client is back", strings.Replace(q.Why, "The new version", "It", 1)
		fallthrough
	default:
		q.Facts = append(q.Facts, Fact{Name: "Before", Is: was})
	}
	_, how := status(now, l, running)
	q.Facts = append(q.Facts, Fact{Name: "Now", Is: how})
	return q
}
