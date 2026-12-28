package win

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"hetu-client-front"
)

// fresh is a new version: the app's resources, with a version in them.
var fresh, next = func() (string, newVersion) {
	b, err := os.ReadFile("rsrc_windows_amd64.syso")
	mark := bytes.Index(b, []byte{0xbd, 0x04, 0xef, 0xfe, 0, 0, 1, 0})
	if err != nil || mark < 0 {
		panic("the resources have no version entry")
	}
	copy(b[mark+8:], []byte{15, 0, 0, 0, 0, 0, 24, 0})
	sum := sha256.Sum256(b)
	return string(b), newVersion{Version: "0.15.24", SHA256: hex.EncodeToString(sum[:])}
}()

func TestOnlyTheSignedFileIsStarted(t *testing.T) {
	older, other, none := next, next, next
	older.Version, other.SHA256, none.SHA256 = "0.15.25", strings.Repeat("0", 64), ""
	for _, v := range []newVersion{older, other, none} {
		p := newPC(t, func(*pc, chan struct{}) error { t.Error("started"); return nil })
		if err := p.install(p.download(), v, false); err == nil || !strings.Contains(err.Error(), "Nothing was changed") || p.has("") != "old" || p.has(aside) != "" {
			t.Error(err, p.left())
		}
	}
	if got := versionIn(strings.NewReader("no program")); got != "" {
		t.Error(got)
	}
}

func TestNoLinkForAFolder(t *testing.T) {
	p := newPC(t, nil)
	link := filepath.Join(t.TempDir(), "link")
	if err := os.Symlink(filepath.Dir(p.app), link); err != nil {
		t.Skip(err)
	}
	p.app = filepath.Join(link, "Hetu-Client.exe")
	if at, err := p.folder(); err == nil {
		t.Error("made", at)
	}
}

// pc is a programs folder with the app in it, and a new one that starts well or doesn't.
type pc struct {
	updater
	t      *testing.T
	paused bool
	killed bool
	starts func(ended chan struct{}) error
}

func newPC(t *testing.T, starts func(p *pc, ended chan struct{}) error) *pc {
	p := &pc{t: t}
	p.updater = updater{app: filepath.Join(t.TempDir(), "Hetu Client", "Hetu-Client.exe"), wait: 5 * time.Second, after: 200 * time.Millisecond, retry: 200 * time.Millisecond}
	p.open = openToRead
	p.start = func(paused bool) (*started, error) {
		if p.has("") != fresh || p.has(aside) != "old" {
			t.Error("started before the new one was in its place")
		}
		p.paused = paused
		ended := make(chan struct{})
		if err := starts(p, ended); err != nil {
			return nil, err
		}
		return &started{ended: ended, letGo: func() {}, end: func() { p.killed = true }}, nil
	}
	p.put("", "old")
	return p
}

func (p *pc) put(end, text string) {
	p.t.Helper()
	if err := errors.Join(os.MkdirAll(filepath.Dir(p.app), 0o700), os.WriteFile(p.app+end, []byte(text), 0o700)); err != nil {
		p.t.Fatal(err)
	}
}

func (p *pc) has(end string) string { b, _ := os.ReadFile(p.app + end); return string(b) }

func (p *pc) download() string {
	p.t.Helper()
	folder, err := p.folder()
	at := filepath.Join(folder, "Hetu-Client.exe")
	if err = errors.Join(err, os.WriteFile(at, []byte(fresh), 0o600)); err != nil {
		p.t.Fatal(err)
	}
	return at
}

func (p *pc) left() string {
	all, _ := os.ReadDir(filepath.Dir(p.app))
	names := []string{}
	for _, x := range all {
		names = append(names, x.Name())
	}
	return strings.Join(names, " ")
}

func TestNewAppTakesThePlace(t *testing.T) {
	for _, paused := range []bool{false, true} {
		p := newPC(t, func(p *pc, _ chan struct{}) error {
			go func() { time.Sleep(50 * time.Millisecond); p.settled() }()
			return nil
		})
		p.put(aside, "much older") // a try that broke off
		p.put(failed, "bad")
		if err := p.install(p.download(), next, paused); err != nil {
			t.Fatal(err)
		}
		time.Sleep(50 * time.Millisecond)
		if p.has("") != fresh || p.paused != paused || p.killed || p.left() != "Hetu-Client.exe" {
			t.Error(p.has(""), p.paused, p.killed, p.left())
		}
	}
}

