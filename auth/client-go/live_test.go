package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// A pretend browser: it repeats what it's told as events, and shows what the test gives it.
type pretendBrowser struct {
	mu     sync.Mutex
	off    bool
	open   []Live
	ends   int
	slow   time.Duration // to close
	failed error
}

func (p *pretendBrowser) Offers(context.Context, Settings) []Offer {
	p.mu.Lock()
	defer p.mu.Unlock()
	return []Offer{{ID: "browser", Name: "Chrome", On: !p.off}}
}

func (p *pretendBrowser) Live(ctx context.Context, _ Settings, _ string, l Live) error {
	p.mu.Lock()
	failed := p.failed
	p.open = append(p.open, l)
	p.mu.Unlock()
	if failed != nil {
		return failed
	}
	l.Ready()
	for {
		select {
		case <-ctx.Done():
			time.Sleep(p.slow)
			p.mu.Lock()
			p.ends++
			p.mu.Unlock()
			return ctx.Err()
		case d := <-l.Do:
			l.Tell(Event{Kind: "did", Text: string(d)})
		}
	}
}

func (p *pretendBrowser) last(t *testing.T, n int) Live {
	t.Helper()
	wait(t, "browser "+fmt.Sprint(n), func() bool { p.mu.Lock(); defer p.mu.Unlock(); return len(p.open) >= n })
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.open[n-1]
}

func (p *pretendBrowser) ended() int { p.mu.Lock(); defer p.mu.Unlock(); return p.ends }

func wait(t *testing.T, what string, f func() bool) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); !f(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("never: %s", what)
		}
	}
}

// A Hetu that keeps what it's told, and answers a picture as the test says.
type liveHetu struct {
	*httptest.Server
	mu       sync.Mutex
	says     []said
	pictures []string
	answer   int
	hold     chan struct{} // if set, a picture is answered only once this gives
	posting  int
	most     int
	down     chan string
	hangUp   chan struct{}
	offers   string
}

func (h *liveHetu) said(f func(said) bool) (n int) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, s := range h.says {
		if f(s) {
			n++
		}
	}
	return n
}

func (h *liveHetu) did() (all []string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, s := range h.says {
		if s.Event != nil {
			all = append(all, s.Event.Text)
		}
	}
	return all
}

// liveBox answers every question with "once".
func liveBox(t *testing.T) (h *liveHetu, p *pretendBrowser, halt chan string, stop context.CancelFunc, states func() int) {
	h, p, halt, stop, state := askBox(t, "once")
	return h, p, halt, stop, func() int { return state().Live }
}

// askBox answers what this computer is asked, unless answer is "".
func askBox(t *testing.T, answer string) (h *liveHetu, p *pretendBrowser, halt chan string, stop context.CancelFunc, state func() State) {
	p = &pretendBrowser{}
	liveEngines["browser"] = p
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	h = &liveHetu{answer: 200, down: make(chan string, 999), hangUp: make(chan struct{})}
	h.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/desk/client/jobs":
			fmt.Fprint(w, "data: {\"type\":\"hello\",\"name\":\"Mac\"}\n\n")
			for w.(http.Flusher).Flush(); ; w.(http.Flusher).Flush() {
				select {
				case x := <-h.down:
					fmt.Fprintf(w, "data: %s\n\n", x)
				case <-h.hangUp:
					return
				case <-r.Context().Done():
					return
				}
			}
		case r.URL.Path == "/desk/client/say":
			var b struct{ Says []said }
			_ = json.NewDecoder(r.Body).Decode(&b)
			h.mu.Lock()
			h.says = append(h.says, b.Says...)
			h.mu.Unlock()
			fmt.Fprint(w, "{}")
		case r.URL.Path == "/desk/client/offer":
			b, _ := io.ReadAll(r.Body)
			h.mu.Lock()
			h.offers = string(b)
			h.mu.Unlock()
			fmt.Fprint(w, "{}")
		case strings.HasPrefix(r.URL.Path, "/desk/client/live/"):
			b, _ := io.ReadAll(r.Body)
			h.mu.Lock()
			h.posting++
			h.most = max(h.most, h.posting)
			hold, answer := h.hold, h.answer
			h.mu.Unlock()
			if hold != nil {
				<-hold
			}
			h.mu.Lock()
			h.posting--
			h.pictures = append(h.pictures, string(b[3:]))
			h.mu.Unlock()
			w.WriteHeader(answer)
		default:
			http.NotFound(w, r)
		}
	}))
	s := Settings{Hetu: h.URL, ID: "pc-1", Name: "Mac", Token: "hetu_pc_x"}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancel(context.Background())
	halt, over := make(chan string), make(chan struct{})
	var mu sync.Mutex
	var now State
	tell := func(st State) {
		mu.Lock()
		asked := now.Ask
		now = st
		mu.Unlock()
		if answer != "" && st.Ask != 0 && st.Ask != asked {
			go func() { halt <- fmt.Sprintf("%s %d", answer, st.Ask) }()
		}
	}
	go func() {
		defer close(over)
		_ = stay(ctx, s, t.Logf, tell, halt, nil)
	}()
	t.Cleanup(func() {
		stop()
		<-over
		delete(liveEngines, "browser")
		h.CloseClientConnections()
		h.Close()
	})
	return h, p, halt, stop, func() State { mu.Lock(); defer mu.Unlock(); return now }
}

