package win

import (
	"bytes"
	"crypto/sha256"
	"debug/pe"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"hetu-client-front"
)

// updater puts a newer app in the place of this one, after someone pressed Update. The service fetched the file and checked who signed it
// (../../client-go/update.go). Nothing here is given a file that wasn't checked, and nothing here runs a shell.
//
// Windows doesn't let go of a program that runs, but it can be renamed. So the old one steps aside under another name, and the new one takes that
// name away once it runs (settled). If that doesn't happen, the old one goes back. Both are one rename of the same file, so only one can win.
//
// It's written without Windows' own calls, so that its tests run anywhere.
type updater struct {
	app   string                              // where the app is installed
	open  func(file string) (*os.File, error) // so that nobody else can write to it meanwhile
	start func(paused bool) (*started, error)

	wait  time.Duration // for the new app to say it runs
	after time.Duration // the same, once what was started has ended
	retry time.Duration // for a virus scanner to let go of a file
}

// started is the new app, for as long as nobody knows whether it runs well.
type started struct {
	ended <-chan struct{}
	code  func() int // what it ended with, once it has
	end   func()     // with all that it started
	letGo func()     // it runs well
}

// notStarted: the new version was in its place and didn't run there, so the old one is back.
type notStarted struct{ error }

func (n notStarted) Unwrap() error { return n.error }

// no is what goes wrong at a step, in words, with the system's error.
func no(step, words, next string, cause error) error {
	return &front.Trouble{Step: step, Words: words, Next: next, Cause: cause}
}

const (
	aside    = ".old"  // the app before, until the new one runs
	finished = ".done" // and after that. It can be deleted once nothing runs it
	failed   = ".bad"  // a new one that didn't start
	coming   = "update-"

	came = "--app-from=" // to a new app: the version it replaces

	untouched = " Nothing was changed."
	scanner   = "It’s often a virus scanner that holds the file for a moment. Wait a few minutes and try again."

	getReady, putIn, starting = "Get the new version ready", "Put the new version in place", "Start the new version"
)

// folder is a new one for the download, beside the app: so the file is moved into place and never copied.
func (u updater) folder() (string, error) {
	home := filepath.Dir(u.app)
	if err := plain(home); err != nil {
		return "", err
	}
	at, err := os.MkdirTemp(home, coming)
	if err != nil {
		return "", err
	}
	return at, plain(at)
}

// plain: a folder that is really there, and no link or junction to another place.
func plain(folder string) error {
	is, err := os.Lstat(folder)
	if err == nil && !is.IsDir() || err == nil && is.Mode()&(fs.ModeSymlink|fs.ModeIrregular) != 0 {
		return errors.New("it’s a link to another folder")
	}
	return err
}

// expected looks at the file once more, through the handle that keeps others from writing to it.
func expected(f *os.File, v newVersion) error {
	sum := sha256.New()
	if _, err := io.Copy(sum, f); err != nil {
		return no(getReady, "The new version couldn’t be read."+untouched, scanner, err)
	}
	if hex.EncodeToString(sum.Sum(nil)) != v.SHA256 || versionIn(f) != v.Version {
		return no(getReady, "The new version isn’t what it should be, so it wasn’t used."+untouched, "Get it again in Hetu’s Settings.", nil)
	}
	return nil
}

// versionIn reads a program's own version entry, or gives nothing. stamp.js writes it.
func versionIn(program io.ReaderAt) string {
	f, err := pe.NewFile(program)
	if err != nil {
		return ""
	}
	s := f.Section(".rsrc")
	if s == nil {
		return ""
	}
	b, err := s.Data()
	_, after, ok := bytes.Cut(b, []byte{0xbd, 0x04, 0xef, 0xfe, 0, 0, 1, 0})
	if err != nil || !ok || len(after) < 8 {
		return ""
	}
	n := func(at int) uint16 { return binary.LittleEndian.Uint16(after[at:]) }
	return fmt.Sprintf("%d.%d.%d", n(2), n(0), n(6))
}

var aVersion = regexp.MustCompile(`^[0-9]{1,5}(\.[0-9]{1,5}){2}$`)

func isVersion(s string) bool { return aVersion.MatchString(s) }

// cameFrom is the version that a new app was told it replaces, or nothing.
func cameFrom(args []string) string {
	for _, x := range args {
		if v, ok := strings.CutPrefix(x, came); ok && isVersion(v) {
			return v
		}
	}
	return ""
}

// settled is for an app that runs well: what was before it isn't needed any more.
func (u updater) settled() {
	u.tidy()
	if os.Rename(u.app+aside, u.app+finished) == nil {
		_ = os.Remove(u.app + finished) // not while the old one still runs. Then the next start does it
	}
}

