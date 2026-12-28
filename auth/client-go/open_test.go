package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// A computer whose programs do nothing but note that they were started. sign: what Blender's fixed line would leave.
type pretendMac struct {
	mu      sync.Mutex
	version string
	broken  error
	noSign  bool
	started []string
	quit    bool // every program
	blind   bool // ps doesn't work
	marked  []string
}

// theMac is the one of the test under way. What reads it may outlive its test by a moment, so it's never put back.
var theMac atomic.Pointer[pretendMac]

type nowMac struct{}

func (nowMac) Here(p Program) bool               { return theMac.Load().Here(p) }
func (nowMac) Version(p Program) (string, error) { return theMac.Load().Version(p) }
func (nowMac) Signer(p Program) (Signed, error)  { return theMac.Load().Signer(p) }
func (nowMac) Check(p Program, by Signed) error  { return theMac.Load().Check(p, by) }
func (nowMac) Mark(f string) error               { return theMac.Load().Mark(f) }
func (nowMac) Running() (string, error)          { return theMac.Load().Running() }
func (nowMac) Start(p Program, f string) error   { return theMac.Load().Start(p, f) }

func init() {
	theMac.Store(&pretendMac{})
	// noSign isn't too short: on a busy computer a while goes by between a save and its sign in blenderSaves.
	here, lookAt, saveRest, signFor, noSign, tryAgain, quitFor = nowMac{}, 20*time.Millisecond, 0, 300*time.Millisecond, time.Second, 50*time.Millisecond, 80*time.Millisecond
}

func (m *pretendMac) Here(Program) bool { return true }
func (m *pretendMac) Version(Program) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.version, nil
}
func (m *pretendMac) Signer(p Program) (Signed, error) {
	return Signed{"org." + p.ID, "ABCDE12345"}, nil
}
func (m *pretendMac) Check(Program, Signed) error { m.mu.Lock(); defer m.mu.Unlock(); return m.broken }
func (m *pretendMac) Mark(f string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.marked = append(m.marked, f)
	return nil
}
func (m *pretendMac) Start(p Program, f string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.started = append(m.started, f)
	if p.Tried != nil && !m.noSign {
		return os.WriteFile(filepath.Join(filepath.Dir(f), signFile), []byte("opened"), 0o600)
	}
	return nil
}
func (m *pretendMac) Running() (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.blind {
		return "", errors.New("no ps")
	}
	all := "/sbin/launchd\n"
	if !m.quit {
		all += "/System/Applications/Preview.app/Contents/MacOS/Preview\n"
		for _, f := range m.started {
			all += "/Applications/Blender.app/Contents/MacOS/Blender --offline-mode " + f + "\n"
		}
	}
	return all, nil
}
func (m *pretendMac) with(f func()) { m.mu.Lock(); defer m.mu.Unlock(); f() }
func (m *pretendMac) files() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return slices.Clone(m.started)
}

// A Hetu that hands out files and takes saves, or does something worse.
type fileHetu struct {
	*httptest.Server
	mu      sync.Mutex
	files   map[string][]byte
	gets    int
	lines   int
	says    []said
	saves   []string
	parts   []int64
	gave    [][]byte // parts of copies: keep_test.go
	coming  []byte
	ends    []string
	answer  int    // instead of taking a part
	garbled string // the same, as words with a 200
	down    chan string
	state   State
	back    int // the most parts of files that were on their way to Hetu
	asked   []State
	halt    chan string
	reply   string
	stop    func()
}

func sum(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func fileBox(t *testing.T) (*fileHetu, *pretendMac) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	return fileBoxAt(t, func(*Settings) {})
}

