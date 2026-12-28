package main

import (
	"path/filepath"
	"strings"
	"time"
)

// A program that was quit ends its file here, once the last save is in Hetu. Before this, a file stayed open for a day, or until
// someone pressed Stop Sending Its Saves.

var quitFor = 10 * time.Second // a variable for the tests alone: how long a program has to be gone

// Running gives the commands of this person's programs, one in a line. No other command is started for it than macOS's own ps.
func (mac) Running() (string, error) { return tool("/bin/ps", "-xww", "-o", "command=") }

// runs: whether the program that got this file is among them. Blender is started once for each file and has its path in its command. The
// others get files from macOS, so all that can be seen is whether they run at all.
func runs(p Program, dir, all string) bool {
	for line := range strings.Lines(all) {
		if len(p.args) > 0 && strings.Contains(line, "/"+dir+"/") || len(p.args) == 0 && strings.HasPrefix(line, filepath.Join(p.App, "Contents", "MacOS")+"/") {
			return true
		}
	}
	return false
}

// closed ends the files whose program was quit. Only one that was seen running can have been quit: when ps can't be read, or doesn't show
// what is expected, a file stays open, because a save that no longer goes back is worse than a row too many in the menu.
func (o *opener) closed(open []*openFile) {
	o.mu.Lock()
	mine := 0
	for _, x := range open {
		if x.Ended.IsZero() && x.Stamp != "" {
			mine++
		}
	}
	early := time.Since(o.looked) < quitFor/4
	o.mu.Unlock()
	if mine == 0 || early {
		return
	}
	all, err := here.Running()
	o.looked = time.Now() // only watch comes here
	if err != nil || strings.TrimSpace(all) == "" {
		return
	}
	for _, x := range open {
		p, known := programOf(x.Program)
		if !known || !p.Back {
			continue
		}
		on := runs(p, x.Dir, all)
		o.mu.Lock()
		if on {
			if x.gone = (time.Time{}); !x.Ran {
				x.Ran = true
				_ = o.keep()
			}
		} else if x.gone.IsZero() {
			x.gone = time.Now()
		}
		over := x.Ran && !on && x.Ended.IsZero() && time.Since(x.gone) >= quitFor
		why := x.Note
		o.mu.Unlock()
		if over && o.dealtWith(x) {
			o.finish(x.Job, why, true)
		}
	}
}

// dealtWith: whether the file, as it is now, went to Hetu or was refused. A save that still waits for Hetu keeps the job open.
func (o *opener) dealtWith(x *openFile) bool {
	f, info, err := o.own(x, x.Name)
	if err != nil {
		return false
	}
	defer f.Close()
	o.mu.Lock()
	defer o.mu.Unlock()
	return stampOf(info) == x.Stamp
}