func (h *liveHetu) start(job string) {
	h.down <- `{"type":"job","job":"` + job + `","engine":"browser","id":"browser","request":{"w":800}}`
}
func (h *liveHetu) do(job string, n int, at int, do string) {
	h.down <- fmt.Sprintf(`{"type":"do","job":%q,"n":%d,"at":%d,"do":%s}`, job, n, at, do)
}
func shot(s string) []byte { return append([]byte{0xff, 0xd8, 0xff}, s...) }

func TestLive(t *testing.T) {
	h, p, _, _, open := liveBox(t)
	h.start("a")
	l := p.last(t, 1)
	if string(l.Request) != `{"w":800}` {
		t.Errorf("request %s", l.Request)
	}
	wait(t, "ready", func() bool { return h.said(func(s said) bool { return s.Ready }) == 1 && open() == 1 })
	h.do("a", 0, 0, `{"type":"go","to":"x"}`)
	h.do("a", 0, 0, `{"type":"go","to":"twice"}`)
	h.do("a", 1, 0, `{"type":"shell"}`)
	h.do("a", 1, 0, `"input"`)
	h.do("b", 5, 0, `{"type":"go"}`)
	h.do("a", 2, 0, `{"type":"input"}`)
	wait(t, "commands", func() bool { return len(h.did()) >= 2 })
	if did := strings.Join(h.did(), " "); did != `{"type":"go","to":"x"} {"type":"input"}` {
		t.Errorf("did %s", did)
	}
	h.down <- `{"type":"stop","job":"a"}`
	wait(t, "closed", func() bool { return p.ended() == 1 && open() == 0 })
	if n := h.said(func(s said) bool { return s.last() }); n != 0 {
		t.Error("said more about a job that was stopped")
	}
}

func TestLiveLate(t *testing.T) {
	h, p, _, _, _ := liveBox(t)
	h.start("a")
	p.last(t, 1)
	h.do("a", 0, 60_000, `{"type":"input","x":1}`) // sent a minute in, and here at once: so the job itself came late
	h.do("a", 1, 54_000, `{"type":"input","x":2}`) // six seconds behind that
	h.do("a", 2, 54_000, `{"type":"size","x":3}`)
	h.do("a", 3, 57_000, `{"type":"input","x":4}`)
	h.do("a", 4, -9_000_000, `{"type":"input","x":5}`)
	h.do("a", 5, 60_000, `{"type":"input","x":6}`)
	wait(t, "the last", func() bool { d := h.did(); return len(d) > 0 && strings.Contains(d[len(d)-1], "6") })
	did := ""
	for _, d := range h.did() {
		did += d[len(d)-2 : len(d)-1]
	}
	if did != "1346" {
		t.Errorf("did %s", did)
	}
}

