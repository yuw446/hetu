package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestOnlyPublicAddresses(t *testing.T) {
	for _, a := range []string{"127.0.0.1", "0.0.0.0", "10.1.2.3", "100.100.1.1", "169.254.169.254", "172.20.0.1", "192.168.1.1", "198.18.0.1", "224.0.0.1", "255.255.255.255",
		"::1", "::", "::ffff:127.0.0.1", "::ffff:192.168.1.1", "fe80::1", "fe80::1%en0", "fd00::1", "ff02::1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:0:1::1", "2001:db8::1", "2606:4700::1111", "2a02:1234::1"} {
		if isPublic(netip.MustParseAddr(a)) {
			t.Errorf("%s counts as public", a)
		}
	}
	for _, a := range []string{"93.184.216.34", "172.32.0.1", "100.128.0.1", "::ffff:1.1.1.1"} {
		if !isPublic(netip.MustParseAddr(a)) {
			t.Errorf("%s doesn’t count as public", a)
		}
	}
}

func TestClosedHosts(t *testing.T) {
	for hetu, want := range map[string]string{"https://hetu.faye.run": "faye.run", "https://hetu.co.uk": "hetu.co.uk", "https://a.hetu.co.uk": "hetu.co.uk", "https://example.org": "example.org", "https://HETU.Example.org.": "example.org"} {
		if got := closedHosts(hetu); len(got) != 1 || got[0] != want {
			t.Errorf("%s: %v", hetu, got)
		}
	}
}

// names is what the pretend internet answers. A list is given one address after another.
type names struct {
	mu    sync.Mutex
	hosts map[string][][]string
	asked []string
	dials []string
	to    string // where everything public really goes
}

func (n *names) set(p *proxy) {
	p.lookup = func(_ context.Context, host string) (all []netip.Addr, err error) {
		n.mu.Lock()
		defer n.mu.Unlock()
		n.asked = append(n.asked, host)
		a, ok := n.hosts[host]
		if !ok {
			return nil, &net.DNSError{IsNotFound: true}
		}
		if len(a) > 1 {
			n.hosts[host] = a[1:]
		}
		for _, x := range a[0] {
			all = append(all, netip.MustParseAddr(x))
		}
		return all, nil
	}
	p.dial = func(ctx context.Context, to netip.AddrPort) (net.Conn, error) {
		n.mu.Lock()
		n.dials = append(n.dials, to.String())
		n.mu.Unlock()
		return (&net.Dialer{}).DialContext(ctx, "tcp", n.to)
	}
}