func TestOldAppGoesBack(t *testing.T) {
	for why, starts := range map[string]func(p *pc, ended chan struct{}) error{
		"it's blocked":    func(*pc, chan struct{}) error { return errors.New("blocked") },
		"it ends at once": func(_ *pc, ended chan struct{}) error { close(ended); return nil },
		"it hangs":        func(p *pc, _ chan struct{}) error { return nil },
		"a scanner took it": func(p *pc, ended chan struct{}) error {
			close(ended)
			return os.Remove(p.app)
		},
	} {
		p := newPC(t, starts)
		p.wait = 500 * time.Millisecond
		began := time.Now()
		err := p.install(p.download(), next, false)
		if err == nil || !strings.Contains(err.Error(), "the old one is back") || p.has("") != "old" || p.has(aside)+p.has(failed) != "" {
			t.Error(why, err, p.left())
		}
		if why != "it's blocked" && !p.killed {
			t.Error(why, "and what was started goes on")
		}
		if why == "it ends at once" && time.Since(began) > 450*time.Millisecond {
			t.Error("waited for one that had ended")
		}
	}
}

// The new app may say that it runs in the very moment the old one gives up. One of them wins, whole.
func TestOnlyOneWins(t *testing.T) {
	for i := range 40 {
		p := newPC(t, func(p *pc, _ chan struct{}) error {
			go func() { time.Sleep(18*time.Millisecond + time.Duration(i)*100*time.Microsecond); p.settled() }()
			return nil
		})
		p.wait = 20 * time.Millisecond
		err := p.install(p.download(), next, false)
		time.Sleep(10 * time.Millisecond)
		if now := p.has(""); err == nil && (now != fresh || p.killed) || err != nil && (now != "old" || !p.killed) {
			t.Error(err, now, p.killed, p.left())
		}
	}
}

func TestNothingChangesWithoutAFile(t *testing.T) {
	p := newPC(t, func(*pc, chan struct{}) error { t.Error("started"); return nil })
	if err := p.install(filepath.Join(t.TempDir(), "gone.exe"), next, false); err == nil || !strings.Contains(err.Error(), "Nothing was changed") || p.has("") != "old" || p.has(aside) != "" {
		t.Error(err, p.left())
	}
}

func TestWhatIsSaidBeforeAnUpdate(t *testing.T) {
	if got := (newVersion{Version: "0.15.24", Day: "2026-12-27", Size: 20_100_000}).about(); !strings.HasPrefix(got, "Signed on December 27, 2026, 21 MB. ") {
		t.Error(got)
	}
}

// A program that runs can be renamed on Windows, and not deleted. The whole update stands on that.
func TestARunningProgramStepsAside(t *testing.T) {
	if os.Getenv("HETU_TEST_WAITS") != "" {
		time.Sleep(time.Minute)
		return
	}
	me, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(me)
	if err != nil {
		t.Fatal(err)
	}
	p := newPC(t, func(p *pc, _ chan struct{}) error { p.settled(); return nil })
	if err := os.WriteFile(p.app, b, 0o700); err != nil {
		t.Fatal(err)
	}
	c := exec.Command(p.app, "-test.run=TestARunningProgramStepsAside")
	c.Env = append(os.Environ(), "HETU_TEST_WAITS=1")
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	p.start = func(bool) (*started, error) { p.settled(); return &started{letGo: func() {}}, nil }
	if err := p.install(p.download(), next, false); err != nil || p.has("") != fresh {
		t.Error(err, p.left())
	}
	_ = c.Process.Kill()
	_ = c.Wait()
	if p.settled(); p.left() != "Hetu-Client.exe" {
		t.Error("the next start leaves something:", p.left())
	}
}

// The first time nothing is there to step aside, and nothing is left when the app doesn't start.
func TestTheFirstOne(t *testing.T) {
	for _, works := range []bool{true, false} {
		p := newPC(t, nil)
		p.wait = 300 * time.Millisecond
		p.start = func(bool) (*started, error) {
			ended := make(chan struct{})
			if works {
				go p.settled()
			} else {
				close(ended)
			}
			return &started{ended: ended, code: func() int { return 7 }, letGo: func() {}, end: func() {}}, nil
		}
		file := p.download()
		_ = os.Remove(p.app)
		err := p.install(file, next, false)
		time.Sleep(20 * time.Millisecond)
		if works && (err != nil || p.has("") != fresh) || !works && (err == nil || !strings.Contains(err.Error(), "taken away again") || p.has("") != "") || strings.Contains(p.left(), aside) {
			t.Error(works, err, p.left())
		}
		if said := (front.Report{Title: "Not installed", To: "0.15.24", Err: err}); !works && !strings.Contains(said.Details(), "Error: it ended by itself, with code 7") {
			t.Error(said.Details())
		}
	}
}

func TestWhereItCameFrom(t *testing.T) {
	for args, want := range map[string]string{"--app-updated --app-from=0.15.24": "0.15.24", "--app-updated": "", "--app-from=<b>": "", "--app-from=1.2.3.4": ""} {
		if got := cameFrom(strings.Fields(args)); got != want {
			t.Error(args, got)
		}
	}
}
