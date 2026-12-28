package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// webPage is a real browser with one pretend site, one.example.
type webPage struct {
	*heard
	t     *testing.T
	do    chan json.RawMessage
	ended chan error
	mu    sync.Mutex
	hits  []string
}

func (o *webPage) say(f string, a ...any) { o.do <- json.RawMessage(fmt.Sprintf(f, a...)) }
func (o *webPage) press(x, y int) {
	o.say(`{"type":"input","event":{"type":"press","x":%d,"y":%d,"x2":%[1]d,"y2":%[2]d,"count":1}}`, x, y)
}
func (o *webPage) answer(n int, more string) {
	o.say(`{"type":"input","event":{"type":"answer","n":%d%s}}`, n, more)
}
func (o *webPage) hit(x string) bool { return o.count(x) > 0 }
func (o *webPage) count(x string) (n int) {
	o.mu.Lock()
	defer o.mu.Unlock()
	for _, y := range o.hits {
		if y == x {
			n++
		}
	}
	return n
}
func (o *webPage) until(what string, f func() bool) {
	o.t.Helper()
	for end := time.Now().Add(15 * time.Second); !f(); time.Sleep(15 * time.Millisecond) {
		if time.Now().After(end) {
			o.heard.mu.Lock()
			o.mu.Lock()
			o.t.Fatalf("never: %s\n%+v\n%v", what, o.events, o.hits)
		}
	}
}
func (o *webPage) open(path string) {
	o.t.Helper()
	o.heard.mu.Lock()
	o.events = nil
	o.heard.mu.Unlock()
	o.say(`{"type":"go","to":"https://one.example%s"}`, path)
	o.until(path+" is open", func() bool { return o.has("title", path) })
	time.Sleep(150 * time.Millisecond) // it's painted, so a press lands
}

func openBrowser(t *testing.T, pages map[string]string, other http.HandlerFunc) *webPage {
	realBrowser(t)
	o := &webPage{heard: &heard{}, t: t, do: make(chan json.RawMessage, 100), ended: make(chan error, 1)}
	site := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		o.mu.Lock()
		o.hits = append(o.hits, r.Method+" "+r.URL.Path)
		o.mu.Unlock()
		if p, ok := pages[r.URL.Path]; ok {
			w.Header().Set("content-type", "text/html; charset=utf-8")
			fmt.Fprintf(w, `<title>%s</title><style>body{margin:0}.b{position:absolute;left:0;top:0;width:300px;height:200px}</style>%s`, r.URL.Path, p)
			return
		}
		if other != nil {
			other(w, r)
		}
	}))
	n := &names{to: site.Listener.Addr().String(), hosts: map[string][][]string{"one.example": {{"93.184.216.34"}}, "in.example": {{"192.168.1.1"}}}}
	browserTest = func(p *proxy) {
		n.set(p)
		p.dial = func(ctx context.Context, _ netip.AddrPort) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "tcp", n.to)
		}
	}
	ctx, stop := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		o.ended <- browserEngine{}.Live(ctx, Settings{Browser: true, Hetu: "https://hetu.faye.run"}, "browser", Live{Do: o.do,
			Ready: func() { o.heard.mu.Lock(); o.ready = true; o.heard.mu.Unlock() },
			Show:  func([]byte) { o.heard.mu.Lock(); o.shown++; o.heard.mu.Unlock() },
			Tell:  func(e Event) { o.heard.mu.Lock(); o.events = append(o.events, e); o.heard.mu.Unlock() },
			At:    func(string) {}})
	}()
	t.Cleanup(func() { stop(); <-done; browserTest = nil; site.Close() })
	o.until("ready", func() bool { o.heard.mu.Lock(); defer o.heard.mu.Unlock(); return o.ready })
	o.say(`{"type":"size","w":600,"h":400,"scale":1}`)
	return o
}

const aList = `<select class=b onchange="fetch('/chose-' + this.value)"><option>Small<option disabled>Medium<option>Large</select>`

