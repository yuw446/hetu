package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// What the screen and the graphics card are at, for the tests.
var (
	aGame  atomic.Bool
	atWork atomic.Int32 // percent
	freeGB atomic.Uint64
)

const oneTerm = "0123456789abcdef0123456789abcdef"

// studioBox is a client that lends, with a script in place of the program.
func studioBox(t *testing.T, script string) *fileHetu {
	was := []any{gameOn, cardLoad, lentLook, lentDir}
	t.Cleanup(func() {
		gameOn, cardLoad, lentLook, lentDir = was[0].(func() bool), was[1].(func() (float64, bool)), was[2].(time.Duration), was[3].(func() (string, error))
	}) // before the box, so it's once the client is gone
	easel(t, script)
	home := os.Getenv("HETU_CLIENT_HOME")
	b, _ := base64.StdEncoding.DecodeString(pngOf(plainPicture(1024, 1024)))
	_ = os.WriteFile(filepath.Join(home, "picture.png"), b, 0o600)
	aGame.Store(false)
	atWork.Store(0)
	freeGB.Store(24)
	gameOn, cardLoad, lentLook = aGame.Load, func() (float64, bool) { return float64(atWork.Load()) / 100, true }, 5*time.Millisecond
	cardMemory = func() (uint64, bool) { return freeGB.Load() << 30, true }
	h, _ := fileBoxAt(t, func(s *Settings) { s.Lend = &Lend{Term: oneTerm} })
	return h
}

func (h *fileHetu) lend(n int, change func(map[string]any)) string {
	q := map[string]any{"loan": "ln-1", "term": oneTerm, "called": "Mei", "words": "a kite", "frame": "square", "pictures": []string{}}
	if change != nil {
		change(q)
	}
	b, _ := json.Marshal(q)
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"picture-lent","id":"klein-4b","request":%s}`, jobNo(n), b)
	return jobNo(n)
}

func (h *fileHetu) gotText(job string) (all string) {
	h.with(func() {
		for _, x := range h.says {
			if x.Job == job {
				all += x.Text
			}
		}
	})
	return all
}

func inFolder(t *testing.T, name, file string) string {
	t.Helper()
	dir, _ := lentDir()
	b, err := os.ReadFile(filepath.Join(dir, name, file))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestLendAPicture(t *testing.T) {
	h := studioBox(t, "cp PICTURE made.png")
	one := base64.StdEncoding.EncodeToString(append(jpegOf(plainPicture(300, 200)), "their own bytes"...))
	job := h.lend(1, func(q map[string]any) {
		q["words"], q["called"], q["pictures"] = "a <lora:kite> \x00(red)", "Me\u202ei\n of  "+strings.Repeat("x", 90), []string{one, one, one}
	})
	if s := h.end(t, job); !s.Done || s.Error != "" {
		t.Fatalf("%+v", s)
	}
	b, _ := base64.StdEncoding.DecodeString(h.gotText(job))
	if p, err := opened(b, "jpeg"); err != nil || p.Bounds().Dx() != 1024 {
		t.Fatal(err)
	}
	if words := seen(t, "words.txt"); words != `a ‹lora:kite› \(red\)` {
		t.Errorf("the words: %q", words)
	}
	if args := seen(t, "args"); !strings.Contains(args, "from-3.png") || strings.Contains(args, "Me") {
		t.Errorf("started with %q", args)
	}
	kept := keptLent()
	if len(kept) != 1 {
		t.Fatal(kept)
	}
	if words := inFolder(t, kept[0], "words.txt"); !strings.HasPrefix(words, "For Me i of xxxx") || !strings.Contains(words, "a <lora:kite> (red)") || strings.Count(words, "x") > 40 {
		t.Errorf("%q", words)
	}
	if inFolder(t, kept[0], "made.jpg") != string(b) || strings.Contains(inFolder(t, kept[0], "added 3.jpg"), "their own bytes") {
		t.Error("not what was made, or not the client’s own copy")
	}
	dir, _ := lentDir()
	if info, _ := os.Stat(filepath.Join(dir, kept[0], "made.jpg")); runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Error(info.Mode())
	}
	if p, _ := loadPlan(); p.Lent != 1 || p.Pictures != 0 {
		t.Errorf("%+v", p)
	}
	wait(t, "the name to go", func() bool { return h.now().Lent == "" })
}

func TestLentIsRefused(t *testing.T) {
	h := studioBox(t, "cp PICTURE made.png")
	n := 0
	says := func(what string, want lentNo, change func(map[string]any)) {
		t.Helper()
		n++
		if s := h.end(t, h.lend(n, change)); s.Error != string(want) || !s.Offline {
			t.Errorf("%s: %+v", what, s)
		}
	}
	says("another term", lentOff, func(q map[string]any) { q["term"] = strings.Repeat("a", 32) })
	says("no term", lentOff, func(q map[string]any) { q["term"] = "" })
	says("four pictures", lentFailed, func(q map[string]any) { q["pictures"] = []string{"", "", "", ""} })
	says("another shape", lentFailed, func(q map[string]any) { q["frame"] = "8000x8000" })
	says("too many words", lentFailed, func(q map[string]any) { q["words"] = strings.Repeat("河", 4001) })
	says("not a picture", lentPicture, func(q map[string]any) { q["pictures"] = []string{"aGk="} })
	says("a huge one", lentPicture, func(q map[string]any) { q["pictures"] = []string{hugePNG()} })
	aGame.Store(true)
	says("a game", lentGame, nil)
	aGame.Store(false)
	atWork.Store(90)
	says("a busy card", lentTaken, nil)
	atWork.Store(0)
	freeGB.Store(5)
	says("a full card", lentMemory, nil)
	freeGB.Store(24)
	_ = changePlan(func(p *Plan) error { p.Lent = usualLent; return nil })
	says("the day’s end", lentDay, nil)
	if len(keptLent()) != 0 {
		t.Error("something was kept")
	}
	if _, err := os.Stat(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "seen")); err == nil {
		t.Error("the program ran")
	}
}

func TestLentGivesWay(t *testing.T) {
	for want, do := range map[lentNo]func(*fileHetu){
		lentStopped: func(h *fileHetu) { h.halt <- "lent" },
		lentOff:     func(*fileHetu) { _ = alter(func(s *Settings) error { s.Lend.Term = ""; return nil }) },
		lentGame:    func(*fileHetu) { aGame.Store(true) },
		lentNeeded: func(h *fileHetu) {
			h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"model","id":"none","request":{}}`, jobNo(8))
		},
	} {
		t.Run(string(want), func(t *testing.T) {
			h := studioBox(t, "exec sleep 30")
			job := h.lend(1, nil)
			wait(t, "the picture to begin", func() bool {
				_, err := os.Stat(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "seen", "words.txt"))
				return err == nil && h.now().Lent == "Mei"
			})
			if want == lentStopped { // one at a time
				if s := h.end(t, h.lend(2, nil)); s.Error != string(lentTaken) {
					t.Errorf("%+v", s)
				}
			}
			start := time.Now()
			do(h)
			if s := h.end(t, job); s.Error != string(want) || s.Offline || time.Since(start) > 5*time.Second {
				t.Errorf("%+v after %v", s, time.Since(start))
			}
			if left, _ := paintingsDir(); func() int { all, _ := os.ReadDir(left); return len(all) }() != 0 {
				t.Error("its folder is still there")
			}
			if p, _ := loadPlan(); p.Lent != 1 {
				t.Error("it doesn’t count", p.Lent)
			}
		})
	}
}

