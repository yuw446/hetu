package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// modelsHere runs four models; far's program says that it runs elsewhere.
func modelsHere(t *testing.T) (at string, asked *atomic.Int32) {
	asked = &atomic.Int32{}
	h := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/tags":
			fmt.Fprint(w, `{"models":[{"name":"small"},{"name":"mine"},{"name":"moved","remote_host":"https://ollama.com"},{"name":"far","remote_host":"https://ollama.com"}]}`)
		case "/v1/models":
			fmt.Fprint(w, `{"data":[{"id":"small"},{"id":"mine"},{"id":"moved"},{"id":"far"}]}`)
		case "/v1/chat/completions":
			asked.Add(1)
			w.Header().Set("content-type", "text/event-stream")
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"from here\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(func() { h.CloseClientConnections(); h.Close() })
	return h.URL, asked
}

func shares(at string, ids ...string) (all []Shared) {
	for _, id := range ids {
		all = append(all, Shared{ID: id, Place: at, Model: id})
	}
	return
}

func keepOwn(t *testing.T, o Own) {
	t.Helper()
	if err := alterOwn(func(now *Own) error { *now = o; return nil }); err != nil {
		t.Fatal(err)
	}
}

// opens is the program for a folder starting: it leaves its line there.
func (h *pretend) opens(t *testing.T, folder string) {
	t.Helper()
	if err := os.MkdirAll(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(map[string]string{"hetu": h.URL, "id": "x", "name": "Here", "token": "fresh"})
	if err := os.WriteFile(filepath.Join(folder, "line.json"), b, 0o600); err != nil {
		t.Fatal(err)
	}
}

func (h *pretend) calls() int { h.mu.Lock(); defer h.mu.Unlock(); return len(h.got) }

func TestOwnBoardsBesideAHetu(t *testing.T) {
	at, asked := modelsHere(t)
	main, copies, own := hetu(t), hetu(t), hetu(t)
	home := run(t, Settings{Hetu: main.URL, Token: "t", Boards: true, Browser: true, Shared: shares(at, "small")})
	picked := append(shares(at, "mine", "moved"), Shared{ID: "plan", Place: claudePlace, Model: "Claude Sonnet"},
		Shared{ID: "net", Place: "http://10.0.0.1:80", Model: "net"}, Shared{ID: "art", Place: at, Model: "small", Kind: kindPicture})
	keepOwn(t, Own{On: true, Shared: picked})
	mine, _ := mineDir()
	copies.opens(t, home)
	own.opens(t, mine)
	board := filepath.Join(mine, "home.db")
	if err := os.WriteFile(board, []byte("a board"), 0o600); err != nil {
		t.Fatal(err)
	}
	until(t, "all three hear what they get", func() bool { return main.lastOffer() != "" && copies.lastOffer() != "" && own.lastOffer() != "" })
	for _, no := range []string{"moved", "Claude", "net", "art", "small", "browser", `"can"`, `"keeps":true`} {
		if strings.Contains(own.lastOffer(), no) {
			t.Errorf("%s isn’t for these boards: %s", no, own.lastOffer())
		}
	}
	if !strings.Contains(own.lastOffer(), `"id":"mine"`) || strings.Contains(main.lastOffer(), "mine") || strings.Contains(copies.lastOffer(), "mine") {
		t.Error("their list is theirs alone:", own.lastOffer(), main.lastOffer(), copies.lastOffer())
	}

	for i, engine := range []string{"picture", "browser", "light", "open", "tool", "render", "google", "agent", "keep", "still", "new"} {
		own.down <- asks(fmt.Sprint("e", i), engine, "mine", "Hi")
		until(t, engine+" is refused", func() bool { return own.heard(fmt.Sprintf(`"job":"e%d","n":1,"error":"Boards on this computer`, i)) })
	}
	for i, id := range []string{"small", "plan", "net", "art"} {
		own.down <- asks(fmt.Sprint("m", i), "model", id, "Hi")
		until(t, id+" is refused", func() bool { return own.heard(fmt.Sprintf(`"job":"m%d","n":1,"error":%q`, i, notShared)) })
	}
	own.down <- asks("away", "model", "moved", "Hi")
	until(t, "one that runs elsewhere is refused", func() bool { return own.heard(notHere) })
	for _, h := range []*pretend{main, copies} {
		h.down <- asks("x", "model", "mine", "Hi")
		until(t, "a Hetu can’t use their model", func() bool { return h.heard(`"job":"x","n":1,"error"`) })
	}
	if asked.Load() != 0 {
		t.Error("no model was asked")
	}
	main.down <- `{"type":"forget","chats":["mine","../mine"]}`
	own.down <- asks("x", "model", "mine", "Hi") // the same id
	until(t, "theirs answers", func() bool { return own.heard("from here") })
	if main.heard("from here") || copies.heard("from here") || own.asked("/desk/client/boards") != 0 {
		t.Error("nothing goes from one to another")
	}

	// Switching copies off, and being removed, leaves them.
	if err := alter(func(s *Settings) error { s.Boards = false; return nil }); err != nil {
		t.Fatal(err)
	}
	until(t, "the copies go", func() bool { _, err := os.Stat(home); return os.IsNotExist(err) })
	s, _ := load()
	if err := forget(s, false); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(board); string(b) != "a board" {
		t.Error("forget took the boards that live here")
	}
	if o, _ := loadOwn(); !o.On || len(o.Shared) != len(picked) {
		t.Error("forget took their list:", o)
	}
}

func TestAlone(t *testing.T) {
	at, _ := modelsHere(t)
	main, copies, own := hetu(t), hetu(t), hetu(t)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	if err := start(t.Context(), Settings{}, false, false, false); err == nil {
		t.Fatal("it starts without a Hetu only once someone chose that")
	}
	home, _ := homeDir()
	mine, _ := mineDir()
	// This computer was removed from its Hetu: the old token is still here.
	was := Settings{Hetu: main.URL, ID: "pc", Token: "old", Shared: shares(at, "small"), Boards: true, Figures: true}
	if err := save(was); err != nil {
		t.Fatal(err)
	}
	keepOwn(t, Own{On: true, Shared: shares(at, "mine")})
	copies.opens(t, home)
	own.opens(t, mine)
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	var mu sync.Mutex
	states := []string{}
	tell := func(s State) { mu.Lock(); states = append(states, s.State); mu.Unlock() }
	halt, over := make(chan string), make(chan error, 1)
	go func() { over <- stayAlone(ctx, "old", t.Logf, tell, halt) }()
	until(t, "the program hears its models", func() bool { return strings.Contains(own.lastOffer(), "mine") })
	for _, press := range []string{"close", "lights", "tools", "render", "agents", "asleep", "awake", "ask", "end x", "once 1", "stop"} {
		halt <- press // what isn't running can't be stopped, and nothing breaks
	}
	own.down <- asks("a", "model", "mine", "Hi")
	until(t, "it’s answered", func() bool { return own.heard("from here") })
	time.Sleep(look + look/2)
	if main.calls() != 0 || copies.calls() != 0 {
		t.Error("without a Hetu nothing is called but the program for these boards")
	}
	if err := alter(func(s *Settings) error { s.Token = "new"; return nil }); err != nil {
		t.Fatal(err)
	}
	if why := <-over; why != errPaired {
		t.Error("it ends once this computer is paired:", why)
	}
	mu.Lock()
	defer mu.Unlock()
	if slices.ContainsFunc(states, func(s string) bool { return s != "alone" }) || len(states) == 0 {
		t.Error("a front sees it’s alone:", states)
	}
}

func TestPairingWhileAlone(t *testing.T) {
	main := hetu(t)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	keepOwn(t, Own{On: true})
	ctx, stop := context.WithCancel(t.Context())
	over := make(chan error, 1)
	go func() { over <- start(ctx, Settings{}, false, false, false) }()
	time.Sleep(300 * time.Millisecond)
	if err := save(Settings{Hetu: main.URL, Token: "t"}); err != nil {
		t.Fatal(err)
	}
	until(t, "it goes on with that Hetu", func() bool { return main.asked("/desk/client/jobs") == 1 })
	stop()
	if err := <-over; err != nil {
		t.Error(err)
	}
}

func TestNewsWithoutAHetu(t *testing.T) {
	first, a := newSigner(t)
	other, _ := newSigner(t)
	oldKeys, oldSystem, oldVersion, oldFrom := updateKeys, thisSystem, version, newsFrom
	updateKeys, thisSystem, version = a, "mac-arm64", "0.5.9\n"
	defer func() { updateKeys, thisSystem, version, newsFrom = oldKeys, oldSystem, oldVersion, oldFrom }()
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	app, by, status, asked := []byte("an app"), first, 200, []string{}
	h := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("authorization") != "" || r.Header.Get("cookie") != "" {
			t.Error("it says who asks")
		}
		asked = append(asked, r.URL.RequestURI())
		if w.WriteHeader(status); status != 200 {
			return
		}
		if r.URL.Path == "/desk/client/update" {
			text := words("0.5.10", app)
			_ = json.NewEncoder(w).Encode(map[string]any{"text": text, "sig": signWith(t, by, text)})
			return
		}
		_, _ = w.Write(app)
	}))
	defer h.Close()
	c := &client{log: t.Logf}
	c.main = c
	c.ctx, c.end = context.WithCancelCause(t.Context())
	again := func() Own {
		_ = alterOwn(func(o *Own) error { o.Asked = "2026-01-01"; return nil })
		c.askNews()
		o, _ := loadOwn()
		return o
	}

	if err := update(t.Context(), Settings{}, nil); err == nil || len(asked) != 0 {
		t.Error("nothing is asked before someone chose to use this computer alone")
	}
	keepOwn(t, Own{On: true})
	newsFrom = "http://127.0.0.1:1"
	if c.askNews(); func() bool { o, _ := loadOwn(); return o.Asked != "" }() {
		t.Error("nobody heard it, so it may ask again today")
	}
	newsFrom = h.URL
	status = 401
	if o := again(); o.Newer != "" || o.Asked == "2026-01-01" {
		t.Error("an older Hetu has nothing new, and counts as asked:", o)
	}
	status, by = 200, other
	if o := again(); o.Newer != "" {
		t.Error("one that isn’t signed by us isn’t news")
	}
	by = first
	if o := again(); o.Newer != "0.5.10" {
		t.Error("a newer one is:", o)
	}
	n := len(asked)
	c.askNews()
	if c.askNews(); len(asked) != n {
		t.Error("once a day at most")
	}
	if asked[0] != "/desk/client/update" {
		t.Error("nothing about this computer is sent:", asked[0])
	}
	for _, args := range [][]string{{"0.5.10", t.TempDir()}, {"--alone", "0.5.10", t.TempDir()}} {
		s := Settings{}
		if args[0] == "--alone" { // it was removed from a Hetu, whose token must not go along
			s = Settings{Hetu: "http://127.0.0.1:1", Token: "old"}
		}
		if err := update(t.Context(), s, args); err != nil {
			t.Error("it can be fetched:", err)
		}
	}
}

