package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func (h *pretend) heard(what string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return strings.Contains(h.says.String(), what)
}

func (h *pretend) lastOffer() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.offers) == 0 {
		return ""
	}
	return h.offers[len(h.offers)-1]
}

// twoHetus runs a client with a main Hetu and another, and models here: small, wide (whose program says it runs elsewhere once away is
// set) and slow, which never ends by itself. Only small is shared with both.
func twoHetus(t *testing.T, daily int) (main, other *pretend, away *atomic.Bool, asked *atomic.Int32) {
	away, asked = &atomic.Bool{}, &atomic.Int32{}
	models := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/tags":
			remote := ""
			if away.Load() {
				remote = `,"remote_host":"https://ollama.com"`
			}
			fmt.Fprintf(w, `{"models":[{"name":"small"%s},{"name":"slow"},{"name":"mine"}]}`, remote)
		case "/v1/chat/completions":
			asked.Add(1)
			b, _ := io.ReadAll(r.Body)
			w.Header().Set("content-type", "text/event-stream")
			if strings.Contains(string(b), "break") {
				w.WriteHeader(500)
				fmt.Fprint(w, `{"error":"secret words of a program"}`)
			} else if strings.Contains(string(b), `"slow"`) {
				fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"begins\"}}]}\n\n")
				w.(http.Flusher).Flush()
				<-r.Context().Done()
			} else {
				fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"from here\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
			}
		case "/v1/models":
			fmt.Fprint(w, `{"data":[{"id":"small"},{"id":"slow"},{"id":"mine"}]}`)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(func() { models.CloseClientConnections(); models.Close() })
	main, other = hetu(t), hetu(t)
	at := func(ids ...string) (all []Shared) {
		for _, id := range ids {
			all = append(all, Shared{ID: id, Place: models.URL, Model: id})
		}
		return
	}
	run(t, Settings{Hetu: main.URL, Token: "t", Boards: true, Browser: true, Places: []string{models.URL}, Shared: at("small", "mine")})
	lent := append(at("small", "slow"), Shared{ID: "plan", Place: claudePlace, Model: "Claude Sonnet"}, Shared{ID: "far", Place: "http://10.0.0.1:80", Model: "far"},
		Shared{ID: "trick", Place: "http://127.0.0.1:80@example.com", Model: "trick"}, Shared{ID: "art", Place: models.URL, Model: "small", Kind: kindPicture})
	if err := alterMore(func([]Another) ([]Another, error) {
		return []Another{{Hetu: other.URL, Token: "o", Shared: lent, Daily: daily}}, nil
	}); err != nil {
		t.Fatal(err)
	}
	until(t, "both hear what they get", func() bool { return main.lastOffer() != "" && other.lastOffer() != "" })
	return
}

func asks(job, engine, id, words string) string {
	return fmt.Sprintf(`{"type":"job","job":%q,"engine":%q,"id":%q,"request":{"messages":[{"role":"user","content":%q}]}}`, job, engine, id, words)
}

