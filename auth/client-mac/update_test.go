package main

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	"hetu-client-front"
)

// A Mac's programs, played: the image is a folder that is copied instead of unpacked, and "open" is a new app that runs or doesn't.
type mac struct {
	t       *testing.T
	image   string
	id      string
	version string
	broken  bool   // what codesign says
	starts  func() // when the new app is opened
	copies  error
	ran     []string
	opened  []string
}

func (m *mac) run(name string, args ...string) (string, error) {
	m.ran = append(m.ran, name)
	switch filepath.Base(name) {
	case "plutil":
		return map[string]string{"CFBundleIdentifier": m.id, "CFBundleShortVersionString": m.version}[args[1]], nil
	case "codesign":
		if m.broken {
			return "", errors.New("not whole")
		}
	case "open":
		m.opened = args
		if m.starts != nil {
			go m.starts()
		}
	default:
		m.t.Error("ran", name)
	}
	return "", nil
}

func (m *mac) unpack(_, name, to string) error {
	if m.copies != nil {
		return m.copies
	}
	return os.CopyFS(to, os.DirFS(filepath.Join(m.image, name)))
}

func put(t *testing.T, file, text string) {
	t.Helper()
	if err := errors.Join(os.MkdirAll(filepath.Dir(file), 0o755), os.WriteFile(file, []byte(text), 0o755)); err != nil {
		t.Fatal(err)
	}
}

func setUp(t *testing.T) (*mac, *Updater, func() string) {
	apps, image := t.TempDir(), t.TempDir()
	put(t, filepath.Join(apps, appName, "Contents", "MacOS", "Hetu Client"), "old")
	put(t, filepath.Join(image, appName, "Contents", "MacOS", "Hetu Client"), "new")
	m := &mac{t: t, image: image, id: appID, version: "0.6.1"}
	u := newUpdater(filepath.Join(apps, appName, "Contents", "MacOS", "Hetu Client"))
	u.run, u.unpack, u.wait = m.run, m.unpack, 400*time.Millisecond
	m.starts = func() { u.Settled() }
	return m, u, func() string {
		b, _ := os.ReadFile(filepath.Join(apps, appName, "Contents", "MacOS", "Hetu Client"))
		left, _ := os.ReadDir(apps)
		if len(left) != 1 {
			return string(b) + " and more"
		}
		return string(b)
	}
}

func TestInstall(t *testing.T) {
	dmg := func() string { return filepath.Join(t.TempDir(), "Hetu-Client.dmg") }
	m, u, now := setUp(t)
	if err := u.Install(dmg(), "0.6.1", false); err != nil || now() != "new" {
		t.Error("a good one:", err, now())
	}
	if !slices.Equal(m.opened, []string{"-n", u.app}) {
		t.Error("opened with", m.opened)
	}
	m2, u2, _ := setUp(t)
	if err := u2.Install(dmg(), "0.6.1", true); err != nil || !slices.Equal(m2.opened, []string{"-n", u2.app, "--args", stayPaused}) {
		t.Error("one that was paused stays so:", err, m2.opened)
	}
	for _, name := range m.ran {
		if !strings.HasPrefix(name, "/usr/bin/") {
			t.Error("ran", name)
		}
	}
	for why, spoil := range map[string]func(*mac){
		"another app":            func(m *mac) { m.id = "com.example.other" },
		"another version":        func(m *mac) { m.version = "0.6.0" },
		"not whole":              func(m *mac) { m.broken = true },
		"a full disk":            func(m *mac) { m.copies = &os.PathError{Op: "write", Path: "x", Err: syscall.ENOSPC} },
		"one that doesn’t start": func(m *mac) { m.starts = nil },
	} {
		m, u, now := setUp(t)
		spoil(m)
		if err := u.Install(dmg(), "0.6.1", false); err == nil || byHandIs(err) || now() != "old" {
			t.Error(why+":", err, now())
		}
	}
	m, u, now = setUp(t) // a link in it
	u.unpack = func(image, name, to string) error {
		return errors.Join(m.unpack(image, name, to), os.Symlink("/etc", filepath.Join(to, "Contents", "extra")))
	}
	if err := u.Install(dmg(), "0.6.1", false); err == nil || now() != "old" {
		t.Error("a link:", err, now())
	}
	m, u, now = setUp(t) // one that can't be read is opened for the person, with the reason
	m.copies = errImage
	if err := u.Install(dmg(), "0.6.1", false); !byHandIs(err) || !strings.Contains((front.Report{Title: "x", Err: err}).Details(), "disk image") || now() != "old" {
		t.Error("one that can’t be unpacked:", err, now())
	}
}

func byHandIs(err error) bool { return errors.As(err, &byHand{}) }

func TestInstallByHand(t *testing.T) {
	_, u, now := setUp(t)
	folder := filepath.Dir(u.app)
	if os.Getuid() != 0 {
		_ = os.Chmod(folder, 0o555)
		if err := u.Install(filepath.Join(t.TempDir(), "a.dmg"), "0.6.1", false); !byHandIs(err) || now() != "old" {
			t.Error("a folder that can’t be written:", err, now())
		}
		_ = os.Chmod(folder, 0o755)
	}
	u.app = filepath.Join(folder, "AppTranslocation", "x", appName)
	u.app = strings.Replace(u.app, folder, "/private/var/folders", 1)
	if err := u.Install(filepath.Join(t.TempDir(), "a.dmg"), "0.6.1", false); !byHandIs(err) {
		t.Error("a copy that macOS made:", err)
	}
}

func TestSettledClearsWhatWasLeft(t *testing.T) {
	_, u, now := setUp(t)
	put(t, filepath.Join(u.beside(aside), "x"), "older")
	put(t, filepath.Join(u.beside(finished), "x"), "older still")
	if was, fresh := u.Settled(); now() != "old" || was != "0.6.1" || !fresh {
		t.Error(now(), was, fresh)
	}
	if was, fresh := u.Settled(); was != "" || fresh { // a usual start
		t.Error(was, fresh)
	}
}

func TestAboutAnUpdate(t *testing.T) {
	about := NewVersion{"0.6.1", "2026-12-23", 56_617_465}.about()
	if !strings.HasPrefix(about, "Signed on December 23, 2026, 57 MB.") {
		t.Error(about)
	}
}

func TestChangesThatAreOnlyHere(t *testing.T) {
	if s := onlyHere(front.List{Boards: true, Kept: 2}); s != "" {
		t.Error(s)
	}
	if s := onlyHere(front.List{Unsent: 2}); !strings.Contains(s, "2 boards offline") {
		t.Error(s)
	}
}