func TestDeleteOwnBoards(t *testing.T) {
	own := hetu(t)
	at, _ := modelsHere(t)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	s := Settings{Places: []string{at}, Shared: shares(at, "small")}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	do := func(args ...string) error { return setOwn(t.Context(), s, args) }
	if err := do("on"); err != nil {
		t.Fatal(err)
	}
	if err := do("share", "mine"); err != nil {
		t.Fatal(err)
	}
	for _, no := range []string{"far", "nothing", ""} {
		if do("share", no) == nil {
			t.Errorf("%q can’t be shared", no)
		}
	}
	if err := do("share", "small"); err != nil {
		t.Fatal(err)
	}
	if err := do("unshare", "small"); err != nil {
		t.Fatal(err)
	}
	if o, _ := loadOwn(); len(o.Shared) != 1 || o.Shared[0].Model != "mine" {
		t.Error("the list has what was chosen:", o)
	}
	if now, _ := load(); len(now.Shared) != 1 || now.Shared[0].Model != "small" {
		t.Error("what a Hetu may use is another list:", now.Shared)
	}
	mine, _ := mineDir()
	home, _ := homeDir()
	own.opens(t, mine)
	own.opens(t, home)
	if do("delete") == nil {
		t.Error("not while they’re open")
	}
	own.CloseClientConnections()
	own.Close() // a crash leaves its file
	if err := do("delete"); err != nil {
		t.Error(err)
	}
	if _, err := os.Stat(mine); !os.IsNotExist(err) {
		t.Error("they’re still there")
	}
	if _, err := os.Stat(home); err != nil {
		t.Error("the copies of a Hetu’s boards are another matter")
	}
	if o, _ := loadOwn(); o.On || len(o.Shared) != 0 {
		t.Error("and their list goes:", o)
	}
}