func TestLivePictures(t *testing.T) {
	h, p, _, _, _ := liveBox(t)
	hold := make(chan struct{})
	h.hold = hold
	h.start("a")
	l := p.last(t, 1)
	l.Show([]byte("not a picture"))
	l.Show(shot(strings.Repeat("x", maxShown)))
	l.Show(shot("1"))
	wait(t, "the first under way", func() bool { h.mu.Lock(); defer h.mu.Unlock(); return h.posting == 1 })
	for _, x := range []string{"2", "3", "4"} {
		l.Show(shot(x))
	}
	close(hold)
	got := func() string { h.mu.Lock(); defer h.mu.Unlock(); return strings.Join(h.pictures, "") }
	wait(t, "the newest", func() bool { return strings.HasSuffix(got(), "4") })
	if got() != "14" || h.most != 1 {
		t.Errorf("pictures %s, %d at once", got(), h.most)
	}
	h.mu.Lock()
	h.answer = 503
	h.mu.Unlock()
	l.Show(shot("5"))
	wait(t, "a refusal", func() bool { return got() == "145" })
	h.mu.Lock()
	h.answer = 200
	h.mu.Unlock()
	wait(t, "the same one again", func() bool { return got() == "1455" })
	h.mu.Lock()
	h.answer = 413
	h.mu.Unlock()
	l.Show(shot("6"))
	wait(t, "why it closed", func() bool {
		return h.said(func(s said) bool { return strings.Contains(s.Error, "web server") }) == 1 && p.ended() == 1
	})
}

func TestLiveNobodyWaits(t *testing.T) {
	h, p, _, _, open := liveBox(t)
	h.mu.Lock()
	h.answer = 404
	h.mu.Unlock()
	h.start("a")
	p.last(t, 1).Show(shot("1"))
	wait(t, "closed", func() bool { return p.ended() == 1 && open() == 0 })
}

func TestLiveLimits(t *testing.T) {
	h, p, halt, _, open := liveBox(t)
	p.slow = 200 * time.Millisecond
	h.start("a")
	p.last(t, 1)
	h.start("b")
	many := func(n int) func() bool {
		return func() bool {
			return h.said(func(s said) bool { return strings.Contains(s.Error, "One is open on that computer already") }) == n
		}
	}
	wait(t, "a second refused", many(1))
	h.down <- `{"type":"stop","job":"a"}`
	h.start("c") // the first is still closing
	wait(t, "a third refused", many(2))
	wait(t, "room", func() bool { return open() == 0 })
	h.start("d")
	p.last(t, 2)
	halt <- "close"
	wait(t, "all closed from this computer", func() bool {
		return open() == 0 && h.said(func(s said) bool { return s.Error == "Closed at that computer." }) == 1
	})
	p.mu.Lock()
	p.failed = Trouble{"Chrome isn’t installed.", true}
	p.mu.Unlock()
	h.start("f")
	wait(t, "why it didn’t open", func() bool {
		return h.said(func(s said) bool { return s.Error == "Chrome isn’t installed." && s.Offline }) == 1
	})
}

func TestLiveSwitchedOff(t *testing.T) {
	h, p, _, _, open := liveBox(t)
	h.start("a")
	p.last(t, 1)
	p.mu.Lock()
	p.off = true
	p.mu.Unlock()
	s, _ := load()
	s.Quick = true // any change to the settings
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	wait(t, "closed", func() bool { return open() == 0 })
	h.start("b")
	wait(t, "refused", func() bool {
		return h.said(func(s said) bool { return strings.Contains(s.Error, "isn’t switched on") }) == 1
	})
	h.mu.Lock()
	defer h.mu.Unlock()
	if !strings.Contains(h.offers, `"engine":"browser"`) || !strings.Contains(h.offers, `"on":false`) {
		t.Errorf("offers %s", h.offers)
	}
}

func TestLiveEndsWithTheLine(t *testing.T) {
	h, p, _, stop, _ := liveBox(t)
	h.start("a")
	p.last(t, 1)
	h.hangUp <- struct{}{}
	wait(t, "closed", func() bool { return p.ended() == 1 })
	h.start("b")
	p.last(t, 2)
	p.slow = 300 * time.Millisecond
	stop()
	wait(t, "closed before the service ends", func() bool { return p.ended() == 2 })
}

