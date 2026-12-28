package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// A Hetu, or an offline program, that does as the test says.
type pretend struct {
	*httptest.Server
	mu     sync.Mutex
	list   string            // what it says at /desk/client/boards; "" is a 404
	boards map[string]string // by id
	got    []string          // the paths asked for
	offers []string
	says   strings.Builder
	down   chan string
	back   func(method, id string, body []byte) int // what it says to a board's changes; nil is a 404
}

func hetu(t *testing.T) *pretend {
	h := &pretend{boards: map[string]string{}, down: make(chan string, 9)}
	h.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		h.mu.Lock()
		h.got = append(h.got, r.URL.Path)
		back := h.back
		list, board := h.list, h.boards[strings.TrimPrefix(r.URL.Path, "/desk/client/boards/")]
		h.mu.Unlock()
		switch id, ok := strings.CutPrefix(r.URL.Path, "/desk/client/file/board/"); {
		case ok && back != nil:
			w.WriteHeader(back(r.Method, id, b))
		case r.URL.Path == "/desk/client/jobs":
			fmt.Fprint(w, "data: {\"type\":\"hello\",\"name\":\"Mac\"}\n\n")
			for w.(http.Flusher).Flush(); ; w.(http.Flusher).Flush() {
				select {
				case x := <-h.down:
					fmt.Fprintf(w, "data: %s\n\n", x)
				case <-r.Context().Done():
					return
				}
			}
		case r.URL.Path == "/desk/client/offer":
			h.mu.Lock()
			h.offers = append(h.offers, string(b))
			h.mu.Unlock()
			fmt.Fprint(w, "{}")
		case r.URL.Path == "/desk/client/say":
			h.mu.Lock()
			h.says.Write(b)
			h.mu.Unlock()
			fmt.Fprint(w, "{}")
		case r.URL.Path == "/desk/client/boards" && list != "":
			fmt.Fprint(w, list)
		case board != "":
			fmt.Fprint(w, board)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(func() { h.CloseClientConnections(); h.Close() })
	return h
}

func (h *pretend) set(list string, boards map[string]string) {
	h.mu.Lock()
	h.list, h.boards = list, boards
	h.mu.Unlock()
	h.down <- `{"type":"boards"}`
}

func (h *pretend) asked(path string) (n int) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, p := range h.got {
		if p == path {
			n++
		}
	}
	return n
}

func until(t *testing.T, what string, f func() bool) {
	t.Helper()
	for end := time.Now().Add(10 * time.Second); !f(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("it never happened: %s", what)
		}
	}
}

func run(t *testing.T, s Settings) (home string) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancel(context.Background())
	over := make(chan error)
	go func() { over <- stay(ctx, s, t.Logf, nil, nil, nil) }()
	t.Cleanup(func() { stop(); <-over })
	home, _ = homeDir()
	return home
}

