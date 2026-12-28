package front

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestReport(t *testing.T) {
	home, _ := os.UserHomeDir()
	r := Report{Title: "Not updated", From: "0.15.25", To: "0.15.26", Place: filepath.Join(home, "Programs", "Hetu-Client.exe"), System: "Windows 10.0.26100", When: time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC)}
	r.Err = &Trouble{Step: "Put the new version in place", Words: "Windows didn’t let it in.", Next: "Try again.", Cause: &os.LinkError{Op: "rename", Old: home, New: home, Err: syscall.EACCES}}
	q := r.Ask("Quit")
	if q.Why != "Windows didn’t let it in.\n\nTry again." || len(q.Yes) != 2 || q.Yes[0].Title != "Copy Details" {
		t.Error(q)
	}
	text := r.Details()
	for _, want := range []string{"Version: 0.15.25 to 0.15.26\n", "Step: Put the new", "ermission denied (13)", "Place: ~", "System: Windows 10", "Time: 2026-12-27 12:00:00"} {
		if !strings.Contains(text, want) {
			t.Error("no", want, "in", text)
		}
	}
	if strings.Contains(text, home) {
		t.Error("the person's folder is in", text)
	}
	r.Err = errors.New("Odd\nrm -rf\u202e")
	for _, l := range strings.Split(r.Details(), "\n") {
		if name, _, ok := strings.Cut(l, ": "); !ok || strings.Contains(name, "rm") {
			t.Error("a line of its own:", l)
		}
	}
}

func TestUpdated(t *testing.T) {
	sys := System{Here: "this PC"}
	paired, on := List{Paired: true}, State{State: "connected"}
	for _, x := range []struct{ was, title, facts string }{
		{"", "Hetu Client is installed", "Version 0.15.25, Now Connected to Hetu"},
		{"0.15.21", "Hetu Client is updated", "Version 0.15.25, Before 0.15.21, Now Connected to Hetu"},
		{"0.15.25", "Hetu Client is installed again", "Version 0.15.25, Now Connected to Hetu"},
		{"0.16.0", "The older Hetu Client is back", "Version 0.15.25, Before 0.16.0, Now Connected to Hetu"},
	} {
		q := updated(x.was, "0.15.25", on, paired, true, sys)
		facts := []string{}
		for _, f := range q.Facts {
			facts = append(facts, f.Name+" "+f.Is)
		}
		if q.Title != x.title || strings.Join(facts, ", ") != x.facts || len(q.Yes) > 0 {
			t.Error(q)
		}
	}
}