func TestLiveBig(t *testing.T) {
	h, p, _, _, _ := liveBox(t)
	h.down <- `{"type":"job","job":"a","engine":"browser","id":"browser","request":"` + strings.Repeat("x", maxDo) + `"}`
	if l := p.last(t, 1); l.Request != nil {
		t.Errorf("a request of %d bytes came through", len(l.Request))
	}
	h.do("a", 0, 0, `{"type":"input","x":"`+strings.Repeat("x", maxDo)+`"}`)
	h.do("a", 1, 0, `{"type":"input"}`)
	wait(t, "the small one", func() bool { return len(h.did()) > 0 })
	if did := h.did(); len(did) != 1 || did[0] != `{"type":"input"}` {
		t.Errorf("%d commands came through", len(did))
	}
}

// rests sets how long nothing is asked after a question without a yes.
func rests(t *testing.T, all ...time.Duration) {
	was := askRests
	t.Cleanup(func() { askRests = was })
	askRests = all
}

func TestLiveAsks(t *testing.T) {
	rests(t, 300*time.Millisecond, time.Hour)
	h, p, halt, _, state := askBox(t, "")
	open := func() int { p.mu.Lock(); defer p.mu.Unlock(); return len(p.open) }
	asked := func(n int) {
		t.Helper()
		wait(t, fmt.Sprint("question ", n), func() bool { return state().Ask == n })
	}
	stop := func(job string) {
		t.Helper()
		h.down <- `{"type":"stop","job":"` + job + `"}`
		wait(t, job+" closed", func() bool { return state().Live == 0 })
	}
	h.start("a")
	asked(1)
	wait(t, "Hetu knows", func() bool { return h.said(func(s said) bool { return s.Asks }) == 1 })
	for _, x := range []string{"once 0", "once 2", "once", "today x", "once 1 1", "nonsense"} {
		halt <- x
	}
	time.Sleep(30 * time.Millisecond)
	if open() != 0 {
		t.Fatal("it opened without a yes")
	}
	halt <- "once 1"
	p.last(t, 1).At("exam\x1bple.com")
	wait(t, "the host for the front", func() bool { s := state(); return s.Host == "example.com" && s.Live == 1 && s.Ask == 0 && !s.Allowed })
	stop("a")
	if state().Host != "" {
		t.Error("the host stayed")
	}

	h.start("b") // once was once
	asked(2)
	stop("b")
	wait(t, "the question taken back", func() bool { return state().Ask == 0 })
	halt <- "today 2" // too late
	time.Sleep(350 * time.Millisecond)
	h.start("c")
	asked(3)
	halt <- "today 3"
	p.last(t, 2)
	stop("c")
	h.start("d")
	p.last(t, 3)
	if s := state(); s.Ask != 0 || !s.Allowed {
		t.Errorf("until midnight: %+v", s)
	}
	halt <- "close"
	wait(t, "closed, and asking again", func() bool { s := state(); return s.Live == 0 && !s.Allowed })
	h.start("e")
	asked(4)
	halt <- "no 4"
	no := func(n int) func() bool {
		return func() bool {
			return h.said(func(s said) bool { return strings.HasPrefix(s.Error, "Nobody at that computer said yes") }) == n
		}
	}
	wait(t, "a no", no(1))
	wait(t, "and closed", func() bool { return state().Live == 0 })
	h.start("f")
	wait(t, "no new question so soon", no(2))
	if open() != 3 || state().Ask != 0 {
		t.Error("it asked again at once, or opened")
	}
}

func TestLiveAskFirst(t *testing.T) {
	h, p, halt, _, state := askBox(t, "today")
	h.start("a")
	p.last(t, 1)
	wait(t, "allowed", func() bool { return state().Allowed })
	halt <- "ask"
	wait(t, "taken back", func() bool { return !state().Allowed })
	if state().Live != 1 {
		t.Error("what is open stays open")
	}
}

func TestLiveNobodyThere(t *testing.T) {
	was := askFor
	t.Cleanup(func() { askFor = was })
	askFor = 30 * time.Millisecond
	h, p, _, _, state := askBox(t, "")
	h.start("a")
	wait(t, "given up", func() bool {
		return h.said(func(s said) bool { return s.Offline && s.last() }) == 1 && state().Live == 0
	})
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.open) != 0 {
		t.Error("it opened without a yes")
	}
}