func TestKeepBoards(t *testing.T) {
	h := hetu(t)
	h.list, h.boards = `{"boards":[{"id":"one","stamp":"1"},{"id":"../../out","stamp":"1"},{"id":"ONE","stamp":"1"},{"id":"bad","stamp":"1"}]}`,
		map[string]string{"one": `{"a":1}`, "../../out": `{}`, "ONE": `{}`, "bad": `not json`}
	s := Settings{Hetu: h.URL, Name: "Mac", Token: "t", Boards: true}
	home := run(t, s)
	file := func(id string) string {
		b, _ := os.ReadFile(filepath.Join(home, "boards", id+".json"))
		return string(b)
	}
	until(t, "a board is kept", func() bool { return file("one") == `{"a":1}` })
	if info, _ := os.Stat(filepath.Join(home, "boards", "one.json")); info.Mode().Perm() != 0o600 {
		t.Error("only this person reads it")
	}
	until(t, "the whole list is done", func() bool { _, err := os.Stat(filepath.Join(home, "stamps.json")); return err == nil })
	if files, _ := os.ReadDir(filepath.Join(home, "boards")); len(files) != 1 {
		t.Errorf("only the good one, not %v", files)
	}
	if h.asked("/desk/client/boards/../../out") != 0 {
		t.Error("an id that isn’t one is never asked for")
	}

	h.set("", nil) // an older Hetu
	until(t, "the list is asked for again", func() bool { return h.asked("/desk/client/boards") >= 2 })
	h.set(`{"error":"x"}`, nil)
	until(t, "and again", func() bool { return h.asked("/desk/client/boards") >= 3 })
	if file("one") == "" {
		t.Error("no list changes nothing")
	}
	h.set(`{"boards":[{"id":"one","stamp":"1"},{"id":"two","stamp":"1"},{"id":"big","stamp":"1"}]}`,
		map[string]string{"one": `{"a":2}`, "two": `{}`, "big": `"` + strings.Repeat("x", maxBoard) + `"`})
	until(t, "a second one is kept", func() bool { return file("two") != "" })
	if file("one") != `{"a":1}` || h.asked("/desk/client/boards/one") != 1 {
		t.Error("the same stamp isn’t fetched again")
	}
	until(t, "the big one was tried", func() bool { return h.asked("/desk/client/boards/big") == 1 })
	h.set(`{"boards":[{"id":"one","stamp":"2"},{"id":"big","stamp":"1"}]}`, map[string]string{"one": `{"a":2}`, "big": `{}`})
	until(t, "the new one takes its place, and what isn’t listed goes", func() bool { return file("one") == `{"a":2}` && file("two") == "" })
	if h.asked("/desk/client/boards/big") != 1 || file("big") != "" {
		t.Error("one that was too big isn’t tried again")
	}

	s.Boards = false
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	until(t, "switched off, the copies go", func() bool { _, err := os.Stat(home); return os.IsNotExist(err) })
	until(t, "Hetu hears that it keeps none now", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return strings.Contains(h.offers[len(h.offers)-1], `"keeps":false`)
	})
	h.mu.Lock()
	defer h.mu.Unlock()
	if !strings.Contains(h.offers[0], `"keeps":true`) {
		t.Errorf("Hetu hears whether it keeps boards: %v", h.offers)
	}
}

func TestBoardsAreOffAtFirst(t *testing.T) {
	h := hetu(t)
	h.list, h.boards = `{"boards":[{"id":"one","stamp":"1"}]}`, map[string]string{"one": `{}`}
	home := run(t, Settings{Hetu: h.URL, Token: "t"})
	h.down <- `{"type":"boards"}`
	time.Sleep(300 * time.Millisecond)
	if _, err := os.Stat(home); h.asked("/desk/client/boards") != 0 || !os.IsNotExist(err) {
		t.Error("Hetu can’t switch it on")
	}
}

func TestRemovedTakesTheCopiesAway(t *testing.T) {
	h := hetu(t)
	h.list, h.boards = `{"boards":[{"id":"one","stamp":"1"}]}`, map[string]string{"one": `{}`}
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	s := Settings{Hetu: h.URL, Token: "t", Boards: true}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	over := make(chan error)
	go func() { over <- start(context.Background(), s, false, false, false) }()
	until(t, "it's kept", func() bool { return keptBoards() == 1 })
	h.down <- `{"type":"removed"}`
	if err := <-over; err == nil {
		t.Error("removed is a failure")
	}
	if home, _ := homeDir(); keptBoards() != 0 {
		t.Errorf("%s is still there", home)
	}
}