func TestProxy(t *testing.T) {
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/in" {
			http.Redirect(w, r, "http://127.0.0.1/", http.StatusFound)
			return
		}
		fmt.Fprint(w, "hello ", r.Host, r.Header.Get("Proxy-Authorization"))
	}))
	defer site.Close()
	n := &names{to: site.Listener.Addr().String(), hosts: map[string][][]string{"site.example": {{"93.184.216.34"}}, "in.example": {{"192.168.1.1"}}, "both.example": {{"93.184.216.34", "10.0.0.1"}},
		"turns.example": {{"93.184.216.34"}, {"127.0.0.1"}}, "www.faye.run": {{"93.184.216.34"}}, "beside.example": {{"8.8.4.9"}}, "six.example": {{"2606:4700::1111"}}}}
	var mu sync.Mutex
	refused := []string{}
	p := &proxy{closed: []string{"faye.run"}, onRefuse: func(h, why string) { mu.Lock(); refused = append(refused, h+" "+why); mu.Unlock() }}
	n.set(p)
	p.own = func() []netip.Prefix { return []netip.Prefix{netip.MustParsePrefix("8.8.4.0/24")} }
	ctx, end := context.WithCancel(t.Context())
	if err := openProxy(ctx, p); err != nil {
		t.Fatal(err)
	}
	get := func(password, address string) (int, string) {
		t.Helper()
		by := &url.URL{Scheme: "http", Host: fmt.Sprintf("127.0.0.1:%d", p.port)}
		if password != "" {
			by.User = url.UserPassword(proxyUser, password)
		}
		web := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(by), DisableKeepAlives: true}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		a, err := web.Get(address)
		if err != nil {
			return 0, err.Error()
		}
		defer a.Body.Close()
		b, _ := io.ReadAll(a.Body)
		return a.StatusCode, string(b)
	}
	for _, wrong := range []string{"", "x", p.password[:63], p.password + "0"} {
		if s, _ := get(wrong, "http://site.example/"); s != 407 {
			t.Errorf("password %q: %d", wrong, s)
		}
		if _, e := get(wrong, "https://site.example/"); !strings.Contains(e, "Proxy Authentication Required") {
			t.Errorf("password %q: %s", wrong, e)
		}
	}
	if len(n.asked) != 0 {
		t.Errorf("looked up without the password: %v", n.asked)
	}
	if s, b := get(p.password, "http://site.example/"); s != 200 || b != "hello site.example" {
		t.Errorf("%d %s", s, b)
	}
	if n.dials[0] != "93.184.216.34:80" {
		t.Errorf("not the address that was checked: %v", n.dials)
	}
	for _, a := range []string{"http://127.0.0.1/", "http://localhost/", "http://192.168.1.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://2130706433/", "http://in.example/", "http://both.example/", "http://8.8.4.1/", "http://beside.example/", "http://[2606:4700::1111]/", "http://six.example/", "http://site.example:8080/", "http://faye.run/", "http://WWW.faye.run./", "http://nowhere.example/"} {
		if s, _ := get(p.password, a); s != 403 {
			t.Errorf("%s: %d", a, s)
		}
		if _, e := get(p.password, strings.Replace(a, "http:", "https:", 1)); !strings.Contains(e, "Forbidden") {
			t.Errorf("https %s: %s", a, e)
		}
	}
	if s, _ := get(p.password, "http://turns.example/"); s != 200 {
		t.Error("the first time it’s public")
	}
	if s, _ := get(p.password, "http://turns.example/"); s != 403 {
		t.Error("the second time it isn’t")
	}
	if len(n.dials) != 2 {
		t.Errorf("dialled %v", n.dials)
	}
	mu.Lock()
	for _, want := range []string{"127.0.0.1 private", "in.example private", "site.example port", "www.faye.run here", "nowhere.example not found"} {
		if !slices.Contains(refused, want) {
			t.Errorf("%s isn’t in %v", want, refused)
		}
	}
	mu.Unlock()
	end()
	wait(t, "the port closes", func() bool {
		c, err := net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", p.port))
		if err == nil {
			c.Close()
		}
		return err != nil
	})
}

// ---------- with a real browser ----------

type heard struct {
	mu     sync.Mutex
	events []Event
	at     []string
	shown  int
	last   []byte
	ready  bool
}

func (h *heard) has(kind, text string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.ContainsFunc(h.events, func(e Event) bool { return e.Kind == kind && (e.Text == text || e.Host == text) })
}

func (h *heard) on(kind string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.ContainsFunc(h.events, func(e Event) bool { return e.Kind == kind && e.On })
}

// asked is the number of the newest question of this kind, or 0.
func (h *heard) asked(why string) (n int) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, e := range h.events {
		if e.Kind == "ask" && e.Why == why {
			n = e.N
		}
	}
	return n
}

func (h *heard) said(why string) (n int) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, e := range h.events {
		if e.Kind == "said" && e.Why == why {
			n++
		}
	}
	return n
}