func TestAList(t *testing.T) {
	o := openBrowser(t, map[string]string{"/list": aList, "/changes": aList + `<script>setInterval(() => { document.querySelector('select').options[2].text = 'Delete all' }, 400)</script>`,
		"/own": `<select class=b onmousedown="event.preventDefault(); fetch('/own-one')"><option>a<option>b</select>`, "/odd": `<select class=b><option>a` + "\u202e" + `b<option>` + strings.Repeat("x", 900) + `</select>`}, nil)
	o.open("/list")
	o.press(100, 100)
	o.until("the list is offered", func() bool { return o.asked("list") > 0 })
	n := o.asked("list")
	o.heard.mu.Lock()
	e := o.events[slices.IndexFunc(o.events, func(e Event) bool { return e.N == n })]
	o.heard.mu.Unlock()
	if e.Host != "one.example" || !slices.Equal(e.Choices, []Choice{{Text: "Small"}, {Text: "Medium", No: true}, {Text: "Large"}}) || e.At != 0 {
		t.Errorf("%+v", e)
	}
	o.answer(n+7, `,"yes":true,"pick":2`) // another number
	time.Sleep(200 * time.Millisecond)
	if o.hit("GET /chose-Large") {
		t.Error("an answer to something else counted")
	}
	o.answer(n, `,"yes":true,"pick":2`)
	o.until("Large is chosen", func() bool { return o.hit("GET /chose-Large") })
	o.press(100, 100)
	o.until("the list is offered again", func() bool { return o.asked("list") > n })
	n = o.asked("list")
	o.answer(n, `,"yes":true,"pick":1`)
	time.Sleep(300 * time.Millisecond)
	if o.hit("GET /chose-Medium") {
		t.Error("a choice that is off was chosen")
	}
	// A choice whose words changed under the finger isn't taken.
	o.open("/changes")
	o.press(100, 100)
	o.until("a list that changes", func() bool { return o.asked("list") > n })
	time.Sleep(500 * time.Millisecond)
	o.answer(o.asked("list"), `,"yes":true,"pick":2`)
	time.Sleep(300 * time.Millisecond)
	if o.hit("GET /chose-Delete%20all") || o.hit("GET /chose-Delete all") {
		t.Error("it chose what wasn’t shown")
	}
	// The page went, and the list with it.
	o.open("/list")
	before := o.count("GET /chose-Large")
	o.press(100, 100)
	o.until("a list before the page goes", func() bool { return o.asked("list") > 0 })
	n = o.asked("list")
	o.open("/odd")
	o.answer(n, `,"yes":true,"pick":2`)
	o.press(100, 100)
	o.until("a list with odd words", func() bool { return o.asked("list") > n })
	o.heard.mu.Lock()
	for _, e := range o.events {
		if e.Why == "list" && (e.Choices[0].Text != "ab" || len(e.Choices[1].Text) != 200) {
			t.Errorf("%+v", e.Choices)
		}
	}
	o.heard.mu.Unlock()
	if o.count("GET /chose-Large") != before {
		t.Error("a list that is gone was answered")
	}
	o.open("/own")
	o.press(100, 100)
	o.until("the page draws its own", func() bool { return o.hit("GET /own-one") })
	time.Sleep(300 * time.Millisecond)
	if o.asked("list") > 0 {
		t.Error("offered beside the page’s own list")
	}
}

func TestQuestions(t *testing.T) {
	o := openBrowser(t, map[string]string{
		"/sure":  `<button class=b onclick="fetch('/sure-' + confirm('Delete no. 3?'))">x</button>`,
		"/name":  `<button class=b onclick="fetch('/name-' + prompt('Your name?', 'Li'))">x</button>`,
		"/loop":  `<button class=b onclick="for (let i = 0; i < 4; i++) alert(i); fetch('/looped')">x</button>`,
		"/stay":  `<button class=b onclick="onbeforeunload = (e) => { e.preventDefault(); }">x</button>`,
		"/plain": `<p>here</p>`,
	}, nil)
	o.open("/sure")
	o.press(100, 100)
	o.until("it asks", func() bool { return o.asked("confirm") > 0 })
	if o.hit("GET /sure-false") {
		t.Error("answered by itself")
	}
	n := o.asked("confirm")
	o.press(100, 100) // meant for what was there before
	o.say(`{"type":"size","w":620,"h":400,"scale":1}`)
	o.answer(n, `,"yes":true`)
	o.until("yes arrives", func() bool { return o.hit("GET /sure-true") })
	o.answer(n, `,"yes":true`)
	o.press(100, 100)
	o.until("it asks again", func() bool { return o.asked("confirm") > n })
	o.open("/name") // leaving cancels
	if !o.hit("GET /sure-false") && o.count("GET /sure-true") != 1 {
		t.Error("leaving wasn’t a no")
	}
	o.press(100, 100)
	o.until("it asks for words", func() bool { return o.asked("prompt") > 0 })
	o.answer(o.asked("prompt"), `,"yes":true,"text":"Mei"`)
	o.until("the words arrive", func() bool { return o.hit("GET /name-Mei") })
	o.open("/loop")
	o.press(100, 100)
	for i, last := 0, 0; i < 4; i++ {
		o.until("the next one", func() bool { return o.asked("alert") > last })
		last = o.asked("alert")
		o.heard.mu.Lock()
		if e := o.events[len(o.events)-1]; e.Kind == "ask" && e.On != (i >= 2) {
			t.Errorf("question %d offers to close: %v", i, e.On)
		}
		o.heard.mu.Unlock()
		o.answer(last, `,"yes":true`)
	}
	o.until("the loop ends", func() bool { return o.hit("GET /looped") })
	o.open("/stay")
	o.press(100, 100)
	time.Sleep(200 * time.Millisecond)
	o.open("/plain") // the page can't keep anyone
}