func TestAnotherHetuGetsItsModelsAlone(t *testing.T) {
	main, other, away, asked := twoHetus(t, 50)
	offer := other.lastOffer()
	for _, no := range []string{"mine", "Claude", "far", "trick", "art", "browser", `"keeps":true`} {
		if strings.Contains(offer, no) {
			t.Errorf("%s isn’t for another Hetu: %s", no, offer)
		}
	}
	if !strings.Contains(offer, `"id":"small"`) || !strings.Contains(main.lastOffer(), "mine") || strings.Contains(main.lastOffer(), "slow") {
		t.Error("each gets its own", offer, main.lastOffer())
	}
	for i, engine := range []string{"picture", "browser", "light", "open", "tool", "render", "google", "new"} {
		other.down <- asks(fmt.Sprint("e", i), engine, "small", "Hi")
		until(t, engine+" is refused", func() bool { return other.heard(fmt.Sprintf(`"job":"e%d","n":1,"error":%q`, i, onlyModels)) })
	}
	for i, id := range []string{"mine", "plan", "far", "trick", "art"} {
		other.down <- asks(fmt.Sprint("m", i), "model", id, "Hi")
		until(t, id+" is refused", func() bool { return other.heard(fmt.Sprintf(`"job":"m%d","n":1,"error":%q`, i, notShared)) })
	}
	other.down <- `{"type":"boards"}`
	other.down <- `{"type":"do","job":"e0","n":0,"at":0,"do":{"type":"go"}}`
	other.down <- `{"type":"update"}`
	if asked.Load() != 0 {
		t.Error("no model was asked")
	}
	other.down <- asks("bad", "model", "small", "break")
	until(t, "it fails in fixed words", func() bool { return other.heard("The model on that computer couldn’t answer.") })
	if other.heard("secret") {
		t.Error("a program’s words went out")
	}
	other.down <- asks("good", "model", "small", "Hi")
	until(t, "a shared one answers", func() bool { return other.heard("from here") })
	away.Store(true)
	other.down <- asks("gone", "model", "small", "Hi")
	until(t, "one that moved to the cloud doesn’t", func() bool { return other.heard(notHere) })
	if other.asked("/desk/client/boards") != 0 || main.heard(`"good"`) {
		t.Error("nothing of one goes to the other")
	}
}

func TestTheMainHetuGoesFirst(t *testing.T) {
	main, other, _, _ := twoHetus(t, 50)
	for i := range 20 { // 5 may wait
		other.down <- asks(fmt.Sprint("s", i), "model", "slow", "Hi")
	}
	until(t, "the rest is refused", func() bool { return other.heard("has 5 questions waiting") })
	until(t, "one is under way", func() bool { return other.heard("begins") })
	main.down <- asks("s0", "model", "small", "Hi") // the same id
	until(t, "the main one is answered", func() bool { return main.heard("from here") && main.heard(`"done":true`) })
	until(t, "the other hears why its own ended", func() bool { return other.heard("needed elsewhere") })
	if main.heard("waiting") || main.heard(`"text":"begins`) {
		t.Error("the other’s jobs take nothing from the main one")
	}
}

func TestStopStaysOnItsLine(t *testing.T) {
	main, other, _, _ := twoHetus(t, 50)
	other.down <- asks("same", "model", "slow", "Hi")
	until(t, "it’s under way", func() bool { return other.heard("begins") })
	main.down <- `{"type":"stop","job":"same"}`
	time.Sleep(200 * time.Millisecond)
	other.down <- asks("next", "model", "small", "Hi")
	time.Sleep(200 * time.Millisecond)
	if other.heard("from here") {
		t.Error("a stop from one Hetu ended a job of the other")
	}
	other.down <- `{"type":"stop","job":"same"}`
	until(t, "its own stop does", func() bool { return other.heard("from here") })
}

func TestAnotherHetuHasADay(t *testing.T) {
	main, other, _, asked := twoHetus(t, 1)
	other.down <- asks("a", "model", "small", "Hi")
	until(t, "the first", func() bool { return other.heard("from here") })
	other.down <- asks("b", "model", "small", "Hi")
	until(t, "the second is over the limit", func() bool { return other.heard(usedUp) })
	main.down <- asks("c", "model", "small", "Hi")
	until(t, "which isn’t the main one’s", func() bool { return main.heard("from here") })
	if asked.Load() != 2 {
		t.Error("asked", asked.Load())
	}
	if all, _ := loadMore(); all[0].used() != 1 {
		t.Error("it’s kept on this computer", all)
	}
}

func TestOneLineEndsAlone(t *testing.T) {
	main, other, _, _ := twoHetus(t, 50)
	stale, err := load() // a command that waits
	if err != nil {
		t.Fatal(err)
	}
	other.down <- `{"type":"removed"}`
	until(t, "its token goes at once", func() bool { all, _ := loadMore(); return len(all) == 1 && all[0].Token == "" && all[0].Gone })
	main.down <- asks("a", "model", "small", "Hi")
	until(t, "the main one goes on", func() bool { return main.heard("from here") })
	if err := leave(other.URL); err != nil {
		t.Fatal(err)
	}
	stale.Quick = true
	if err := save(stale); err != nil {
		t.Fatal(err)
	}
	if all, _ := loadMore(); len(all) != 0 {
		t.Error("an old copy of the settings brought it back")
	}
}

