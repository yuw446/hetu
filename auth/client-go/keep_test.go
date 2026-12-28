package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func copyBox(t *testing.T) (*fileHetu, string) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	h, _ := fileBoxAt(t, func(s *Settings) { s.Copies = &Copies{GB: 1} })
	dir, err := copiesDir(h.URL)
	if err != nil {
		t.Fatal(err)
	}
	return h, dir
}
func (h *fileHetu) keep(n int, request map[string]any) string {
	r, _ := json.Marshal(request)
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"keep","id":"files","request":%s}`, jobNo(n), r)
	return jobNo(n)
}
func (h *fileHetu) takes(n int, b []byte, as string, size int) string {
	h.with(func() { h.files[jobNo(n)] = b })
	return h.keep(n, map[string]any{"do": "take", "sum": as, "size": size})
}
func namesIn(t *testing.T, dir string) (names []string) {
	t.Helper()
	all, err := os.ReadDir(dir)
	if err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	for _, f := range all {
		names = append(names, f.Name())
	}
	return names
}

func TestCopyComesAndGoesBack(t *testing.T) {
	h, dir := copyBox(t)
	film := bytes.Repeat([]byte("hetu"), keptPart/4+300) // a part and 1200 bytes
	if s := h.end(t, h.takes(1, film, sum(film), len(film))); !s.Done {
		t.Fatal(s)
	}
	file := filepath.Join(dir, sum(film))
	b, err := os.ReadFile(file)
	if err != nil || !bytes.Equal(b, film) || len(namesIn(t, dir)) != 1 {
		t.Fatal(err, namesIn(t, dir))
	}
	if info, _ := os.Stat(file); runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Error(info.Mode())
	}
	h.with(func() {
		if h.back != 0 {
			t.Error("a copy that comes starts again by itself, so it holds up no update")
		}
	})
	for n, want := range [][]byte{film[:keptPart], film[keptPart:]} {
		if s := h.end(t, h.keep(10+n, map[string]any{"do": "give", "sum": sum(film), "size": len(film), "part": n})); !s.Done {
			t.Fatal(s)
		}
		h.with(func() {
			if !bytes.Equal(h.gave[len(h.gave)-1], want) {
				t.Error("part", n, "came back otherwise")
			}
		})
	}
	wait(t, "nothing on its way", func() bool { return h.now().Back == 0 })
	h.with(func() {
		if h.back == 0 {
			t.Error("a part on its way to Hetu wasn't counted")
		}
	})
	// Asked to take it again, it looks at the one it has. Only one that was changed is fetched again.
	if s := h.end(t, h.takes(2, nil, sum(film), len(film))); !s.Done {
		t.Error(s)
	}
	b[5]++
	if err := os.WriteFile(file, b, 0o600); err != nil {
		t.Fatal(err)
	}
	if s := h.end(t, h.takes(3, film, sum(film), len(film))); !s.Done {
		t.Error(s)
	}
	if b, _ := os.ReadFile(file); !bytes.Equal(b, film) {
		t.Error("the changed copy stayed")
	}
	h.with(func() {
		if h.gets != 2 {
			t.Error(h.gets)
		}
	})
}

func TestCopyHostile(t *testing.T) {
	h, dir := copyBox(t)
	good := []byte("a file")
	h.end(t, h.takes(1, good, sum(good), len(good)))
	n := 100
	for what, r := range map[string]map[string]any{
		"a path":        {"do": "take", "sum": "../../../../etc/passwd", "size": 6},
		"capitals":      {"do": "take", "sum": strings.ToUpper(sum(good)), "size": 6},
		"a short name":  {"do": "take", "sum": sum(good)[:32], "size": 6},
		"no size":       {"do": "take", "sum": sum(good)},
		"a huge size":   {"do": "take", "sum": sum([]byte("x")), "size": int64(mostKept) + 1},
		"over the most": {"do": "take", "sum": sum([]byte("x")), "size": 1 << 30},
		"a deletion":    {"do": "drop", "sum": sum(good), "size": 6},
		"a part before": {"do": "give", "sum": sum(good), "size": 6, "part": -1},
		"a part beyond": {"do": "give", "sum": sum(good), "size": 6, "part": 1},
		"another size":  {"do": "give", "sum": sum(good), "size": 5, "part": 0},
		"one not here":  {"do": "give", "sum": sum([]byte("x")), "size": 1, "part": 0},
	} {
		n++
		if s := h.end(t, h.keep(n, r)); s.Error == "" {
			t.Error(what, s)
		}
	}
	// What arrives isn't what was named, or is longer or shorter than it said.
	for _, b := range []string{"b file", "a file and more", "a fi"} {
		n++
		if s := h.end(t, h.takes(n, []byte(b), sum([]byte("other")), 6)); s.Error == "" || !s.Offline {
			t.Error(b, s)
		}
	}
	if all := namesIn(t, dir); len(all) != 1 || all[0] != sum(good) {
		t.Error(all)
	}
	h.with(func() {
		if h.gets != 4 || len(h.gave) != 0 {
			t.Error(h.gets, len(h.gave))
		}
	})
}

func TestCopyFollowsNoLinks(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("links need rights there")
	}
	h, dir := copyBox(t)
	secret, outside := []byte("secret"), filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(outside, secret, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	give := map[string]any{"do": "give", "sum": sum(secret), "size": len(secret), "part": 0}
	for i, link := range []func(string, string) error{os.Symlink, os.Link} {
		file := filepath.Join(dir, sum(secret))
		if err := link(outside, file); err != nil {
			t.Fatal(err)
		}
		if s := h.end(t, h.keep(1+i, give)); s.Error == "" || s.Offline {
			t.Error("a link was followed", s)
		}
		_ = os.Remove(file)
	}
	// The folder itself leads elsewhere.
	if err := os.Remove(dir); err != nil {
		t.Fatal(err)
	}
	away := t.TempDir()
	if err := os.Symlink(away, dir); err != nil {
		t.Fatal(err)
	}
	if s := h.end(t, h.takes(5, secret, sum(secret), len(secret))); s.Error == "" || len(namesIn(t, away)) != 0 {
		t.Error(s, namesIn(t, away))
	}
}

func TestCopyKeepsTheDiskFree(t *testing.T) {
	was := freeHere
	t.Cleanup(func() { freeHere = was }) // before the box, so it's put back once the client is gone
	h, dir := copyBox(t)
	h.with(func() { freeHere = func(string) (uint64, error) { return copiesLeave + 5, nil } })
	b := []byte("a file")
	if s := h.end(t, h.takes(1, b, sum(b), len(b))); !strings.Contains(s.Error, "nearly full") || len(namesIn(t, dir)) != 0 {
		t.Error(s)
	}
}

func TestCopyOnlyWhileSwitchedOn(t *testing.T) {
	h, dir := copyBox(t)
	b := []byte("a file")
	h.end(t, h.takes(1, b, sum(b), len(b)))
	s, err := load()
	if err != nil {
		t.Fatal(err)
	}
	if len(offerOfCopies(s)) != 1 {
		t.Error("not offered")
	}
	if err := setCopies(s, []string{"off"}); err != nil {
		t.Fatal(err)
	}
	if s, _ = load(); len(offerOfCopies(s)) != 0 {
		t.Error("still offered")
	}
	for n, r := range []map[string]any{{"do": "give", "sum": sum(b), "size": len(b), "part": 0}, {"do": "take", "sum": sum(b), "size": len(b)}} {
		if s := h.end(t, h.keep(2+n, r)); !strings.Contains(s.Error, "switched off") || !s.Offline {
			t.Error(s)
		}
	}
	if len(namesIn(t, dir)) != 1 {
		t.Error("switching it off deleted a copy")
	}
	if err := forget(s, false); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, sum(b))); err != nil {
		t.Error("forgetting Hetu deleted a copy")
	}
}

func TestSetCopies(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	if setCopies(Settings{Hetu: "https://a"}, []string{"on"}) == nil {
		t.Error("without a Hetu")
	}
	s := Settings{Hetu: "https://a", Token: "x"}
	for _, bad := range [][]string{nil, {"maybe"}, {"on", "0"}, {"on", "x"}, {"on", "5000"}, {"off", "3"}, {"on", "3", "4"}} {
		if setCopies(s, bad) == nil {
			t.Error(bad)
		}
	}
	if err := setCopies(s, []string{"on", "50"}); err != nil {
		t.Fatal(err)
	}
	s, _ = load()
	if err := setCopies(s, []string{"on"}); err != nil {
		t.Fatal(err)
	}
	if s, _ = load(); s.Copies == nil || s.Copies.GB != 50 {
		t.Error(s.Copies)
	}
	a, _ := copiesDir("https://a")
	b, _ := copiesDir("https://b")
	if a == b {
		t.Error("two Hetus share a folder")
	}
}