func TestHomeLine(t *testing.T) {
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/chat/completions" {
			w.Header().Set("content-type", "text/event-stream")
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"from here\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
			return
		}
		fmt.Fprint(w, `{"data":[{"id":"small"}]}`)
	}))
	defer model.Close()
	h, off := hetu(t), hetu(t)
	home := run(t, Settings{Hetu: h.URL, Token: "t", Boards: true, Places: []string{model.URL}, Shared: []Shared{{ID: "small", Place: model.URL, Model: "small"}}})
	if err := os.MkdirAll(home, 0o700); err != nil {
		t.Fatal(err)
	}
	put := func(at string, mode os.FileMode) {
		b, _ := json.Marshal(map[string]string{"hetu": at, "id": "x", "name": "Here", "token": "fresh"})
		_ = os.Remove(filepath.Join(home, "line.json"))
		if err := os.WriteFile(filepath.Join(home, "line.json"), b, mode); err != nil {
			t.Fatal(err)
		}
	}
	for _, bad := range []string{"https://hetu.example.com", "http://10.0.0.1:80", "http://127.0.0.1:80@example.com", strings.Replace(off.URL, "127.0.0.1", "localhost", 1)} {
		if put(bad, 0o600); func() bool { _, ok := lineIn(home); return ok }() {
			t.Errorf("%s isn’t this computer’s offline program", bad)
		}
	}
	if put(off.URL, 0o644); func() bool { _, ok := lineIn(home); return ok }() {
		t.Error("a file others can read doesn’t count")
	}
	put(off.URL, 0o600)
	heard := func(p *pretend, what string) func() bool {
		return func() bool { p.mu.Lock(); defer p.mu.Unlock(); return strings.Contains(p.says.String(), what) }
	}
	offered := func() bool { off.mu.Lock(); defer off.mu.Unlock(); return len(off.offers) > 0 }
	until(t, "the offline program hears what is shared", offered)
	ask := func(id string) string {
		return `{"type":"job","job":"` + id + `","engine":"model","id":"small","request":{"messages":[{"role":"user","content":"Hi"}]}}`
	}
	off.down <- ask("a")
	until(t, "its job is answered", heard(off, "from here"))
	if off.asked("/desk/client/boards") != 0 {
		t.Error("nothing is kept from the offline program")
	}
	off.down <- `{"type":"removed"}`
	h.down <- ask("b")
	until(t, "Hetu’s own line goes on without it", heard(h, "from here"))
	if heard(h, `"a"`)() {
		t.Error("an answer goes only where it was asked")
	}
}

func TestHomeLineGivesUp(t *testing.T) {
	h, off := hetu(t), hetu(t)
	home := run(t, Settings{Hetu: h.URL, Token: "t", Boards: true})
	if err := os.MkdirAll(home, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, "line.json"), []byte(`{"hetu":"`+off.URL+`","token":"old"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	until(t, "it connects", func() bool { return off.asked("/desk/client/jobs") > 0 })
	at := off.Listener.Addr().String()
	off.CloseClientConnections()
	off.Close() // a crash: its file stays
	time.Sleep(9 * time.Second)
	next, err := net.Listen("tcp", at)
	if err != nil {
		t.Skip("another program has that port already")
	}
	defer next.Close()
	// Something else shared is told at once to every line that's still there.
	if err := save(Settings{Hetu: h.URL, Token: "t", Boards: true, Shared: []Shared{{ID: "new", Place: "http://127.0.0.1:1", Model: "new"}}}); err != nil {
		t.Fatal(err)
	}
	until(t, "Hetu hears it", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return strings.Contains(h.offers[len(h.offers)-1], "new")
	})
	_ = next.(*net.TCPListener).SetDeadline(time.Now().Add(9 * time.Second))
	if c, err := next.Accept(); err == nil {
		c.Close()
		t.Error("whoever gets the port next isn’t called")
	}
}

func TestLater(t *testing.T) {
	for _, x := range []struct {
		a, b string
		want bool
	}{{"0.3.1", "0.3.0", true}, {"0.10.0", "0.9.9", true}, {"0.2.0", "0.3.0", false}, {"0.3.0", "0.3.0\n", false}, {"", "0.3.0", false}, {"9.9.x", "0.3.0", false}, {"9", "0.3.0", false}} {
		if later(x.a, x.b) != x.want {
			t.Errorf("%q after %q: want %v", x.a, x.b, x.want)
		}
	}
}