func fileBoxAt(t *testing.T, change func(*Settings)) (*fileHetu, *pretendMac) {
	m := &pretendMac{version: "5.3.1"}
	theMac.Store(m)
	h := &fileHetu{files: map[string][]byte{}, down: make(chan string, 99), halt: make(chan string), reply: "once"}
	h.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimPrefix(r.URL.Path, "/desk/client/file/")
		if r.URL.Path == "/desk/client/jobs" {
			var line int
			h.with(func() { h.lines++; line = h.lines })
			fmt.Fprint(w, "data: {\"type\":\"hello\",\"name\":\"Mac\"}\n\n")
			for w.(http.Flusher).Flush(); ; w.(http.Flusher).Flush() {
				select {
				case x := <-h.down:
					h.mu.Lock()
					old := line != h.lines
					h.mu.Unlock()
					if old { // this one's client is gone
						h.down <- x
						return
					}
					fmt.Fprintf(w, "data: %s\n\n", x)
				case <-r.Context().Done():
					return
				}
			}
		}
		b, _ := io.ReadAll(r.Body)
		h.mu.Lock()
		defer h.mu.Unlock()
		switch {
		case r.URL.Path == "/desk/client/say":
			var x struct{ Says []said }
			_ = json.Unmarshal(b, &x)
			h.says = append(h.says, x.Says...)
			fmt.Fprint(w, "{}")
		case id == r.URL.Path:
			fmt.Fprint(w, "{}")
		case r.Method == http.MethodGet:
			h.gets++
			_, _ = w.Write(h.files[id])
		case r.Method == http.MethodDelete:
			h.ends = append(h.ends, id+" "+r.URL.Query().Get("why"))
			fmt.Fprint(w, "{}")
		case r.URL.RawQuery == "":
			h.gave = append(h.gave, b)
			fmt.Fprint(w, "{}")
		case h.garbled != "":
			fmt.Fprint(w, h.garbled)
		case h.answer != 0:
			w.WriteHeader(h.answer)
			fmt.Fprint(w, "{}")
		default:
			at, _ := strconv.ParseInt(r.URL.Query().Get("at"), 10, 64)
			size, _ := strconv.ParseInt(r.URL.Query().Get("size"), 10, 64)
			h.parts = append(h.parts, at)
			if at == 0 {
				h.coming = nil
			}
			if h.coming = append(h.coming, b...); int64(len(h.coming)) < size {
				fmt.Fprintf(w, `{"got":%d}`, len(h.coming))
				return
			}
			if sum(h.coming) != r.URL.Query().Get("sha") {
				t.Error("not what it said it was")
			}
			h.saves = append(h.saves, string(h.coming))
			fmt.Fprint(w, `{"done":true}`)
		}
	}))
	s := Settings{Hetu: h.URL, ID: "pc-1", Name: "Mac", Token: "hetu_pc_x", Open: map[string]Signed{"blender": {"org.blender", "ABCDE12345"}, "preview": {"com.apple.Preview", ""}, "prusaslicer": {"org.prusa", "ABCDE12345"}}}
	change(&s)
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	h.begin(t, s)
	t.Cleanup(func() {
		h.stop()
		h.CloseClientConnections()
		h.Close()
	})
	return h, m
}

func (h *fileHetu) begin(t *testing.T, s Settings) {
	ctx, end := context.WithCancel(context.Background())
	over := make(chan struct{})
	h.stop = func() { end(); <-over }
	was := 0
	h.with(func() { was = h.lines })
	defer wait(t, "the line", func() bool { h.mu.Lock(); defer h.mu.Unlock(); return h.lines > was })
	go func() {
		defer close(over)
		_ = stay(ctx, s, t.Logf, func(st State) {
			h.mu.Lock()
			defer h.mu.Unlock()
			if st.Ask != 0 && st.Ask != h.state.Ask {
				h.asked = append(h.asked, st)
				if h.reply != "" {
					go func(what string) { h.halt <- what }(fmt.Sprintf("%s %d", h.reply, st.Ask))
				}
			}
			h.state, h.back = st, max(h.back, st.Back)
		}, h.halt, nil)
	}()
}

func jobNo(n int) string { return fmt.Sprintf("%024x", n) }