// tidy deletes what earlier updates left, and nothing that a later step may need.
func (u updater) tidy() {
	_, _ = os.Remove(u.app+finished), os.Remove(u.app+failed)
	left, _ := filepath.Glob(filepath.Join(filepath.Dir(u.app), coming+"*"))
	for _, x := range left {
		_ = os.RemoveAll(x)
	}
}

// install gives the app's place to the file, if it's v, and starts it: paused, if this one was. After nil, the old one has to quit, if it runs.
func (u updater) install(file string, v newVersion, paused bool) error {
	held, err := u.open(file)
	if err != nil {
		return no(getReady, "The new version couldn’t be read."+untouched, scanner, err)
	}
	defer held.Close() // until the new one runs, or doesn't
	if err := expected(held, v); err != nil {
		return err
	}
	before := u.app + aside
	if err := u.move(before, u.app+finished); err != nil && !errors.Is(err, fs.ErrNotExist) { // from a try that broke off
		return no(getReady, "What an earlier update left couldn’t be moved away."+untouched, scanner, err)
	}
	first := false // nothing was installed. An empty file stands for it, as the new one tells by taking that away
	if err := u.move(u.app, before); errors.Is(err, fs.ErrNotExist) {
		first = true
		err = os.WriteFile(before, nil, 0o600)
		if err != nil {
			return no(putIn, "Windows didn’t let the app be installed.", scanner, err)
		}
	} else if err != nil {
		return no(putIn, "Windows didn’t let the app be replaced."+untouched, scanner, err)
	}
	back := func() error {
		if first {
			return os.Remove(before)
		}
		return u.move(before, u.app)
	}
	// Nothing may come between these two: without the first name the app doesn't open. Installing by hand puts that right.
	if err := u.move(file, u.app); err != nil {
		if worse := back(); worse != nil {
			return u.lost(worse)
		}
		return no(putIn, "Windows didn’t let the new version in."+untouched, scanner, err)
	}
	now, why := u.start(paused)
	if why == nil && u.runs(now, before) {
		now.letGo()
		return nil
	}
	if err := u.move(u.app, u.app+failed); err != nil && !errors.Is(err, fs.ErrNotExist) { // gone: a virus scanner took it
		return u.lost(err)
	}
	if err := back(); errors.Is(err, fs.ErrNotExist) && now != nil {
		now.letGo()
		return u.move(u.app+failed, u.app) // it did start, just now
	} else if err != nil {
		return u.lost(err)
	}
	if now != nil {
		why = now.how(u.wait)
		now.end()
	}
	_ = held.Close()
	_ = os.Remove(u.app + failed)
	words := "The new version didn’t start, so the old one is back."
	if first {
		words = "Hetu Client didn’t start, so it was taken away again."
	}
	return no(starting, words, "Try again in a few minutes. If Windows stopped it, Windows Security says so under Protection history.", notStarted{why})
}

// how says what a new app did that didn't come to run well.
func (s *started) how(wait time.Duration) error {
	select {
	case <-s.ended:
		if s.code != nil {
			return fmt.Errorf("it ended by itself, with code %d", s.code())
		}
		return errors.New("it ended by itself")
	default:
		return fmt.Errorf("it didn’t say that it runs, in %.0f seconds", wait.Seconds())
	}
}

// runs waits for the new app to take the old one's name away.
func (u updater) runs(now *started, before string) bool {
	ended, until := now.ended, time.Now().Add(u.wait)
	for time.Now().Before(until) {
		if _, err := os.Lstat(before); errors.Is(err, fs.ErrNotExist) {
			return true
		}
		select {
		case <-ended: // someone may have opened the app meanwhile. Then that one is it, and this one left it alone
			ended = nil
			if soon := time.Now().Add(u.after); soon.Before(until) {
				until = soon
			}
		case <-time.After(100 * time.Millisecond):
		}
	}
	return false
}

// move renames a file. A virus scanner may hold a new one for a moment.
func (u updater) move(from, to string) error {
	for until := time.Now().Add(u.retry); ; time.Sleep(100 * time.Millisecond) {
		err := os.Rename(from, to)
		if err == nil || errors.Is(err, fs.ErrNotExist) || time.Now().After(until) {
			return err
		}
	}
}

func (u updater) lost(err error) error {
	return no(putIn, "The new version isn’t in place, and the old one couldn’t be put back. Your pairing and settings are still there.", "Get Hetu Client again in Hetu’s Settings, and open it.", err)
}

// newVersion is what the signed text says: see Update in ../../client-go/update.go.
type newVersion struct {
	Version, Day string
	Size         int64
	SHA256       string // known once it was fetched
}

func (v newVersion) about() string {
	day := v.Day
	if t, err := time.Parse(time.DateOnly, v.Day); err == nil {
		day = t.Format("January 2, 2006")
	}
	return fmt.Sprintf("Signed on %s, %d MB. Hetu Client closes and opens again by itself. Your pairing and settings stay as they are, and anything new starts switched off.", day, (v.Size+999_999)/1_000_000)
}
