package main

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"hetu-client-front"
)

// Update puts a newer app in the place of this one, after someone pressed Update. The service fetches the file and checks who signed it
// (../client-go/update.go). Nothing here is given a file that wasn't checked, and nothing here runs a shell.
//
// The old app is only moved aside. The new one deletes it once it runs (Settled); if that doesn't happen, the old one goes back.
type Updater struct {
	app    string // this app, such as /Applications/Hetu Client.app
	run    func(name string, args ...string) (string, error)
	unpack func(image, name, to string) error

	wait time.Duration // for the new app to say it runs
}

// NewVersion is what the signed text says: see Update in ../client-go/update.go.
type NewVersion struct {
	Version, Day string
	Size         int64
}

func (v NewVersion) about() string {
	day := v.Day
	if t, err := time.Parse(time.DateOnly, v.Day); err == nil {
		day = t.Format("January 2, 2006")
	}
	return fmt.Sprintf("Signed on %s, %d MB. Hetu Client closes and opens again by itself. Your pairing, settings and kept boards stay as they are, and anything new starts switched off. Boards you have open offline need opening again.", day, (v.Size+999_999)/1_000_000)
}

// onlyHere: what is lost when boards aren't kept here any more, in words, or nothing.
func onlyHere(list front.List) string {
	what := "a board"
	if list.Unsent == 0 {
		return ""
	} else if list.Unsent > 1 {
		what = fmt.Sprintf("%d boards", list.Unsent)
	}
	return "You changed " + what + " offline, and Hetu doesn’t have those changes yet. They’re deleted with the copies. To keep them, press Cancel and wait until this Mac is online. Boards you had open offline need opening again."
}

const (
	appName = "Hetu Client.app"
	appID   = "run.faye.hetu.client"
	aside   = ".Hetu Client before the update.app"
	coming  = ".Hetu Client new.app"

	finished = ".Hetu Client to delete.app"

	stayPaused = "--paused" // to a new app, from one that was
)

// byHand: the app can't be replaced from here, and why. The checked file can still be opened for the person to drag it over.
type byHand struct{ *front.Trouble }

func hand(step, why string, cause error) error {
	return byHand{&front.Trouble{Step: step, Words: why, Cause: cause}}
}

func (b byHand) Unwrap() error { return b.Trouble }

func no(step, words, next string, cause error) error {
	return &front.Trouble{Step: step, Words: words, Next: next, Cause: cause}
}

const getReady, putIn, starting = "Get the new version ready", "Put the new version in place", "Start the new version"

const untouched = " Nothing was changed: the version you had still runs."

func newUpdater(executable string) *Updater {
	return &Updater{app: filepath.Join(filepath.Dir(executable), "..", ".."), run: command, unpack: unpack, wait: 2 * time.Minute} // macOS looks a new app over before its first start
}

func command(name string, args ...string) (string, error) {
	b, err := exec.Command(name, args...).CombinedOutput()
	if text := strings.TrimSpace(string(b)); err != nil && text != "" {
		return text, fmt.Errorf("%w: %s", err, text)
	}
	return strings.TrimSpace(string(b)), err
}

func (u *Updater) beside(name string) string { return filepath.Join(filepath.Dir(u.app), name) }

// Settled is for an app that runs well: what was before it isn't needed any more. It says whether this one was only just put in its place, and the
// version of the one before, if that can be read.
func (u *Updater) Settled() (was string, fresh bool) {
	done := u.beside(finished)
	_ = os.RemoveAll(done)
	if _, err := os.Lstat(u.beside(aside)); err != nil {
		return "", false
	}
	was = u.version(u.beside(aside))
	if fresh = os.Rename(u.beside(aside), done) == nil; fresh { // at once, so it's either whole or gone for an app that waits to put it back
		_ = os.RemoveAll(done)
	}
	return was, fresh
}