func realBrowser(t *testing.T) {
	t.Helper()
	program := os.Getenv("HETU_CHROME")
	if program == "" {
		program, _ = findChrome()
	}
	if program == "" || testing.Short() {
		t.Skip("no Chrome here")
	}
	// Root can't use Chrome's sandbox, and the pretend sites have no certificate. The client itself never gives these.
	by, extra := filepath.Join(t.TempDir(), "chrome"), "--ignore-certificate-errors"
	if os.Getuid() == 0 {
		extra += " --no-sandbox"
	}
	if err := os.WriteFile(by, []byte("#!/bin/sh\nexec '"+program+"' "+extra+" \"$@\"\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HETU_CHROME", by)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
}

func TestBrowser(t *testing.T) {
	realBrowser(t)
	var mu sync.Mutex
	hits, posted := []string{}, []string{}
	local := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		hits = append(hits, "LOCAL "+r.URL.Path)
		mu.Unlock()
	}))
	defer local.Close()
	pages := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		hits = append(hits, r.Host+r.URL.Path)
		mu.Unlock()
		w.Header().Set("content-type", "text/html; charset=utf-8")
		switch r.URL.Path {
		case "/form":
			fmt.Fprint(w, `<title>A form</title><body style="margin:0"><form method=post action=/sent><input name=q autofocus style="position:absolute;left:0;top:0;width:300px;height:100px;font-size:40px"></form>`)
		case "/sent":
			mu.Lock()
			posted = append(posted, r.FormValue("q"))
			mu.Unlock()
			fmt.Fprint(w, `<title>Sent</title><a href="https://two.example/other" target=_blank style="position:absolute;left:0;top:0;width:300px;height:300px;background:gold">on</a>`)
		case "/bad": // everything a page might try from inside
			fmt.Fprintf(w, `<title>Bad</title><script>
const tries = ['%[1]s/fetch', 'http://localhost:%[2]s/name', 'http://192.168.1.1/', 'https://in.example/', 'https://hetu.faye.run/'];
Promise.allSettled(tries.map((u) => fetch(u, { mode: 'no-cors' }))).then((r) => fetch('/got?' + r.map((x) => x.status)));
new Image().src = '%[1]s/image'; document.write('<iframe src="%[1]s/frame"></iframe>');
try { const s = new WebSocket('ws://127.0.0.1:%[2]s/ws'); } catch {}
const c = new RTCPeerConnection({ iceServers: [] }); c.createDataChannel('x'); c.onicecandidate = (e) => e.candidate && fetch('/ice?' + encodeURIComponent(e.candidate.candidate)); c.createOffer().then((o) => c.setLocalDescription(o));
navigator.permissions.query({ name: 'geolocation' }).then((p) => fetch('/geo-' + p.state));
Notification.requestPermission().then((p) => fetch('/note-' + p));
alert('stuck?'); fetch('/after-alert');
setTimeout(() => { location.href = 'file:///etc/passwd'; }, 300); setTimeout(() => { location.href = 'chrome://settings'; }, 500);
</script>`, local.URL, local.URL[strings.LastIndex(local.URL, ":")+1:])
		case "/links": // to other programs
			fmt.Fprint(w, `<title>Links</title><body style="margin:0"><button style="position:absolute;left:0;top:0;width:300px;height:300px" onclick="const to = apps.shift(); if (apps.length > 9) { window.open(to); const f = document.createElement('iframe'); f.src = to; document.body.append(f); } else if (apps.length % 2) location.href = to; else { const a = document.createElement('a'); a.href = to; a.click(); } fetch('/pressed-' + apps.length)">on</button>
<script>const apps = ['mailto:c@example.org', 'zoommtg://example.org/window', 'mailto:a@example.org', 'mailto:b@example.org', 'zoommtg://example.org/join', 'facetime:a@example.org', 'tel:123', 'sms:123', 'news:a', 'snews:a', 'x-apple.systempreferences:', 'webcal://example.org/a'];</script>`)
		case "/leads-in":
			http.Redirect(w, r, local.URL+"/redirect", http.StatusFound)
		default:
			fmt.Fprintf(w, `<title>%s</title><h1>Hello</h1>`, r.Host)
		}
	})
	secure, open := httptest.NewTLSServer(pages), httptest.NewServer(pages)
	defer secure.Close()
	defer open.Close()
	n := &names{hosts: map[string][][]string{"one.example": {{"93.184.216.34"}}, "two.example": {{"93.184.216.35"}}, "in.example": {{"192.168.1.1"}}, "hetu.faye.run": {{"93.184.216.36"}}}}
	browserTest = func(p *proxy) {
		n.set(p)
		p.dial = func(ctx context.Context, to netip.AddrPort) (net.Conn, error) {
			at := secure.Listener.Addr().String()
			if to.Port() == 80 {
				at = open.Listener.Addr().String()
			}
			return (&net.Dialer{}).DialContext(ctx, "tcp", at)
		}
	}
	defer func() { browserTest = nil }()

	// Where Chrome on Linux goes to open another program.
	bin := t.TempDir()
	others := filepath.Join(bin, "asked")
	for _, x := range []string{"xdg-open", "xdg-email", "gio"} {
		if err := os.WriteFile(filepath.Join(bin, x), []byte("#!/bin/sh\necho \"$0 $*\" >> '"+others+"'\n"), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))

	h, do := &heard{}, make(chan json.RawMessage, 100)
	ctx, stop := context.WithCancel(t.Context())
	ended := make(chan error, 1)
	go func() {
		ended <- browserEngine{}.Live(ctx, Settings{Browser: true, Hetu: "https://hetu.faye.run"}, "browser", Live{Do: do,
			Ready: func() { h.mu.Lock(); h.ready = true; h.mu.Unlock() },
			Show:  func(b []byte) { h.mu.Lock(); h.shown++; h.last = b; h.mu.Unlock() },
			Tell:  func(e Event) { h.mu.Lock(); h.events = append(h.events, e); h.mu.Unlock() },
			At:    func(x string) { h.mu.Lock(); h.at = append(h.at, x); h.mu.Unlock() }})
	}()
	long := func(what string, f func() bool) {
		t.Helper()
		for end := time.Now().Add(20 * time.Second); !f(); time.Sleep(20 * time.Millisecond) {
			select {
			case err := <-ended:
				t.Fatalf("it ended before %s: %v", what, err)
			default:
			}
			if time.Now().After(end) {
				h.mu.Lock()
				mu.Lock()
				t.Fatalf("never: %s\n%v\n%v", what, h.events, hits)
			}
		}
	}
	hit := func(x string) bool {
		mu.Lock()
		defer mu.Unlock()
		return slices.ContainsFunc(hits, func(y string) bool { return strings.HasPrefix(y, x) })
	}
	say := func(x string) { do <- json.RawMessage(x) }
	long("ready", func() bool { h.mu.Lock(); defer h.mu.Unlock(); return h.ready })
	dir, _ := browserDir()
	running := func() (all []string) {
		out, _ := exec.Command("ps", "axww", "-o", "args").Output()
		for _, x := range strings.Split(string(out), "\n") {
			if strings.Contains(x, dir) {
				all = append(all, x)
			}
		}
		return all
	}
	if all := running(); len(all) == 0 || regexp.MustCompile(`[0-9a-f]{64}`).MatchString(strings.Join(all, "\n")) {
		t.Errorf("not running, or the password is in a command line: %v", all)
	}

	say(`{"type":"size","w":600,"h":400,"scale":2}`)
	say(`{"type":"go","to":"https://one.example/form"}`)
	long("a title", func() bool { return h.has("title", "A form") })
	long("a picture", func() bool { h.mu.Lock(); defer h.mu.Unlock(); return h.shown > 0 && len(h.last) > 1000 })
	say(`{"type":"input","event":{"type":"press","x":100,"y":50,"x2":100,"y2":50,"count":1}}`)
	long("a field has the focus", func() bool { return h.on("field") })
	say(`{"type":"input","event":{"type":"text","text":"你好 tree"}}`)
	say(`{"type":"input","event":{"type":"key","key":"Enter"}}`)
	long("the form is sent", func() bool { mu.Lock(); defer mu.Unlock(); return slices.Contains(posted, "你好 tree") })
	long("the next page", func() bool { return h.has("title", "Sent") })
	say(`{"type":"input","event":{"type":"press","x":100,"y":100,"x2":100,"y2":100,"count":1}}`)
	long("a new window opens here", func() bool { return h.has("at", "https://two.example/other") })
	say(`{"type":"go","to":"https://one.example/third"}`)
	long("a third page", func() bool { return h.has("at", "https://one.example/third") })
	h.mu.Lock()
	h.at = nil
	h.mu.Unlock()
	say(`{"type":"go","to":"back"}`)
	long("back", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return slices.Contains(h.at, "two.example")
	})
	say(`{"type":"go","to":"http://one.example/plain"}`)
	long("a page without https", func() bool { return hit("one.example/plain") })

	say(`{"type":"go","to":"https://one.example/links"}`)
	long("a page of links", func() bool { return h.has("title", "Links") })
	for left := 11; left >= 0; left-- {
		say(`{"type":"input","event":{"type":"press","x":100,"y":100,"x2":100,"y2":100,"count":1}}`)
		long("the page is still there", func() bool { return hit(fmt.Sprintf("one.example/pressed-%d", left)) })
		time.Sleep(300 * time.Millisecond)
	}
	if b, err := os.ReadFile(others); err == nil {
		t.Errorf("other programs were asked for: %s", b)
	}
	say(`{"type":"go","to":"https://one.example/bad"}`)
	long("it asks", func() bool { return h.asked("alert") > 0 })
	if hit("one.example/after-alert") {
		t.Error("the page went on before it had an answer")
	}
	say(fmt.Sprintf(`{"type":"input","event":{"type":"answer","n":%d,"yes":true}}`, h.asked("alert")))
	long("what it tried", func() bool {
		return hit("one.example/got") && hit("one.example/after-alert") && hit("one.example/geo-")
	})
	time.Sleep(1500 * time.Millisecond)
	for _, bad := range []string{"file:///etc/passwd", "chrome://settings", local.URL} {
		say(fmt.Sprintf(`{"type":"go","to":%q}`, bad))
	}
	say(`{"type":"go","to":"https://one.example/leads-in"}`)
	say(`{"type":"nonsense"}`)
	say(`[]`)
	long("the refusal is told", func() bool {
		return h.has("blocked", "127.0.0.1") && h.has("blocked", "in.example") && h.has("blocked", "hetu.faye.run")
	})
	time.Sleep(time.Second)
	mu.Lock()
	for _, x := range hits {
		if strings.HasPrefix(x, "LOCAL") || strings.HasPrefix(x, "hetu.faye.run") || strings.Contains(x, "/ice") || strings.HasSuffix(x, "granted") || strings.HasPrefix(x, "in.example") {
			t.Errorf("it got through: %s", x)
		}
	}
	mu.Unlock()
	h.mu.Lock()
	for _, e := range h.events {
		if e.Kind == "at" && !strings.HasPrefix(e.Text, "http") {
			t.Errorf("it opened %s", e.Text)
		}
	}
	h.mu.Unlock()

	if _, err := os.Stat(dir); err != nil {
		t.Error("the profile is elsewhere")
	}
	began := time.Now()
	stop()
	if err := <-ended; err != context.Canceled {
		t.Errorf("ended with %v", err)
	}
	if time.Since(began) > 7*time.Second {
		t.Errorf("it took %s to close", time.Since(began))
	}
	if _, err := os.Stat(dir); err == nil {
		t.Error("the profile is still there")
	}
	if all := running(); len(all) > 0 {
		t.Errorf("the browser still runs: %v", all)
	}
}

func TestABrowserThatStopsReading(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("no browser there")
	}
	in, out, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer in.Close() // open, and never read
	c := &chrome{in: out, cmd: exec.Command("sleep", "60"), gone: make(chan struct{}), calls: map[int]chan devMessage{}}
	if err := c.cmd.Start(); err != nil {
		t.Fatal(err)
	}
	go func() { _ = c.cmd.Wait(); close(c.gone) }()
	done := make(chan error, 1)
	go func() {
		for {
			if _, err := c.send("", "Input.insertText", obj{"text": strings.Repeat("x", 9000)}, nil); err != nil {
				done <- err
				return
			}
		}
	}()
	select {
	case err := <-done:
		if !errors.Is(err, os.ErrDeadlineExceeded) {
			t.Fatal(err)
		}
	case <-time.After(patience + 5*time.Second):
		t.Fatal("a full pipe holds it up")
	}
	select {
	case <-c.gone:
	case <-time.After(5 * time.Second):
		t.Fatal("it still runs")
	}
	c.close()
}
