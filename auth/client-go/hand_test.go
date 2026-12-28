package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"
)

func handBox(t *testing.T) (*fileHetu, string) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	dir := filepath.Join(t.TempDir(), "Hetu files")
	hereWas, dirWas, markWas, freeWas, triesWas := handsHere, handDir, markFile, freeHere, handTries
	t.Cleanup(func() {
		handsHere, handDir, markFile, freeHere, handTries = hereWas, dirWas, markWas, freeWas, triesWas
	}) // before the box, so it's once the client is gone
	handsHere, handDir, handTries = func() bool { return true }, func() (string, error) { return dir, nil }, time.Millisecond
	markFile = func(f string) error { return here.Mark(f) }
	h, _ := fileBoxAt(t, func(s *Settings) { s.Hand = true })
	return h, dir
}

func (h *fileHetu) hand(n int, name string, b []byte, sum string, size int) string {
	h.with(func() { h.files[jobNo(n)] = b })
	r, _ := json.Marshal(map[string]any{"name": name, "called": "Plan \u202e3.pdf", "sum": sum, "size": size})
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"hand","id":"files","request":%s}`, jobNo(n), r)
	return jobNo(n)
}

// path hands over a right file, and gives its path.
func (h *fileHetu) path(t *testing.T, n int, name string, b []byte) string {
	t.Helper()
	job := h.hand(n, name, b, sum(b), len(b))
	if s := h.end(t, job); !s.Done {
		t.Fatal(s)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, x := range h.says {
		if x.Job == job && x.Text != "" {
			return x.Text
		}
	}
	t.Fatal("no path")
	return ""
}

func onList(t *testing.T) (l handList) {
	t.Helper()
	if err := alterHands(func(x *handList) error { l = *x; return nil }); err != nil {
		t.Fatal(err)
	}
	return l
}

func TestHandPutsAFileThere(t *testing.T) {
	h, dir := handBox(t)
	b := bytes.Repeat([]byte("hetu"), 9999)
	at := h.path(t, 1, "file-3fa9c1.pdf", b)
	if in, _ := filepath.Rel(dir, at); !regexp.MustCompile(`^[a-z2-7]{8}[/\\]file-[a-z2-7]{6}\.pdf$`).MatchString(in) {
		t.Error(at)
	}
	got, err := os.ReadFile(at)
	if err != nil || !bytes.Equal(got, b) || len(namesIn(t, filepath.Dir(at))) != 1 {
		t.Fatal(err)
	}
	if info, _ := os.Stat(at); runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Error(info.Mode())
	}
	m := theMac.Load()
	m.with(func() {
		if len(m.marked) != 1 || filepath.Dir(m.marked[0]) != filepath.Dir(at) {
			t.Error("not marked before it got its name", m.marked)
		}
	})
	if l := onList(t); len(l.Files) != 1 || l.Files[0].Called != "Plan 3.pdf" || len(l.Asked) != 1 {
		t.Error(l)
	}
	wait(t, "the count to go down", func() bool { h.mu.Lock(); defer h.mu.Unlock(); return h.state.Hand == 0 })
	s, _ := load()
	x, err := s.handsForFront()
	if j, _ := json.Marshal(x); err != nil || !strings.Contains(string(j), `"called":"Plan 3.pdf"`) || !strings.Contains(string(j), `"on":true`) {
		t.Error(string(j), err)
	}
}

func TestHandMakesItsOwnNames(t *testing.T) {
	for name, end := range map[string]string{
		"a.pdf": "pdf", "A.PDF": "pdf", "x.blend": "blend", "x.command": "bin", "x.zip": "bin", "x.html": "bin", "x.svg": "bin", "x.xlsm": "bin", "x.lnk": "bin", "x.exe": "bin",
		"../../.zshrc": "bin", "CON.txt": "txt", "a.pdf.": "bin", "a.pdf ": "bin", "a.pdf:x": "bin", "x.pdf/../y": "bin", "": "bin", "pdf": "bin", "$(rm).sh": "bin", "a.md\n": "bin",
	} {
		f := newHanded(name, "x\n\x1b[31m"+strings.Repeat("y", 500), "", 1)
		if !regexp.MustCompile(`^file-[a-z2-7]{6}\.`+end+`$`).MatchString(f.Name) || !handDirName(f.Dir) {
			t.Errorf("%q became %q in %q", name, f.Name, f.Dir)
		}
		if len(f.Called) != handedName || strings.ContainsAny(f.Called, "\n\x1b") {
			t.Errorf("%q", f.Called)
		}
	}
}

func TestHandRefuses(t *testing.T) {
	h, dir := handBox(t)
	b := []byte("a file")
	for n, x := range []struct {
		b    []byte
		sum  string
		size int
	}{
		{b, sum([]byte("other")), len(b)}, {b, sum(b), len(b) + 1}, {b, sum(b), len(b) - 1}, {b, sum(b)[:32], len(b)}, {b, strings.ToUpper(sum(b)), len(b)}, {b, sum(b), 0}, {b, sum(b), mostHanded + 1},
	} {
		if s := h.end(t, h.hand(1+n, "a.pdf", x.b, x.sum, x.size)); s.Error == "" || !s.Offline {
			t.Error(n, s)
		}
	}
	if len(namesIn(t, dir)) != 0 || len(onList(t).Files) != 0 {
		t.Error("something stayed", namesIn(t, dir), onList(t))
	}
	if n := len(onList(t).Asked); n != 3 { // the ones that were fetched
		t.Error("the failed ones don’t count", n)
	}
	h.with(func() { markFile = func(string) error { return errors.New("no") } })
	if s := h.end(t, h.hand(20, "a.pdf", b, sum(b), len(b))); !strings.Contains(s.Error, "marked") || len(namesIn(t, dir)) != 0 {
		t.Error(s, namesIn(t, dir))
	}
}

func TestHandHasLimits(t *testing.T) {
	h, dir := handBox(t)
	b := []byte("a file")
	fill := func(f func(*handList)) {
		t.Helper()
		if err := alterHands(func(l *handList) error { *l = handList{}; f(l); return nil }); err != nil {
			t.Fatal(err)
		}
	}
	try := func(n int, why string) {
		t.Helper()
		s := h.end(t, h.hand(n, "a.pdf", b, sum(b), len(b)))
		if why == "" && !s.Done || !strings.Contains(s.Error, why) {
			t.Error(s)
		}
	}
	now := time.Now()
	fill(func(l *handList) { l.Asked = slices.Repeat([]time.Time{now.Add(-23 * time.Hour)}, handedDay) })
	try(1, "20 files")
	fill(func(l *handList) { l.Asked = slices.Repeat([]time.Time{now.Add(-25 * time.Hour)}, handedDay) })
	try(2, "")
	fill(func(l *handList) { l.Asked = slices.Repeat([]time.Time{now.Add(900 * time.Hour)}, handedDay) })
	try(3, "")
	fill(func(l *handList) {
		l.Files = []Handed{{Dir: "aaaaaaaa", Name: "file-a.pdf", Size: handedAll - 5, At: now, Wrote: now}}
	})
	try(4, "2 GB")
	fill(func(*handList) {})
	h.with(func() { freeHere = func(string) (uint64, error) { return copiesLeave + 5, nil } })
	try(5, "nearly full")
	if len(namesIn(t, dir)) != 2 {
		t.Error(namesIn(t, dir))
	}
}

func TestHandDeletesOnlyItsOwn(t *testing.T) {
	h, dir := handBox(t)
	same, changed, touched, open := h.path(t, 1, "a.pdf", []byte("same")), h.path(t, 2, "a.pdf", []byte("changed")), h.path(t, 3, "a.pdf", []byte("touched")), h.path(t, 4, "a.pdf", []byte("neighbour"))
	theirs := filepath.Join(dir, "mine.txt")
	beside := filepath.Join(filepath.Dir(open), "notes.txt")
	was, _ := os.Stat(changed)
	for f, text := range map[string]string{theirs: "x", beside: "x", changed: "CHANGED"} {
		if err := os.WriteFile(f, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	_ = os.Chtimes(changed, was.ModTime(), was.ModTime()) // the same size and time, and other words
	_ = os.Chtimes(touched, time.Now(), time.Now().Add(time.Minute))
	if err := setHand(Settings{}, []string{"clear"}); err != nil {
		t.Fatal(err)
	}
	for f, there := range map[string]bool{same: false, filepath.Dir(same): false, open: false, changed: true, touched: true, theirs: true, beside: true} {
		if _, err := os.Stat(f); (err == nil) != there {
			t.Error(f, there, err)
		}
	}
	if l := onList(t); len(l.Files) != 0 || len(l.Asked) != 4 {
		t.Error(l)
	}
}

func TestHandFollowsNoLinks(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("links need rights there")
	}
	h, dir := handBox(t)
	b, away := []byte("a file"), t.TempDir()
	if err := os.Symlink(away, dir); err != nil {
		t.Fatal(err)
	}
	if s := h.end(t, h.hand(1, "a.pdf", b, sum(b), len(b))); s.Error == "" || len(namesIn(t, away)) != 0 {
		t.Error(s, namesIn(t, away))
	}
	if err := os.Remove(dir); err != nil {
		t.Fatal(err)
	}
	// A folder of ours becomes a link to one with the very same file.
	at := h.path(t, 2, "a.pdf", b)
	is, _ := os.Stat(at)
	other := filepath.Join(away, filepath.Base(at))
	if err := errors.Join(os.WriteFile(other, b, 0o600), os.Chtimes(other, is.ModTime(), is.ModTime()), os.RemoveAll(filepath.Dir(at)), os.Symlink(away, filepath.Dir(at))); err != nil {
		t.Fatal(err)
	}
	if err := dropHands(true); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(other); err != nil {
		t.Error("deleted through a link")
	}
	// A list someone else wrote.
	secret := filepath.Join(filepath.Dir(dir), "secret")
	_ = os.WriteFile(secret, b, 0o600)
	is, _ = os.Stat(secret)
	for _, f := range []Handed{{Dir: "..", Name: "secret"}, {Dir: "aaaaaaaa", Name: "../../secret"}, {Dir: "", Name: "secret"}} {
		f.Size, f.Sum, f.Wrote = int64(len(b)), sum(b), is.ModTime()
		if err := alterHands(func(l *handList) error { l.Files = []Handed{f}; return nil }); err != nil {
			t.Fatal(err)
		}
		_ = dropHands(true)
		if _, err := os.Stat(secret); err != nil {
			t.Fatal("deleted something outside", f)
		}
	}
}

func TestHandDeletesAfterADay(t *testing.T) {
	h, dir := handBox(t)
	old, young := h.path(t, 1, "a.pdf", []byte("old")), h.path(t, 2, "a.pdf", []byte("young"))
	h.stop()
	broken := filepath.Join(dir, "bbbbbbbb")
	if err := errors.Join(os.Mkdir(broken, 0o700), os.WriteFile(filepath.Join(broken, "file-b.pdf"+comingEnd), []byte("ha"), 0o600)); err != nil {
		t.Fatal(err)
	}
	if err := alterHands(func(l *handList) error {
		l.Files[0].At = time.Now().Add(-handedFor)
		l.Files = append(l.Files, Handed{Dir: "bbbbbbbb", Name: "file-b.pdf", Size: 9, At: time.Now()})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	s, err := load()
	if err != nil {
		t.Fatal(err)
	}
	h.begin(t, s)
	wait(t, "the old ones to go", func() bool { return len(namesIn(t, dir)) == 1 })
	if _, err := os.Stat(old); err == nil {
		t.Error("the old one is there")
	}
	if _, err := os.Stat(young); err != nil {
		t.Error(err)
	}
	if err := forget(s, false); err != nil {
		t.Fatal(err)
	}
	if len(namesIn(t, dir)) != 0 {
		t.Error("forgetting Hetu left files")
	}
}

func TestHandOnlyWhileSwitchedOn(t *testing.T) {
	h, dir := handBox(t)
	b := []byte("a file")
	h.path(t, 1, "a.pdf", b)
	s, _ := load()
	if len(offerOfHand(s)) != 1 {
		t.Error("not offered")
	}
	if err := setHand(s, []string{"off"}); err != nil {
		t.Fatal(err)
	}
	if s, _ = load(); len(offerOfHand(s)) != 0 || len(namesIn(t, dir)) != 0 {
		t.Error("still offered, or files stayed", namesIn(t, dir))
	}
	if x := h.end(t, h.hand(2, "a.pdf", b, sum(b), len(b))); !strings.Contains(x.Error, "switched off") || !x.Offline {
		t.Error(x)
	}
	handsHere = func() bool { return false }
	if setHand(s, []string{"on"}) == nil {
		t.Error("switched on where it can't be")
	}
	handsHere = func() bool { return true }
	for _, bad := range [][]string{nil, {"maybe"}, {"on", "2"}} {
		if setHand(s, bad) == nil {
			t.Error(bad)
		}
	}
	if setHand(Settings{Hetu: "https://a"}, []string{"on"}) == nil {
		t.Error("without a Hetu")
	}
	if err := setHand(s, []string{"on"}); err != nil {
		t.Fatal(err)
	}
	if s, _ = load(); !s.Hand {
		t.Error("not on")
	}
}

// Switched off after the bytes came and before the file had its name.
func TestHandSwitchedOffMeanwhile(t *testing.T) {
	h, dir := handBox(t)
	h.with(func() {
		markFile = func(string) error {
			s, err := load()
			if err != nil {
				return err
			}
			s.Hand = false
			return save(s)
		}
	})
	b := []byte("a file")
	if s := h.end(t, h.hand(1, "a.pdf", b, sum(b), len(b))); !strings.Contains(s.Error, "switched off") {
		t.Error(s)
	}
	wait(t, "nothing to stay", func() bool { return len(namesIn(t, dir)) == 0 })
}