// version is what an app says of itself, or nothing.
func (u *Updater) version(app string) string {
	v, err := u.run("/usr/bin/plutil", "-extract", "CFBundleShortVersionString", "raw", "-o", "-", filepath.Join(app, "Contents", "Info.plist"))
	if err != nil {
		return ""
	}
	return v
}

// Install replaces the app with the one in the image, and starts it: paused, if this one was. After nil, this app has to quit.
func (u *Updater) Install(image, version string, wasPaused bool) error {
	if filepath.Base(u.app) != appName || strings.Contains(u.app, "/AppTranslocation/") {
		return hand(getReady, "The app has another name, or macOS runs it from a place of its own.", nil)
	}
	fresh, before := u.beside(coming), u.beside(aside)
	if err := errors.Join(os.RemoveAll(fresh), os.RemoveAll(before)); err != nil { // from a try that broke off
		return hand(getReady, "What an earlier update left couldn’t be removed.", err)
	}
	if err := os.Mkdir(fresh, 0o755); err != nil {
		return hand(getReady, "macOS doesn’t let the app write in the folder it’s in.", err)
	}
	defer os.RemoveAll(fresh)
	if err := u.unpack(image, appName, fresh); errors.Is(err, syscall.ENOSPC) {
		return no(getReady, "There isn’t enough free space on this Mac for the new version."+untouched, "Make some room and try again.", err)
	} else if err != nil {
		return hand(getReady, "The new version couldn’t be unpacked.", err)
	}
	if err := u.expected(fresh, version); err != nil {
		return err
	}
	if err := os.Rename(u.app, before); err != nil {
		return hand(putIn, "macOS didn’t let the app be replaced.", err)
	}
	if err := os.Rename(fresh, u.app); err != nil {
		if back := os.Rename(before, u.app); back != nil {
			return hand(putIn, "macOS didn’t let the new version in, and the old one couldn’t be put back.", back)
		}
		return hand(putIn, "macOS didn’t let the app be replaced.", err)
	}
	start := []string{"-n", u.app}
	if wasPaused {
		start = append(start, "--args", stayPaused)
	}
	_, why := u.run("/usr/bin/open", start...)
	if why == nil {
		why = fmt.Errorf("it didn’t say that it runs, in %.0f seconds", u.wait.Seconds())
		for end := time.Now().Add(u.wait); time.Now().Before(end); time.Sleep(100 * time.Millisecond) {
			if _, err := os.Lstat(before); errors.Is(err, fs.ErrNotExist) {
				return nil // the new one runs
			}
		}
	}
	if err := errors.Join(os.Rename(u.app, fresh), os.Rename(before, u.app)); err != nil {
		if _, gone := os.Lstat(before); errors.Is(gone, fs.ErrNotExist) {
			return os.Rename(fresh, u.app) // it did start, just now
		}
		return no(putIn, "The new version didn’t start, and the old one couldn’t be put back.", "Get Hetu Client again in Hetu’s Settings.", err)
	}
	return no(starting, "The new version didn’t start, so the old one is back.", "Try again in a few minutes, or get the new version in Hetu’s Settings.", why)
}

// expected: whether this is a whole Hetu Client of that version, made of plain files. The signature on the image says whose it is.
func (u *Updater) expected(app, version string) error {
	wrong := no(getReady, "The new version isn’t what it should be, so it wasn’t used."+untouched, "Get it again in Hetu’s Settings.", nil)
	err := filepath.WalkDir(app, func(_ string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && !d.Type().IsRegular() {
			err = wrong
		}
		return err
	})
	if err != nil {
		return wrong
	}
	info := filepath.Join(app, "Contents", "Info.plist")
	for key, want := range map[string]string{"CFBundleIdentifier": appID, "CFBundleShortVersionString": version} {
		if got, err := u.run("/usr/bin/plutil", "-extract", key, "raw", "-o", "-", info); err != nil || got != want {
			return wrong
		}
	}
	if _, err := u.run("/usr/bin/codesign", "--verify", "--deep", "--strict", app); err != nil {
		return wrong
	}
	return nil
}