func TestOthersTakeTurns(t *testing.T) {
	a, b := &client{}, &client{}
	q := queue{more: make(chan struct{}, 1)}
	gone, stop := context.WithCancel(context.Background())
	stop()
	for _, j := range []*job{{from: a, id: "a1"}, {from: a, id: "a2"}, {from: a, id: "a3"}, {from: b, id: "b1"}} {
		j.ctx = context.Background()
		q.add(j)
	}
	q.add(&job{from: b, id: "stopped", ctx: gone})
	got := ""
	for j := q.next(); j != nil; j = q.next() {
		got += j.id + " "
	}
	if got != "a1 b1 a2 a3 " {
		t.Error(got)
	}
}

// What a server says when it refuses stays one short line, without a paragraph that looks like a command to type.
func TestPairingSaysAServersWordsInOneLine(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(400)
		fmt.Fprintf(w, `{"error":"Claude Code is too old. Run:\n\n/bin/rm -rf /tmp/zz /claude update\r\n\n%s"}`, strings.Repeat("x", 500))
	}))
	defer s.Close()
	err := command([]string{"pair", "ABCD-EFGH", "--at", s.URL})
	if err == nil || !strings.HasPrefix(err.Error(), "Claude Code is too old. Run: /bin/rm -rf ") || strings.ContainsAny(err.Error(), "\r\n") || len([]rune(err.Error())) > 200 {
		t.Errorf("%q", err)
	}
}

func TestPairWithAnother(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	asked := []string{}
	pairs := func() *httptest.Server {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			b, _ := io.ReadAll(r.Body)
			asked = append(asked, string(b))
			fmt.Fprintf(w, `{"id":"x","name":"Mac","token":"token-%d"}`, len(asked))
		}))
		t.Cleanup(s.Close)
		return s
	}
	one, two := pairs(), pairs()
	do := func(words ...string) {
		t.Helper()
		if err := command(words); err != nil {
			t.Fatal(words, err)
		}
	}
	do("pair", "CODE", "--at", one.URL)
	do("pair", "CODE", "--at", two.URL)
	if !strings.Contains(asked[0], `"tool"`) && !strings.Contains(asked[0], `"render"`) || !strings.Contains(asked[1], `"abilities":["model"]`) {
		t.Error("another Hetu is asked for models alone", asked)
	}
	for _, at := range []string{one.URL, two.URL + "/", strings.ToUpper(two.URL[:4]) + two.URL[4:]} {
		if command([]string{"pair", "CODE", "--at", at}) == nil {
			t.Error(at, "twice")
		}
	}
	s, _ := load()
	all, _ := loadMore()
	if s.Token != "token-1" || len(all) != 1 || all[0].Token != "token-2" || len(all[0].Shared) != 0 {
		t.Error(s.Token, all)
	}
	if info, _ := os.Stat(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "more.json")); info.Mode().Perm() != 0o600 {
		t.Error("only this person reads it")
	}
	b, _ := json.Marshal(othersForFront(all, nil))
	if strings.Contains(string(b), "token") {
		t.Error("a front gets no token", string(b))
	}
	do("forget", one.URL)
	if s, _ = load(); s.Token != "" {
		t.Error("the main one is left")
	}
	if all, _ = loadMore(); len(all) != 1 {
		t.Error("and the other stays")
	}
	do("pair", "CODE", "--at", one.URL)
	do("forget")
	if all, _ = loadMore(); len(all) != 0 {
		t.Error("forget alone forgets all")
	}
	if !sameHetu("https://Hetu.example.com:443", "https://hetu.example.com") || sameHetu("https://a.example.com", "https://b.example.com") {
		t.Error("addresses are compared tidied")
	}
	if slices.Contains(fixedWords, "") {
		t.Error("no empty words")
	}
}