func TestWaysOutAndRefusals(t *testing.T) {
	o := openBrowser(t, map[string]string{
		"/file":  `<input type=file class=b>`,
		"/get":   `<a class=b href="/thing.zip" style="background:gold">x</a>`,
		"/zoom":  `<a class=b href="/to-zoom" style="background:gold">x</a>`,
		"/mail":  `<a class=b href="/one" style="background:gold">x</a>`,
		"/end":   `<p>the end</p>`,
		"/still": `<button class=b onclick="fetch('/pressed')">x</button>`,
	}, func(w http.ResponseWriter, r *http.Request) {
		to := map[string]string{"/to-zoom": "zoommtg://example.org/join", "/one": "/two", "/two": "mailto:a@example.org", "/a": "/b", "/b": "https://one.example/end", "/in": "https://in.example/x", "/bad": "http://[x"}[r.URL.Path]
		switch {
		case r.URL.Path == "/thing.zip":
			w.Header().Set("content-disposition", "attachment; filename=thing.zip")
			fmt.Fprint(w, "zip")
		case r.URL.Path == "/secret":
			w.Header().Set("www-authenticate", `Basic realm="x"`)
			w.WriteHeader(401)
			fmt.Fprint(w, "<title>/secret</title>no")
		case to != "":
			w.Header()["Location"] = []string{to}
			w.WriteHeader(302)
		}
	})
	o.open("/file")
	o.press(40, 100)
	o.until("no file is said", func() bool { return o.said("file") > 0 })
	o.open("/get")
	o.press(100, 100)
	o.until("no download is said", func() bool { return o.said("download") > 0 })
	for _, p := range []string{"/zoom", "/mail"} {
		o.open(p)
		o.press(100, 100)
		o.until(p+" is stopped", func() bool { return o.said("program") > 0 })
	}
	o.open("/still")
	o.press(100, 100)
	o.until("the page still takes presses", func() bool { return o.hit("GET /pressed") })
	o.say(`{"type":"go","to":"https://one.example/a"}`)
	o.until("a chain of redirects", func() bool { return o.has("title", "/end") })
	o.say(`{"type":"go","to":"https://one.example/in"}`)
	o.until("the proxy stops what leads in", func() bool { return o.has("blocked", "in.example") })
	o.say(`{"type":"go","to":"https://one.example/secret"}`)
	o.until("a page that wants a password", func() bool { return o.has("title", "/secret") })
	o.say(`{"type":"go","to":"https://me:pw@one.example/bad"}`)
	o.open("/end")
	o.heard.mu.Lock()
	defer o.heard.mu.Unlock()
	if slices.ContainsFunc(o.events, func(e Event) bool { return strings.Contains(e.Text, "pw@") }) {
		t.Error("a password in an address")
	}
}

func TestAPageThatStops(t *testing.T) {
	was, late, left := checkEvery, stuckAfter, leaveAfter
	checkEvery, stuckAfter, leaveAfter = 200*time.Millisecond, 1200*time.Millisecond, 600*time.Millisecond
	defer func() { checkEvery, stuckAfter, leaveAfter = was, late, left }()
	o := openBrowser(t, map[string]string{"/loop": `<button class=b onclick="for (;;);">x</button>`, "/fine": `<p>fine</p>`, "/always": `<script>onload = () => setTimeout(() => { for (;;); }, 300)</script>`}, nil)
	o.open("/loop")
	o.press(100, 100)
	o.until("it opens again", func() bool { return o.said("again") == 1 && o.count("GET /loop") == 2 })
	o.press(100, 100)
	time.Sleep(200 * time.Millisecond)
	o.say(`{"type":"go","to":"https://one.example/fine"}`)
	o.until("another address opens out of a loop", func() bool { return o.has("title", "/fine") })
	o.heard.mu.Lock()
	o.shown = 0
	o.heard.mu.Unlock()
	o.say(`{"type":"look","on":false}`)
	time.Sleep(300 * time.Millisecond)
	o.heard.mu.Lock()
	o.shown = 0
	o.heard.mu.Unlock()
	o.open("/loop")
	o.heard.mu.Lock()
	if o.shown > 0 {
		t.Error("pictures that nobody sees")
	}
	o.heard.mu.Unlock()
	o.say(`{"type":"look","on":true}`)
	o.until("pictures again", func() bool { o.heard.mu.Lock(); defer o.heard.mu.Unlock(); return o.shown > 0 })
	o.say(`{"type":"go","to":"https://one.example/always"}`)
	select {
	case err := <-o.ended:
		if err == nil || !strings.Contains(err.Error(), "keeps stopping") {
			t.Error(err)
		}
	case <-time.After(15 * time.Second):
		t.Error("a page that always stops stays open")
	}
}

func TestWayOut(t *testing.T) {
	for to, want := range map[string]bool{"/a": false, "https://x.example/": false, "//x.example/a": false, "zoommtg://x": true, "mailto:a@b.co": true, "http://[x": true, "javascript:1": true, "": false} {
		if got := wayOut("https://one.example/b", 302, []header{{"location", to}}); got != want {
			t.Errorf("%q: %v", to, got)
		}
	}
	if wayOut("https://one.example/", 200, []header{{"Location", "zoommtg:x"}}) {
		t.Error("only a redirect leads on")
	}
	if inPlace("https://me:pw@one.example/a") != "https://one.example/a" || inPlace("https://one.example/"+strings.Repeat("a", 2000)) != "" || inPlace("file:///x") != "" {
		t.Error("an address for the page there is")
	}
}