func TestLiveUnused(t *testing.T) {
	was := liveIdle
	t.Cleanup(func() { liveIdle = was })
	liveIdle = 300 * time.Millisecond
	h, p, _, _, open := liveBox(t)
	h.start("a")
	p.last(t, 1)
	began := time.Now()
	for n := range 10 {
		h.do("a", n, int(time.Since(began).Milliseconds()), `{"type":"input"}`)
		time.Sleep(60 * time.Millisecond)
	}
	if open() != 1 {
		t.Fatal("it closed while someone used it")
	}
	for n := range 10 { // a page that changes its size isn't someone who uses it
		h.do("a", 10+n, int(time.Since(began).Milliseconds()), `{"type":"size"}`)
		time.Sleep(60 * time.Millisecond)
	}
	wait(t, "closed", func() bool {
		return open() == 0 && h.said(func(s said) bool { return strings.HasPrefix(s.Error, "Nobody used it") }) == 1
	})
}

// A Hetu that was broken into starts a job, takes it back and starts another, to have its question up when someone clicks.
func TestLiveAsksTooOften(t *testing.T) {
	rests(t, 200*time.Millisecond, 400*time.Millisecond)
	h, p, halt, _, state := askBox(t, "")
	jobs := 0
	start := func() string { jobs++; h.start(fmt.Sprint("j", jobs)); return fmt.Sprint("j", jobs) }
	refused := func(words string) {
		t.Helper()
		was := h.said(func(s said) bool { return strings.Contains(s.Error, words) })
		start()
		wait(t, words, func() bool {
			return h.said(func(s said) bool { return strings.Contains(s.Error, words) }) == was+1 && state().Live == 0
		})
		if state().Ask != 0 {
			t.Error("it asked")
		}
	}
	takeBack := func(n int) {
		t.Helper()
		job := start()
		wait(t, fmt.Sprint("question ", n), func() bool { return state().Ask == n })
		h.down <- `{"type":"stop","job":"` + job + `"}`
		wait(t, "taken back", func() bool { s := state(); return s.Ask == 0 && s.Live == 0 })
	}
	takeBack(1)
	refused("Try again in 1 minute.")
	time.Sleep(200 * time.Millisecond)
	takeBack(2)
	time.Sleep(250 * time.Millisecond)
	refused("Try again in 1 minute.") // the second rest is longer
	time.Sleep(200 * time.Millisecond)
	takeBack(3)
	if !state().Held {
		t.Error("the front isn't told")
	}
	time.Sleep(450 * time.Millisecond)
	refused("asked that computer several times")
	halt <- "close"
	time.Sleep(50 * time.Millisecond) // or it closes the next one before that is refused
	refused("asked that computer several times")
	halt <- "ask"
	wait(t, "let ask again", func() bool { return !state().Held })
	takeBack(4)
	time.Sleep(250 * time.Millisecond)
	start()
	wait(t, "question 5", func() bool { return state().Ask == 5 })
	halt <- "once 5" // a yes, so the count begins again
	p.last(t, 1)
	halt <- "close"
	wait(t, "closed", func() bool { return state().Live == 0 })
	time.Sleep(450 * time.Millisecond)
	takeBack(6)
	time.Sleep(250 * time.Millisecond)
	takeBack(7)
	if state().Held {
		t.Error("two aren't three")
	}
}

func TestBrowserSwitch(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	had, was := liveEngines["browser"]
	t.Cleanup(func() {
		if delete(liveEngines, "browser"); was {
			liveEngines["browser"] = had
		}
	})
	delete(liveEngines, "browser")
	if err := letBrowser(Settings{}, []string{"on"}); err == nil {
		t.Error("a client without one switched it on")
	}
	p := &pretendBrowser{off: true}
	liveEngines["browser"] = p
	if err := letBrowser(Settings{}, []string{"on"}); err == nil || browses(Settings{}) {
		t.Error("it was switched on with no browser installed")
	}
	p.off = false
	if err := letBrowser(Settings{}, []string{"on"}); err != nil {
		t.Error(err)
	}
	if s, _ := load(); !s.Browser {
		t.Error("it isn’t kept")
	}
}