func (h *fileHetu) job(n int, program, name string, b []byte) string {
	h.mu.Lock()
	h.files[jobNo(n)] = b
	h.mu.Unlock()
	return h.raw(n, program, name, len(b), sum(b)[:32])
}
func (h *fileHetu) raw(n int, program, name string, size int, sum string) string {
	r, _ := json.Marshal(map[string]any{"name": name, "size": size, "sum": sum})
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"open","id":%q,"request":%s}`, jobNo(n), program, r)
	return jobNo(n)
}
func (h *fileHetu) end(t *testing.T, job string) (s said) {
	t.Helper()
	wait(t, "the end of "+job, func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		for _, x := range h.says {
			if x.Job == job && x.last() {
				s = x
			}
		}
		return s.last()
	})
	return s
}
func (h *fileHetu) now() State      { h.mu.Lock(); defer h.mu.Unlock(); return h.state }
func (h *fileHetu) saved() []string { h.mu.Lock(); defer h.mu.Unlock(); return slices.Clone(h.saves) }
func (h *fileHetu) with(f func())   { h.mu.Lock(); defer h.mu.Unlock(); f() }

func blend(s string) []byte { return []byte("BLENDER-v503 " + s) }

// blenderSaves writes what Blender would, and its sign.
func blenderSaves(t *testing.T, file string, b []byte) {
	t.Helper()
	if err := os.WriteFile(file+"@", b, 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Rename(file+"@", file)
	info, _ := os.Stat(file)
	_ = os.WriteFile(filepath.Join(filepath.Dir(file), signFile), []byte("saved "+stampOf(info)), 0o600)
}

func TestOpenAndSave(t *testing.T) {
	h, m := fileBox(t)
	a := h.job(1, "blender", "../../My “Bar”; rm -rf.blend", blend("one"))
	if e := h.end(t, a); !e.Done {
		t.Fatal(e.Error)
	}
	file := m.files()[0]
	if filepath.Base(file) != "My Bar rm -rf.blend" || !strings.HasPrefix(file, filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "opened")) || m.marked[0] != file {
		t.Errorf("at %s, marked %v", file, m.marked)
	}
	if q := h.asked[0]; q.File != "My Bar rm -rf.blend" || q.In != "Blender" || q.Size != "1 KB" {
		t.Errorf("asked %+v", q)
	}
	if info, _ := os.Stat(filepath.Dir(file)); info.Mode().Perm() != 0o700 {
		t.Error("others can look into the folder")
	}
	big := append(blend("two"), make([]byte, partSize+10)...)
	blenderSaves(t, file, big)
	wait(t, "the save", func() bool { return len(h.saved()) == 1 })
	if h.saved()[0] != string(big) || !slices.Equal(h.parts, []int64{0, partSize}) {
		t.Errorf("came in parts %v", h.parts)
	}
	wait(t, "the front", func() bool { f := h.now().Files; return len(f) == 1 && f[0].Saves == 1 && f[0].In == "Blender" })
	blenderSaves(t, file, big) // nothing changed
	time.Sleep(150 * time.Millisecond)
	if len(h.saved()) != 1 {
		t.Error("the same went twice")
	}
	// It goes on after the service was started again.
	h.stop()
	s, _ := load()
	h.begin(t, s)
	blenderSaves(t, file, blend("three"))
	wait(t, "the next save", func() bool { return len(h.saved()) == 2 })
	h.halt <- "end " + a
	wait(t, "the end", func() bool { return len(h.now().Files) == 0 })
	blenderSaves(t, file, blend("four"))
	time.Sleep(150 * time.Millisecond)
	h.with(func() {
		if len(h.saves) != 2 || len(h.ends) != 1 {
			t.Errorf("after the end: %d saves, ends %v", len(h.saves), h.ends)
		}
	})
	info, err := os.Stat(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "opened", "log.jsonl"))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Error("the log")
	}
}

func TestOpenKnown(t *testing.T) {
	h, m := fileBox(t)
	h.end(t, h.job(1, "preview", "a.png", []byte("\x89PNG\r\n\x1a\none")))
	h.end(t, h.job(2, "preview", "b.png", []byte("\x89PNG\r\n\x1a\none")))
	if len(h.asked) != 1 || len(m.files()) != 2 {
		t.Errorf("asked %d times for %d", len(h.asked), len(m.files()))
	}
	wait(t, "said so here", func() bool { return strings.HasPrefix(h.now().Last, "Opened b.png in Preview at ") })
	_ = os.WriteFile(m.files()[0], []byte("\x89PNG\r\n\x1a\ntwo"), 0o600)
	wait(t, "the save", func() bool { return len(h.saved()) == 1 })
	wait(t, "written down", func() bool { return h.now().Files[0].Saves == 1 })
	h.end(t, h.job(3, "preview", "a.png", []byte("\x89PNG\r\n\x1a\ntwo"))) // saved here
	if len(h.asked) != 1 {
		t.Error("asked about what was saved here")
	}
	// A new version of the client asks again.
	h.stop()
	was := version
	version = "99.0.0"
	defer func() { version = was }()
	s, _ := load()
	h.begin(t, s)
	h.end(t, h.job(4, "preview", "a.png", []byte("\x89PNG\r\n\x1a\ntwo")))
	if len(h.asked) != 2 {
		t.Error("a new version didn’t ask")
	}
}

// What a broken or hostile Hetu sends never opens anything.
func TestOpenHostile(t *testing.T) {
	h, m := fileBox(t)
	png := []byte("\x89PNG\r\n\x1a\nx")
	n := 0
	for _, x := range []struct {
		program, name string
		size          int
		sum           string
		file          []byte
		want          string
	}{
		{"terminal", "a.png", 9, sum(png)[:32], png, "newer Hetu app"},
		{"orcaslicer", "a.stl", 9, sum(png)[:32], png, "isn’t switched on"},
		{"blender", "a.py", 9, sum(png)[:32], png, "doesn’t get that kind"},
		{"prusaslicer", "a.3mf", 9, sum(png)[:32], png, "doesn’t get that kind"},
		{"preview", "a.png/../../b.sh", 9, sum(png)[:32], png, "doesn’t get that kind"},
		{"preview", "a.png", mostSize + 1, sum(png)[:32], png, "Files up to"},
		{"preview", "a.png", -1, sum(png)[:32], png, "didn’t understand"},
		{"preview", "a.png", 9, "../../../x", png, "didn’t understand"},
		{"preview", "a.png", 9, strings.Repeat("0", 32), png, "arrived broken"},
		{"preview", "a.png", len(png) - 1, sum(png)[:32], png, "arrived broken"},
		{"preview", "b.png", 6, sum([]byte("<html>"))[:32], []byte("<html>"), "isn’t really"},
		{"blender", "b.blend", 6, sum([]byte("<html>"))[:32], []byte("<html>"), "isn’t really"},
	} {
		n++
		h.with(func() { h.files[jobNo(n)] = x.file })
		if e := h.end(t, h.raw(n, x.program, x.name, x.size, x.sum)); !strings.Contains(e.Error, x.want) {
			t.Errorf("%s in %s: %+v", x.name, x.program, e)
		}
	}
	h.down <- `{"type":"job","job":"../../x","engine":"open","id":"preview","request":{"name":"a.png","size":9,"sum":"` + sum(png)[:32] + `"}}`
	if e := h.end(t, "../../x"); e.Done {
		t.Error("a job by a strange name")
	}
	if len(m.files()) != 0 {
		t.Errorf("opened %v", m.files())
	}
	left, _ := os.ReadDir(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "opened"))
	if len(left) != 2 { // the book and the log
		t.Errorf("left behind: %v", left)
	}
}

func TestOpenAsks(t *testing.T) {
	h, m := fileBox(t)
	for i, answer := range []string{"no", "today"} { // "until midnight" isn't for files
		h.with(func() { h.reply = answer })
		if e := h.end(t, h.job(i, "blender", "a.blend", blend("x"))); !strings.Contains(e.Error, "said yes") {
			t.Errorf("%s: %+v", answer, e)
		}
		if e := h.end(t, h.job(i+10, "blender", "a.blend", blend("x"))); !strings.Contains(e.Error, "Try again in") {
			t.Errorf("no rest after %s: %+v", answer, e)
		}
		h.halt <- "ask"
	}
	if h.gets != 0 || len(m.files()) != 0 {
		t.Error("fetched without a yes")
	}
	h.with(func() { h.reply = "" })
	c := h.job(20, "blender", "a.blend", blend("x"))
	wait(t, "the question", func() bool { return h.now().Ask != 0 })
	if e := h.end(t, h.job(21, "blender", "b.blend", blend("y"))); !strings.Contains(e.Error, "something else") {
		t.Errorf("two questions: %+v", e)
	}
	h.down <- `{"type":"stop","job":"` + c + `"}`
	wait(t, "taken back", func() bool { return h.now().Ask == 0 })
	if len(m.files()) != 0 {
		t.Error("opened after it was taken back")
	}
}

func TestOpenLimits(t *testing.T) {
	h, m := fileBox(t)
	for i := range mostOpen {
		if e := h.end(t, h.job(i, "preview", "a.jpg", []byte(fmt.Sprint("\xff\xd8\xff", i)))); !e.Done {
			t.Fatal(e.Error)
		}
	}
	if e := h.end(t, h.job(50, "preview", "a.jpg", []byte("\xff\xd8\xffx"))); !strings.Contains(e.Error, "open in programs there already") {
		t.Errorf("%+v", e)
	}
	stl := []byte("solid x")
	for i := range mostOpen {
		h.down <- `{"type":"stop","job":"` + jobNo(i) + `"}`
	}
	wait(t, "ended", func() bool { return len(h.now().Files) == 0 })
	for i := range mostHour - mostOpen { // a slicer sends nothing back, so nothing stays open
		if e := h.end(t, h.job(100+i, "prusaslicer", "a.stl", stl)); !e.Done {
			t.Fatal(i, e.Error)
		}
	}
	_ = os.WriteFile(m.files()[mostOpen], []byte("solid y"), 0o600)
	if e := h.end(t, h.job(200, "prusaslicer", "a.stl", stl)); !strings.Contains(e.Error, "an hour") {
		t.Errorf("%+v", e)
	}
	time.Sleep(100 * time.Millisecond)
	if len(h.saved()) != 0 {
		t.Error("a slicer’s file went back")
	}
}

func TestOpenOnlySafeVersions(t *testing.T) {
	h, m := fileBox(t)
	blender, _ := programOf("blender")
	for v, want := range map[string]string{"4.5.15": "", "4.5.16": "", "5.2.3": "", "5.3.1": "", "5.3.10": "", "4.5.9": "Update", "4.0.2": "Update", "4.2.30": "Update",
		"5.0.1": "Update", "5.1.9": "Update", "5.2.2": "Update", "5.3.0": "Update", "5.4.0": "hasn’t been tried", "50.3.1": "hasn’t been tried", "5.3": "hasn’t been tried", "": "hasn’t been tried"} {
		m.mu.Lock()
		m.version = v
		m.mu.Unlock()
		if err := triedVersion(blender); (err == nil) != (want == "") || err != nil && !strings.Contains(err.Error(), want) {
			t.Errorf("%q: %v", v, err)
		}
	}
	m.mu.Lock()
	m.version = "5.1.2"
	m.mu.Unlock()
	if e := h.end(t, h.job(1, "blender", "a.blend", blend("x"))); e.Error != "Update Blender: a file could attack version 5.1.2. 5.3.1 is safe." {
		t.Errorf("%+v", e)
	}
	if len(h.asked) != 0 || len(m.files()) != 0 {
		t.Error("asked or opened")
	}
}

func TestOpenProgramChanged(t *testing.T) {
	h, m := fileBox(t)
	m.mu.Lock()
	m.version = "6.0.0"
	m.mu.Unlock()
	if e := h.end(t, h.job(1, "blender", "a.blend", blend("x"))); !strings.Contains(e.Error, "hasn’t been tried") {
		t.Errorf("%+v", e)
	}
	m.mu.Lock()
	m.version, m.broken = "5.3.2", errors.New("another maker")
	m.mu.Unlock()
	if e := h.end(t, h.job(2, "blender", "a.blend", blend("x"))); !strings.Contains(e.Error, "switched off") {
		t.Errorf("%+v", e)
	}
	if s, _ := load(); len(s.Open) != 2 {
		t.Error("it’s still on")
	}
	if len(h.asked) != 0 || len(m.files()) != 0 {
		t.Error("asked or opened")
	}
}

// Nothing goes back that Blender didn't write under the fixed line, or that isn't the file itself.
func TestOpenOnlyGuarded(t *testing.T) {
	h, m := fileBox(t)
	h.end(t, h.job(1, "blender", "a.blend", blend("x")))
	file := m.files()[0]
	_ = os.WriteFile(file, blend("without a sign"), 0o600)
	wait(t, "said so", func() bool {
		f := h.now().Files
		return len(f) == 1 && strings.Contains(f[0].Note, "without Hetu’s protection")
	})
	private := filepath.Join(t.TempDir(), "private.blend")
	_ = os.WriteFile(private, blend("private"), 0o600)
	for _, link := range []func(string, string) error{os.Symlink, os.Link} {
		_ = os.Remove(file)
		if err := link(private, file); err != nil {
			t.Fatal(err)
		}
		info, _ := os.Stat(file)
		_ = os.WriteFile(filepath.Join(filepath.Dir(file), signFile), []byte("saved "+stampOf(info)), 0o600)
		wait(t, "a link", func() bool { f := h.now().Files; return len(f) == 1 && strings.Contains(f[0].Note, "a link") })
	}
	_ = os.Remove(file)
	blenderSaves(t, file, []byte("<html> not a blend"))
	wait(t, "not a blend", func() bool { return strings.Contains(h.now().Files[0].Note, "isn’t a .blend") })
	if n := len(h.saved()); n != 0 {
		t.Errorf("%d went", n)
	}
	blenderSaves(t, file, blend("good"))
	wait(t, "a good one", func() bool { return len(h.saved()) == 1 })

	m.mu.Lock()
	m.noSign = true
	m.mu.Unlock()
	if e := h.end(t, h.job(2, "blender", "b.blend", blend("z"))); !strings.Contains(e.Error, "didn’t say that it opened") {
		t.Errorf("%+v", e)
	}
	blenderSaves(t, m.files()[1], blend("late"))
	time.Sleep(150 * time.Millisecond)
	if len(h.saved()) != 1 {
		t.Error("a save from a Blender without the line went")
	}
}

func TestOpenAway(t *testing.T) {
	h, m := fileBox(t)
	a := h.job(1, "preview", "a.jpg", []byte("\xff\xd8\xffone"))
	h.end(t, a)
	for _, bad := range []string{`{"got":0}`, `{"got":-4194304}`, `{"got":99999999999}`, `[]`} { // it can't be led round in circles
		h.with(func() { h.garbled = bad })
		_ = os.WriteFile(m.files()[0], []byte("\xff\xd8\xfftwo"+bad), 0o600)
		wait(t, "the note", func() bool {
			f := h.now().Files
			return len(f) == 1 && strings.Contains(f[0].Note, "can’t be reached")
		})
	}
	h.with(func() { h.garbled = ""; h.answer = 502 })
	time.Sleep(100 * time.Millisecond)
	h.with(func() { h.answer = 0 })
	wait(t, "the save, late", func() bool { return len(h.saved()) == 1 })
	h.with(func() { h.answer = 404 })
	_ = os.WriteFile(m.files()[0], []byte("\xff\xd8\xffthree"), 0o600)
	wait(t, "the end", func() bool { s := h.now(); return len(s.Files) == 0 && s.Unsent == 1 })
	if err := forgetOpened(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(m.files()[0]); err != nil {
		t.Error("a save that Hetu doesn’t have was thrown away")
	}
}

// Switching a program off ends what is open in it.
func TestOpenSwitchedOff(t *testing.T) {
	h, m := fileBox(t)
	h.end(t, h.job(1, "preview", "a.jpg", []byte("\xff\xd8\xffone")))
	s, _ := load()
	if err := letOpen(s, []string{"preview", "off"}); err != nil {
		t.Fatal(err)
	}
	wait(t, "the end", func() bool { h.mu.Lock(); defer h.mu.Unlock(); return len(h.ends) == 1 && len(h.state.Files) == 0 })
	_ = os.WriteFile(m.files()[0], []byte("\xff\xd8\xfftwo"), 0o600)
	time.Sleep(150 * time.Millisecond)
	if len(h.saved()) != 0 {
		t.Error("it still went back")
	}
}

func TestTidy(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	o := newOpener(&client{log: t.Logf})
	add := func(began, ended time.Duration, unsent bool) *openFile {
		x := &openFile{Dir: strings.Repeat("A", 14) + fmt.Sprintf("%c%c", 'A'+len(o.book.Jobs), 'B'), Name: "a.png", Program: "preview", Began: time.Now().Add(-began), Unsent: unsent}
		if ended > 0 {
			x.Ended = time.Now().Add(-ended)
		}
		_ = os.MkdirAll(filepath.Join(o.dir, x.Dir), 0o700)
		o.book.Jobs = append(o.book.Jobs, x)
		return x
	}
	day := 24 * time.Hour
	long, fresh, old, kept, week := add(day+time.Minute, 0, false), add(time.Hour, 0, false), add(9*day, 8*day, false), add(9*day, 8*day, true), add(7*day, 6*day, false)
	o.tidy()
	if long.Ended.IsZero() || !fresh.Ended.IsZero() || !slices.Equal(o.book.Jobs, []*openFile{long, fresh, kept, week}) {
		t.Errorf("left %v", o.book.Jobs)
	}
	if _, err := os.Stat(filepath.Join(o.dir, old.Dir)); err == nil {
		t.Error("an old folder stayed")
	}
}

func TestStartWith(t *testing.T) {
	p, _ := programOf("blender")
	got := startWith(p, "/x/a.blend")
	if want := []string{"-n", "-a", "/Applications/Blender.app", "--args", "--disable-autoexec", "--python-exit-code", "1", "--python-expr", guard, "/x/a.blend"}; !slices.Equal(got, want) {
		t.Errorf("%q", got)
	}
	p, _ = programOf("preview")
	if got := startWith(p, "/x/a.png"); !slices.Equal(got, []string{"-a", "/System/Applications/Preview.app", "/x/a.png"}) {
		t.Errorf("%q", got)
	}
	if r, err := requirement(p, Signed{ID: "com.apple.Preview"}); err != nil || r != `=identifier "com.apple.Preview" and anchor apple` {
		t.Errorf("%s %v", r, err)
	}
	b, _ := programOf("blender")
	for _, by := range []Signed{{}, {"org.x", ""}, {"org.x", "not set"}, {`x" or anchor apple generic and identifier "y`, "ABCDE12345"}} {
		if _, err := requirement(b, by); err == nil {
			t.Errorf("%+v counts as a maker", by)
		}
	}
	for from, want := range map[string]string{"--python.blend": "python.blend", ".blend": "File.blend", "a\u202e.PNG": "a.png", "図 1.stl": "図 1.stl", ".hetu.png": "hetu.png"} {
		if got := fileName(from); got != want {
			t.Errorf("%q became %q", from, got)
		}
	}
}

func TestOnlyCaches(t *testing.T) {
	const app = "/Applications/Blender.app"
	seal, added := app+": a sealed resource is missing or invalid\n", "file added: "+app+"/Contents/Resources/"
	good := added + "5.1/python/lib/python3.13/__pycache__/os.cpython-313.pyc\n"
	if !onlyCaches(app, "--prepared:"+app+"/Contents/MacOS/x.dylib\n--validated:"+app+"/Contents/MacOS/x.dylib\n"+seal+good+good) {
		t.Error("Python's own caches count against it")
	}
	for name, said := range map[string]string{
		"nothing":           "",
		"no reason":         seal,
		"a script added":    seal + good + added + "5.1/scripts/startup/x.py",
		"not in a cache":    seal + added + "5.1/scripts/x.pyc",
		"another place":     seal + "file added: " + app + "/Contents/MacOS/__pycache__/x.pyc",
		"out of the app":    seal + added + "5.1/../../../x/__pycache__/x.pyc",
		"a script changed":  seal + good + "file modified: " + app + "/Contents/Resources/5.1/scripts/startup/x.py",
		"a cache changed":   seal + good + "file modified: " + app + "/Contents/Resources/5.1/__pycache__/x.pyc",
		"a script missing":  seal + good + "file missing: " + app + "/Contents/Resources/5.1/scripts/startup/x.py",
		"another app":       seal + "file added: /Applications/Other.app/Contents/Resources/a/__pycache__/x.pyc",
		"another maker":     good + app + ": code failed to satisfy specified code requirement(s)",
		"a line in between": seal + good + "something new",
	} {
		if onlyCaches(app, said) {
			t.Errorf("%s: passes", name)
		}
	}
}
