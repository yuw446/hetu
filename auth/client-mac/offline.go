package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sync"
	"time"
)

// Offline is the program that opens the boards kept on this Mac: a small Hetu of its own, which only this Mac can reach. It runs from the
// first time someone opens it until the app quits, or until boards aren't kept here any more. A second one, with --mine, opens the boards
// that live here without an account.
type Offline struct {
	node, program string
	args          []string // after the folder

	mu  sync.Mutex
	in  io.WriteCloser // nil while it isn't running
	out chan answer    // what it says; closed once it has ended and its line is gone
	cmd *exec.Cmd
	n   int // the last file it was given
}

// answer is a line of its: an address that opens once, or what went wrong. N is the number of the file it's about, 0 for "open".
type answer struct {
	N           int
	Open, Error string
}

const (
	patience = 30 * time.Second
	toTakeIn = 2 * time.Minute // a file, which may be large
	farewell = 3 * time.Second // to end by itself, before it's made to
)

var onThisMac = regexp.MustCompile(`^http://127\.0\.0\.1:[0-9]{1,5}(/[!-~]*)?$`)

// Here: whether this app came with it.
func (o *Offline) Here() bool {
	for _, file := range []string{o.node, o.program} {
		if _, err := os.Stat(file); err != nil {
			return false
		}
	}
	return true
}

var errClosed = errors.New("The boards on this Mac didn’t open. Try again, or quit Hetu Client and open it again.")

// Open gives the address to open in the browser. It works once, so there's a new one each time.
func (o *Offline) Open(home string) (string, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	for range 2 { // it may have ended since the last time
		if err := o.tell(home, "open"); err != nil {
			return "", err
		}
		if got, ok := o.hear(0, patience); ok && onThisMac.MatchString(got.Open) {
			return got.Open, nil
		}
		o.end()
	}
	return "", errClosed
}

// Take gives it a board file, and gives the address that opens on that board. The file is never given twice: it could have come in the first time.
func (o *Offline) Take(home, file string) (string, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.n++
	ask, err := json.Marshal(map[string]any{"n": o.n, "file": file})
	if err != nil {
		return "", err
	}
	if err := o.tell(home, string(ask)); err != nil {
		return "", err
	}
	got, ok := o.hear(o.n, toTakeIn)
	switch {
	case ok && got.Error != "":
		return "", errors.New(got.Error)
	case ok && onThisMac.MatchString(got.Open):
		return got.Open, nil
	}
	o.end()
	return "", errors.New("It isn’t clear whether that file came in. Open your boards and look for it before you try again.")
}

// tell writes a line to it, and starts it first if it isn't running.
func (o *Offline) tell(home, line string) error {
	for range 2 {
		if o.in == nil {
			if err := o.start(home); err != nil {
				return err
			}
		}
		if _, err := io.WriteString(o.in, line+"\n"); err == nil {
			return nil
		}
		o.end()
	}
	return errClosed
}

// hear waits for the answer with that number.
func (o *Offline) hear(n int, most time.Duration) (answer, bool) {
	late := time.After(most)
	for {
		select {
		case got, ok := <-o.out:
			if !ok || got.N == n {
				return got, ok
			}
		case <-late:
			return answer{}, false
		}
	}
}

func (o *Offline) start(home string) error {
	c := exec.Command(o.node, append([]string{o.program, home}, o.args...)...)
	in, err := c.StdinPipe()
	if err != nil {
		return err
	}
	out, err := c.StdoutPipe()
	if err != nil {
		return err
	}
	if err := c.Start(); err != nil {
		return err
	}
	at := make(chan answer, 1)
	o.in, o.out, o.cmd = in, at, c
	go func() {
		for lines := bufio.NewScanner(out); lines.Scan(); {
			var l answer
			if json.Unmarshal(lines.Bytes(), &l) == nil && (l.Open != "" || l.Error != "") {
				select {
				case at <- l:
				default: // nobody waits for it any more
				}
			}
		}
		_ = c.Wait()
		noLine(home)
		close(at)
	}()
	return nil
}

// noLine takes away the file that tells the service where the program is. One that crashed leaves it behind, and the service would offer
// this Mac's models to whatever gets that port next.
func noLine(home string) {
	if home != "" {
		_ = os.Remove(filepath.Join(home, "line.json"))
	}
}

// end waits until it's over, so an old one never takes away the line of the next.
func (o *Offline) end() {
	if o.in == nil {
		return
	}
	_ = o.in.Close()
	o.in = nil
	late := time.AfterFunc(farewell, func() { _ = o.cmd.Process.Kill() })
	defer late.Stop()
	for range o.out { // until it's closed
	}
}

// Stop ends it: it stops by itself when its input closes.
func (o *Offline) Stop() {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.end()
}