// drawsAway is drawEngine with a yes at once, and nothing that is drawn.
type drawsAway struct{ drawEngine }

func (drawsAway) Offers(context.Context, Settings) []Offer             { return []Offer{{ID: "card", On: true}} }
func (drawsAway) allow(context.Context, *client, *job) (string, error) { return "card", nil }
func (drawsAway) Live(ctx context.Context, _ Settings, _ string, l Live) error {
	l.Ready()
	<-ctx.Done()
	return ctx.Err()
}

func TestLentGivesWayToADrawnCard(t *testing.T) {
	was := liveEngines[kindDraw]
	liveEngines[kindDraw] = drawsAway{}
	t.Cleanup(func() { liveEngines[kindDraw] = was })
	h := studioBox(t, "exec sleep 30")
	job := h.lend(1, nil)
	wait(t, "the picture to begin", func() bool {
		_, err := os.Stat(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "seen", "words.txt"))
		return err == nil
	})
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"card","id":"card","live":true,"request":{}}`, jobNo(2))
	if s := h.end(t, job); s.Error != string(lentNeeded) {
		t.Errorf("%+v", s)
	}
	if s := h.end(t, h.lend(3, nil)); s.Error != string(lentTaken) {
		t.Errorf("while it's drawn: %+v", s)
	}
}

func TestLendSwitch(t *testing.T) {
	easel(t, "")
	s := Settings{Token: "x", Places: []string{}, Shared: []Shared{}}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	set := func(word string) Settings {
		t.Helper()
		s, _ := load()
		if err := setLend(s, []string{word}); err != nil {
			t.Fatal(err)
		}
		s, _ = load()
		return s
	}
	if offerOfLent(s) != nil {
		t.Error("lent from the start")
	}
	s = set("on")
	first := s.Lend.Term
	o := offerOfLent(s)
	if len(first) != 32 || len(o) != 1 || !o[0].On || o[0].Term != first || o[0].Most != usualLent {
		t.Errorf("%+v", o)
	}
	if s = set("12"); s.Lend.Term != first || s.lentMost() != 12 {
		t.Errorf("%+v", s.Lend)
	}
	if set("on").Lend.Term != first {
		t.Error("on again, and it was on")
	}
	if s = set("off"); s.lends() || offerOfLent(s) != nil {
		t.Error("still on")
	}
	if s = set("on"); s.Lend.Term == first || s.lentMost() != 12 {
		t.Error("the old one came back")
	}
	painterModels[0].Files[0].Size++ // changed: nothing can be made, but the loans stay
	if o := offerOfLent(s); len(o) != 1 || o[0].On {
		t.Errorf("%+v", o)
	}
	if setLend(s, []string{"-1"}) == nil || setLend(s, nil) == nil {
		t.Error("takes anything")
	}
}

func TestLentIsSwept(t *testing.T) {
	easel(t, "")
	name, err := keepAsked("Mei", "a kite", nil)
	if err != nil {
		t.Fatal(err)
	}
	dir, _ := lentDir()
	old := time.Now().Add(-lentFor-time.Hour).Format(lentName) + " abcdef"
	early := time.Now().Add(-lentFor+time.Hour).Format(lentName) + " abcdef"
	for _, x := range []string{old, early, "my own"} {
		_ = os.Mkdir(filepath.Join(dir, x), 0o700)
	}
	if err := sweepLent(false); err != nil {
		t.Fatal(err)
	}
	if kept := keptLent(); len(kept) != 2 || kept[0] != early || kept[1] != name {
		t.Error(kept)
	}
	if err := sweepLent(true); err != nil || len(keptLent()) != 0 {
		t.Error(err, keptLent())
	}
	if _, err := os.Stat(filepath.Join(dir, "my own")); err != nil {
		t.Error("someone’s own folder is gone")
	}
}

func TestNoToolGetsFriendsPictures(t *testing.T) {
	easel(t, "")
	dir, _ := lentDir()
	above := []string{"/bin/true", filepath.Dir(dir)}
	if holdsLent(above) {
		t.Error("there’s nothing yet")
	}
	_ = ownFolder(dir)
	up := filepath.Dir(dir)
	inJSON, _ := json.Marshal(map[string]any{"a": 1, "roots": []string{"/srv", up}})
	for _, c := range [][]string{
		above,
		{"x", dir},
		{"x", filepath.Join(dir, "a")},
		{"x", "--root=" + up},
		{"x", "dir=" + up},
		{"x", "file://" + up},
		{"x", "--at=FILE://localhost" + strings.ReplaceAll(up, "e", "%65")},
		{"x", up + ":/x"},
		{"x", up + ":/x:ro"},
		{"x", "--volume=" + up + ":/x"},
		{"x", "type=bind,src=" + up + ",dst=/a"},
		{"x", "--mount=type=bind,dst=/a,source='" + up + "'"},
		{"x", "/srv;" + up},
		{"x", string(inJSON)},
		{"x", strings.ReplaceAll(string(inJSON), "/", `\/`)},
	} {
		if !holdsLent(c) {
			t.Error(c)
		}
	}
	beside := filepath.Join(up, "other")
	for _, w := range []string{"https://example.com/a", "a:b", "=", "file:", "file://", `{"root":"` + beside + `"}`, "src=" + beside + ",dst=/a", beside + ":/x", dir + "-old", "é=" + beside} {
		if holdsLent([]string{"x", w}) {
			t.Error("not that folder: " + w)
		}
	}
	if holdsLent([]string{filepath.Dir(dir), "a", filepath.Join(filepath.Dir(dir), "other")}) {
		t.Error("a folder beside it")
	}
	var why Trouble
	if _, err := startServer(t.Context(), above); !errors.As(err, &why) {
		t.Error(err)
	}
}

func TestWindowsFoldersTheLinuxWay(t *testing.T) {
	for in, out := range map[string]string{
		"/mnt/c/Users/me":                  `C:\Users\me`,
		"/c/Users/me":                      `C:\Users\me`,
		"//c/Users/me":                     `C:\Users\me`,
		"/c":                               "",
		"//c":                              "",
		"/c/":                              `C:\`,
		"/mnt/c":                           `C:\`,
		"/C:/data":                         `C:\:/data`,
		"/mnt/d/":                          `D:\`,
		"/c/Users/me:/data:ro":             `C:\Users\me:/data:ro`,
		"/run/desktop/mnt/host/c/Users/me": `C:\Users\me`,
		"/mnt/data":                        "",
		"/cc/Users":                        "",
		"c/Users":                          "",
		`C:\Users`:                         "",
		"https://example.com/c/Users":      "",
	} {
		if got := fromLinux(in); got != out {
			t.Errorf("%s: %q", in, got)
		}
	}
}
