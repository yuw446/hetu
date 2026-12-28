package main

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// The browser that is installed here, run out of sight with an empty profile that is deleted afterwards. It's steered over a pipe
// (Chrome's DevTools protocol), so there is no port that a page or another program could find.

// How sharp the pictures are. When one is too big, the next step is used until another page opens.
var sharpness = []struct {
	quality int
	part    float64
}{{70, 1}, {50, 1}, {35, 1}, {35, 0.5}}

// findChrome gives the program and what to call it, or "".
func findChrome() (program, name string) {
	if runtime.GOOS == "windows" {
		return "", "" // Go can't hand it the two pipes there
	}
	if p := os.Getenv("HETU_CHROME"); p != "" { // for trying things out, set by whoever starts the client
		return p, "Chrome"
	}
	if runtime.GOOS == "darwin" {
		home, _ := os.UserHomeDir()
		for _, n := range []string{"Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"} {
			for _, at := range []string{"/Applications", filepath.Join(home, "Applications")} {
				p := filepath.Join(at, n+".app", "Contents", "MacOS", n)
				if f, err := os.Stat(p); err == nil && !f.IsDir() {
					return p, strings.TrimPrefix(n, "Google ")
				}
			}
		}
		return "", ""
	}
	for _, n := range [][2]string{{"google-chrome-stable", "Chrome"}, {"google-chrome", "Chrome"}, {"chromium", "Chromium"}, {"chromium-browser", "Chromium"}, {"microsoft-edge", "Microsoft Edge"}} {
		if p, err := exec.LookPath(n[0]); err == nil && filepath.IsAbs(p) {
			return p, n[1]
		}
	}
	return "", ""
}

type devMessage struct {
	ID        int             `json:"id,omitempty"`
	Method    string          `json:"method,omitempty"`
	Params    json.RawMessage `json:"params,omitempty"`
	Result    json.RawMessage `json:"result,omitempty"`
	SessionID string          `json:"sessionId,omitempty"`
	Error     *struct {
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

type obj = map[string]any

type chrome struct {
	l    Live
	pass *proxy

	cmd  *exec.Cmd
	in   *os.File
	gone chan struct{}

	mu      sync.Mutex
	n       int
	calls   map[int]chan devMessage
	page    string // the page's session, and its target
	target  string
	ready   chan struct{}
	w, h    int
	scale   float64
	sharp   int
	windows map[string]string // new windows whose address isn't known yet: session → target
	tries   map[string]int    // requests that were asked for the proxy's password
	writing sync.Mutex

	asks, row int    // how many times something was asked, and questions with nothing done between them
	asking    *asked // what waits for an answer: chrome_asks.go
	wants     string // the address to open again after a crash
	leaving   bool   // a page in a loop was ended for another address (stuck)
	reopened  bool   // that was done, and nobody did anything since
	still     bool   // nobody sees the page now, so no pictures
	later     bool   // the size changed while the page stood still
	ends      chan Trouble
	starting  sync.Once
	other     func(devMessage) // hears in place of hear: draw.go

	at        string // where the page is, and the site that agents may read until then: chrome_reads.go
	readable  string
	readUntil time.Time
}

// patience is how long the browser may take to read a command.
const patience = 3 * time.Second

// openChrome starts it. dir is its profile, made for this once.
func openChrome(ctx context.Context, program, dir string, pass *proxy, l Live) (*chrome, error) {
	c := &chrome{l: l, pass: pass, gone: make(chan struct{}), calls: map[int]chan devMessage{}, ready: make(chan struct{}), w: 1024, h: 640, scale: 1, windows: map[string]string{}, tries: map[string]int{}, ends: make(chan Trouble, 1)}
	theirIn, in, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	out, theirOut, err := os.Pipe()
	if err != nil {
		theirIn.Close()
		in.Close()
		return nil, err
	}
	c.in = in
	c.cmd = exec.Command(program, "--headless=new", "--remote-debugging-pipe", "--user-data-dir="+dir, "--window-size=1024,640", "--force-device-scale-factor=2",
		// The proxy is the only way out, for this computer's own addresses too.
		fmt.Sprintf("--proxy-server=http://127.0.0.1:%d", pass.port), "--proxy-bypass-list=<-loopback>", "--disable-quic", "--dns-prefetch-disable",
		"--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp",
		// Nothing of its own, nothing of this person's, and nothing kept.
		"--use-mock-keychain", "--password-store=basic", "--deny-permission-prompts", "--disable-extensions", "--disable-sync", "--disable-background-networking",
		"--disable-component-update", "--disable-default-apps", "--no-first-run", "--no-default-browser-check", "--no-service-autorun", "--disable-breakpad", "--disable-crash-reporter", "--disable-client-side-phishing-detection",
		"--disable-features=MediaRouter,DialMediaRouteProvider,GlobalMediaControls,Translate,AutofillServerCommunication,OptimizationHints",
		"--hide-scrollbars", "--mute-audio", "about:blank")
	c.cmd.ExtraFiles = []*os.File{theirIn, theirOut} // 3 and 4
	c.cmd.Env = plainEnv()
	err = c.cmd.Start()
	theirIn.Close()
	theirOut.Close()
	if err != nil {
		in.Close()
		out.Close()
		return nil, err
	}
	go func() {
		c.read(out)
		out.Close()
		_ = c.cmd.Wait()
		close(c.gone)
	}()
	if err := c.begin(ctx); err != nil {
		c.close()
		return nil, err
	}
	return c, nil
}

func (c *chrome) begin(ctx context.Context) error {
	if _, err := c.call("", "Browser.setDownloadBehavior", obj{"behavior": "deny", "eventsEnabled": true}); err != nil {
		return err
	}
	// With none granted, every permission a page may ask for is refused.
	if _, err := c.call("", "Browser.grantPermissions", obj{"permissions": []string{}}); err != nil {
		return err
	}
	if _, err := c.call("", "Target.setAutoAttach", obj{"autoAttach": true, "waitForDebuggerOnStart": true, "flatten": true}); err != nil {
		return err
	}
	select {
	case <-c.ready:
	case <-c.gone:
		return errors.New("the browser closed as it started")
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(20 * time.Second):
		return errors.New("the browser didn’t open a page")
	}
	go c.tend()
	return c.look()
}

// lookLater is look after a question was answered, for a size that changed meanwhile.
func (c *chrome) lookLater() {
	c.mu.Lock()
	due := c.later
	c.later = false
	c.mu.Unlock()
	if due {
		go func() { _ = c.look() }()
	}
}

// look sets the page's size and starts the pictures of it.
func (c *chrome) look() error {
	c.mu.Lock()
	page, w, h, scale, s, still := c.page, c.w, c.h, c.scale, sharpness[c.sharp], c.still
	if c.asking != nil && !c.asking.list {
		c.later = true
		c.mu.Unlock()
		return nil
	}
	c.mu.Unlock()
	_, _ = c.call(page, "Page.stopScreencast", nil)
	if _, err := c.call(page, "Emulation.setDeviceMetricsOverride", obj{"width": w, "height": h, "deviceScaleFactor": scale, "mobile": false}); err != nil {
		return err
	}
	if still {
		return nil
	}
	_, err := c.call(page, "Page.startScreencast", obj{"format": "jpeg", "quality": s.quality, "maxWidth": int(float64(w) * scale * s.part), "maxHeight": int(float64(h) * scale * s.part)})
	return err
}

// close ends it, whatever it's doing.
func (c *chrome) close() {
	go func() { _, _ = c.call("", "Browser.close", nil) }()
	select {
	case <-c.gone:
	case <-time.After(2 * time.Second):
		_ = c.cmd.Process.Kill()
		select {
		case <-c.gone:
		case <-time.After(2 * time.Second):
		}
	}
	_ = c.in.Close()
}

// ---------- the pipe ----------

func (c *chrome) send(session, method string, params any, answer chan devMessage) (int, error) {
	if params == nil {
		params = obj{}
	}
	p, err := json.Marshal(params)
	if err != nil {
		return 0, err
	}
	c.mu.Lock()
	c.n++
	id := c.n
	if answer != nil {
		c.calls[id] = answer
	}
	c.mu.Unlock()
	b, err := json.Marshal(devMessage{ID: id, Method: method, Params: p, SessionID: session})
	if err != nil {
		return id, err
	}
	c.writing.Lock()
	defer c.writing.Unlock()
	// One that hangs stops reading, and a full pipe would hold this up forever. What was written may be half a command, so it's over then.
	if err = c.in.SetWriteDeadline(time.Now().Add(patience)); errors.Is(err, os.ErrNoDeadline) { // as on Windows
		late := time.AfterFunc(patience, func() { _ = c.cmd.Process.Kill() })
		defer late.Stop()
		err = nil
	}
	if err == nil {
		_, err = c.in.Write(append(b, 0))
	}
	if err != nil {
		_ = c.cmd.Process.Kill()
	}
	return id, err
}

// tell sends without waiting for an answer.
func (c *chrome) tell(session, method string, params any) {
	_, _ = c.send(session, method, params, nil)
}

var errPageSilent = errors.New("no answer")

func (c *chrome) call(session, method string, params any) (json.RawMessage, error) {
	return c.callFor(15*time.Second, session, method, params)
}

func (c *chrome) callFor(most time.Duration, session, method string, params any) (json.RawMessage, error) {
	answer := make(chan devMessage, 1)
	id, err := c.send(session, method, params, answer)
	defer func() { c.mu.Lock(); delete(c.calls, id); c.mu.Unlock() }()
	if err != nil {
		return nil, err
	}
	select {
	case m := <-answer:
		if m.Error != nil {
			return nil, fmt.Errorf("%s: %s", method, m.Error.Message)
		}
		return m.Result, nil
	case <-c.gone:
		return nil, errors.New("the browser is closed")
	case <-time.After(most):
		return nil, fmt.Errorf("%s: %w", method, errPageSilent)
	}
}

func (c *chrome) read(out *os.File) {
	lines := bufio.NewScanner(out)
	lines.Buffer(make([]byte, 0, 1<<20), 64<<20)
	lines.Split(func(data []byte, end bool) (int, []byte, error) {
		if i := bytes.IndexByte(data, 0); i >= 0 {
			return i + 1, data[:i], nil
		}
		return 0, nil, nil
	})
	for lines.Scan() {
		var m devMessage
		if json.Unmarshal(lines.Bytes(), &m) != nil {
			continue
		}
		if m.ID != 0 {
			c.mu.Lock()
			answer := c.calls[m.ID]
			delete(c.calls, m.ID)
			c.mu.Unlock()
			if answer != nil {
				answer <- m
			}
			continue
		}
		if c.other != nil {
			c.other(m)
			continue
		}
		c.hear(m)
	}
}

// ---------- what it tells ----------

func webAddress(text string) *url.URL {
	u, err := url.Parse(text)
	if err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Hostname() == "" {
		return nil
	}
	return u
}

// hear must not wait for an answer: the answers come through the same reader.
func (c *chrome) hear(m devMessage) {
	var p struct {
		SessionID           any
		WaitingForDebugger  bool
		TargetInfo          struct{ TargetID, Type, URL string }
		RequestID           string
		FrameID             string
		ResourceType        string
		Request             struct{ URL string }
		AuthChallenge       struct{ Source string }
		Data                string
		URL                 string
		Message             string
		Type                string
		DefaultPrompt       string
		ResponseStatusCode  int
		ResponseHeaders     []header
		ResponseErrorReason string
		Frame               struct{ ID, ParentID, URL, UnreachableURL string }
	}
	if json.Unmarshal(m.Params, &p) != nil {
		return
	}
	c.mu.Lock()
	page, target := c.page, c.target
	c.mu.Unlock()
	switch m.Method {
	case "Target.attachedToTarget":
		session, _ := p.SessionID.(string)
		c.attached(session, p.TargetInfo.TargetID, p.TargetInfo.Type, p.TargetInfo.URL, p.WaitingForDebugger)
		return
	case "Fetch.requestPaused":
		c.mu.Lock()
		window := c.windows[m.SessionID]
		delete(c.windows, m.SessionID)
		c.mu.Unlock()
		if window != "" {
			c.tell(m.SessionID, "Fetch.failRequest", obj{"requestId": p.RequestID, "errorReason": "Aborted"})
			if webAddress(p.Request.URL) != nil {
				c.instead(window, p.Request.URL)
			}
			return
		}
		if p.ResponseStatusCode != 0 || p.ResponseErrorReason != "" { // the second time, with the answer: only documents come here
			if wayOut(p.Request.URL, p.ResponseStatusCode, p.ResponseHeaders) {
				c.tell(m.SessionID, "Fetch.failRequest", obj{"requestId": p.RequestID, "errorReason": "Aborted"})
				c.mu.Lock()
				own := m.SessionID == c.page && p.FrameID == c.target // not what a frame in the page tried by itself
				c.mu.Unlock()
				if own {
					c.l.Tell(Event{Kind: "said", Why: "program"})
				}
				return
			}
			c.tell(m.SessionID, "Fetch.continueRequest", obj{"requestId": p.RequestID})
			return
		}
		if u := webAddress(p.Request.URL); u != nil && u.Hostname() == nowhere {
			c.tell(m.SessionID, "Fetch.failRequest", obj{"requestId": p.RequestID, "errorReason": "Aborted"})
			return
		}
		// Chrome keeps web pages from most other kinds of address by itself; this is the second lock.
		if p.ResourceType == "Document" && webAddress(p.Request.URL) == nil && !strings.HasPrefix(p.Request.URL, "blob:") && !strings.HasPrefix(p.Request.URL, "data:") && !strings.HasPrefix(p.Request.URL, "about:") {
			c.tell(m.SessionID, "Fetch.failRequest", obj{"requestId": p.RequestID, "errorReason": "BlockedByClient"})
			return
		}
		c.tell(m.SessionID, "Fetch.continueRequest", obj{"requestId": p.RequestID})
		return
	case "Fetch.authRequired":
		// The proxy's password goes in here, so it's never in the command line, where every program can read it. A site's own is left to its page.
		answer := obj{"response": "CancelAuth"}
		if p.AuthChallenge.Source == "Proxy" {
			c.mu.Lock()
			if len(c.tries) > 500 {
				clear(c.tries)
			}
			c.tries[p.RequestID]++
			first := c.tries[p.RequestID] < 3
			c.mu.Unlock()
			if first {
				answer = obj{"response": "ProvideCredentials", "username": proxyUser, "password": c.pass.password}
			}
		}
		c.tell(m.SessionID, "Fetch.continueWithAuth", obj{"requestId": p.RequestID, "authChallengeResponse": answer})
		return
	}
	switch m.Method {
	case "Page.javascriptDialogOpening":
		host := ""
		if u := webAddress(p.URL); u != nil {
			host = u.Hostname()
		}
		c.question(m.SessionID, p.Type, host, p.Message, p.DefaultPrompt)
		return
	case "Browser.downloadWillBegin":
		c.l.Tell(Event{Kind: "said", Why: "download"})
		return
	case "Page.fileChooserOpened":
		c.l.Tell(Event{Kind: "said", Why: "file"})
		return
	}
	if m.SessionID != page || page == "" {
		return
	}
	switch m.Method {
	case "Page.screencastFrame":
		c.tell(page, "Page.screencastFrameAck", obj{"sessionId": p.SessionID})
		jpeg, err := base64.StdEncoding.DecodeString(p.Data)
		if err != nil {
			return
		}
		if len(jpeg) > maxShown {
			c.mu.Lock()
			less := c.sharp < len(sharpness)-1
			if less {
				c.sharp++
			}
			c.mu.Unlock()
			if less {
				go func() { _ = c.look() }()
			}
			return
		}
		c.l.Show(jpeg)
	case "Page.frameStartedLoading", "Page.frameStoppedLoading":
		if p.FrameID != target {
			return
		}
		on := m.Method == "Page.frameStartedLoading"
		c.l.Tell(Event{Kind: "loading", On: on})
		if !on {
			go c.title()
		}
	case "Page.frameNavigated":
		if p.Frame.ParentID == "" {
			c.arrived(p.Frame.URL)
			c.unask(false)
			c.mu.Lock()
			again := c.sharp > 0
			c.sharp = 0
			c.mu.Unlock()
			if again {
				go func() { _ = c.look() }()
			}
			c.moved(cmp.Or(p.Frame.UnreachableURL, p.Frame.URL)) // Chrome's own page about one that can't be reached has that one's address
		}
	case "Page.navigatedWithinDocument":
		if p.FrameID == target {
			c.arrived(p.URL)
			c.moved(p.URL)
			go c.title()
		}
	case "Page.javascriptDialogClosed": // answered here, or the page went
		if c.standsStill() {
			c.unask(false)
			c.lookLater()
		}
	case "Inspector.targetCrashed":
		c.crashed()
	}
}

func (c *chrome) moved(to string) {
	if u := webAddress(to); u != nil {
		c.mu.Lock()
		c.wants = to
		c.mu.Unlock()
		c.l.Tell(Event{Kind: "at", Text: to})
		c.l.At(u.Hostname())
	}
}

// inField: whether what has the focus can be typed into. What is in a frame of another site can't be seen from here, so that counts as one.
const inField = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
return !!e && (e.isContentEditable || ['TEXTAREA', 'IFRAME'].includes(e.tagName) || e.tagName === 'INPUT' && !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image'].includes(e.type)); })()`

// fieldSoon tells the card, once a press has had its effect, whether there's a field to type in: a tablet shows its keyboard only then.
func (c *chrome) fieldSoon() {
	time.AfterFunc(120*time.Millisecond, func() {
		page, world, err := c.ownWorld()
		if err != nil {
			return
		}
		r, err := c.call(page, "Runtime.evaluate", obj{"expression": inField, "contextId": world, "returnByValue": true})
		var v struct{ Result struct{ Value bool } }
		if err == nil && json.Unmarshal(r, &v) == nil {
			c.l.Tell(Event{Kind: "field", On: v.Result.Value})
		}
		c.mu.Lock()
		at := webAddress(c.wants)
		c.mu.Unlock()
		if at != nil {
			c.offerList(page, world, at.Hostname())
		}
	})
}

func (c *chrome) title() {
	c.mu.Lock()
	page := c.page
	c.mu.Unlock()
	r, err := c.call(page, "Target.getTargetInfo", nil)
	var i struct{ TargetInfo struct{ Title string } }
	if err == nil && json.Unmarshal(r, &i) == nil {
		c.l.Tell(Event{Kind: "title", Text: i.TargetInfo.Title})
	}
}

// attached prepares whatever opens in the browser before anything in it runs: the page, frames of other sites and workers.
func (c *chrome) attached(session, target, kind, address string, waiting bool) {
	c.mu.Lock()
	first := kind == "page" && c.page == ""
	if first {
		c.page, c.target = session, target
	}
	c.mu.Unlock()
	if kind == "page" && !first { // a new window. Its address opens in the page there is, as soon as it's known
		if webAddress(address) != nil {
			c.instead(target, address)
			return
		}
		c.mu.Lock()
		c.windows[session] = target
		c.mu.Unlock()
		c.tell(session, "Fetch.enable", obj{"patterns": []obj{{"urlPattern": "*"}}}) // no password: it gets nowhere by itself
		c.tell(session, "Runtime.runIfWaitingForDebugger", nil)
		time.AfterFunc(5*time.Second, func() { c.tell("", "Target.closeTarget", obj{"targetId": target}) })
		return
	}
	c.tell(session, "Fetch.enable", obj{"handleAuthRequests": true, "patterns": []obj{{"urlPattern": "*"}, {"urlPattern": "*", "resourceType": "Document", "requestStage": "Response"}}})
	if kind == "page" || kind == "iframe" {
		c.tell(session, "Page.enable", nil)
		c.tell(session, "Page.setInterceptFileChooserDialog", obj{"enabled": true}) // so none ever opens
		c.tell(session, "Page.addScriptToEvaluateOnNewDocument", obj{"source": webOnly, "worldName": "hetu"})
		c.tell(session, "Page.addScriptToEvaluateOnNewDocument", obj{"source": ownLists, "worldName": "hetu"})
	}
	c.tell(session, "Target.setAutoAttach", obj{"autoAttach": true, "waitForDebuggerOnStart": true, "flatten": true})
	if waiting {
		c.tell(session, "Runtime.runIfWaitingForDebugger", nil)
	}
	if first {
		c.tell(session, "Inspector.enable", nil)
		c.starting.Do(func() { close(c.ready) })
	}
}

// webOnly drops links to other programs, such as a meeting's. Chrome would ask about them in a window that nobody sees, and the page takes no
// press until it's answered. It runs before the page's own scripts and out of their reach. What gets past it, as a frame that moves the whole page
// can, still opens nothing: see handlers in browser.go.
const webOnly = `navigation.addEventListener('navigate', (e) => { if (e.cancelable && !/^(https?|blob|data|about|javascript):/i.test(e.destination.url)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true)`

// instead closes a new window and opens its address in the page there is.
func (c *chrome) instead(window, address string) {
	c.mu.Lock()
	page := c.page
	c.mu.Unlock()
	c.tell("", "Target.closeTarget", obj{"targetId": window})
	if to := inPlace(address); to != "" {
		c.tell(page, "Page.navigate", obj{"url": to})
	}
}

// ---------- what someone does ----------

var keyCodes = map[string]int{"Enter": 13, "Tab": 9, "Escape": 27, "Backspace": 8, "Delete": 46, "ArrowDown": 40, "ArrowUp": 38, "ArrowLeft": 37, "ArrowRight": 39, "PageDown": 34, "PageUp": 33, "Home": 36, "End": 35}

func clamp(v, lo, hi float64) float64 { return max(lo, min(hi, v)) }

// do is one command. It comes from Hetu, so only what is known here is taken from it.
func (c *chrome) do(raw json.RawMessage) error {
	var d struct {
		Type, To    string
		W, H, Scale float64
		Event       struct {
			Type, Text, Key string
			At              string
			X, Y, X2, Y2    float64
			Dx, Dy, Count   float64
			Mods            int
			N, Pick         int
			Yes             bool
		}
		On bool
	}
	if json.Unmarshal(raw, &d) != nil {
		return nil
	}
	c.mu.Lock()
	page := c.page
	w, h := float64(c.w), float64(c.h)
	c.mu.Unlock()
	switch d.Type {
	case "size":
		scale := 1.0
		if d.Scale >= 1.5 {
			scale = 2
		}
		nw, nh := int(clamp(d.W, 240, 1920)), int(clamp(d.H, 160, 1400))
		c.mu.Lock()
		same := nw == c.w && nh == c.h && scale == c.scale
		c.w, c.h, c.scale = nw, nh, scale
		c.mu.Unlock()
		if same {
			return nil
		}
		return c.look()
	case "look": // whether anyone sees the page now
		c.mu.Lock()
		same := c.still == !d.On
		c.still = !d.On
		c.mu.Unlock()
		if same {
			return nil
		}
		return c.look()
	case "go":
		c.used()
		if c.standsStill() {
			c.mu.Lock()
			n := c.asking
			c.mu.Unlock()
			if n != nil {
				c.answer(n.n, false, "", 0)
			}
		}
		c.unask(true)
		return c.goTo(page, d.To)
	}
	e := d.Event
	if e.Type == "answer" {
		c.answer(e.N, e.Yes, e.Text, e.Pick)
		return nil
	}
	if e.Type == "let" {
		c.letRead(e.At)
		return nil
	}
	if e.Type == "read" {
		go c.pageRead(e.N)
		return nil
	}
	if c.standsStill() { // what is pressed now was meant for what was there before the question
		return nil
	}
	if e.Type == "copy" {
		go c.copied(e.N)
		return nil
	}
	if e.Type == "take" {
		go c.taken(e.N)
		return nil
	}
	if e.Type != "scroll" && e.Type != "move" {
		c.used()
	}
	if e.Type != "move" {
		c.unask(true)
	}
	x, y := clamp(e.X, 0, w-1), clamp(e.Y, 0, h-1)
	mouse := func(kind string, x, y float64, more obj) error {
		p := obj{"type": kind, "x": x, "y": y}
		for k, v := range more {
			p[k] = v
		}
		_, err := c.send(page, "Input.dispatchMouseEvent", p, nil)
		return err
	}
	switch e.Type {
	case "press": // a click, or a drag when it ends somewhere else
		x2, y2, count := clamp(e.X2, 0, w-1), clamp(e.Y2, 0, h-1), int(clamp(e.Count, 1, 3))
		_ = mouse("mouseMoved", x, y, nil)
		_ = mouse("mousePressed", x, y, obj{"button": "left", "buttons": 1, "clickCount": count})
		if x2 != x || y2 != y {
			_ = mouse("mouseMoved", (x+x2)/2, (y+y2)/2, obj{"button": "left", "buttons": 1})
			_ = mouse("mouseMoved", x2, y2, obj{"button": "left", "buttons": 1})
		}
		err := mouse("mouseReleased", x2, y2, obj{"button": "left", "clickCount": count})
		c.fieldSoon()
		return err
	case "move": // the mouse rests there
		return mouse("mouseMoved", x, y, nil)
	case "right":
		_ = mouse("mouseMoved", x, y, nil)
		_ = mouse("mousePressed", x, y, obj{"button": "right", "buttons": 2, "clickCount": 1})
		return mouse("mouseReleased", x, y, obj{"button": "right", "clickCount": 1})
	case "scroll":
		return mouse("mouseWheel", x, y, obj{"deltaX": clamp(e.Dx, -5000, 5000), "deltaY": clamp(e.Dy, -5000, 5000)})
	case "text":
		if e.Text != "" {
			_, err := c.send(page, "Input.insertText", obj{"text": cut(e.Text, 20_000)}, nil)
			return err
		}
	case "all":
		mod := 2
		if runtime.GOOS == "darwin" {
			mod = 4
		}
		_, err := c.send(page, "Input.dispatchKeyEvent", obj{"type": "keyDown", "key": "a", "code": "KeyA", "modifiers": mod, "commands": []string{"selectAll"}}, nil)
		return err
	case "key":
		code, ok := keyCodes[e.Key]
		if !ok {
			return nil
		}
		p := obj{"type": "keyDown", "key": e.Key, "code": e.Key, "windowsVirtualKeyCode": code, "modifiers": e.Mods & 15}
		if e.Key == "Enter" {
			p["text"] = "\r"
		}
		_, _ = c.send(page, "Input.dispatchKeyEvent", p, nil)
		up := obj{"type": "keyUp", "key": e.Key, "code": e.Key, "windowsVirtualKeyCode": code, "modifiers": e.Mods & 15}
		_, err := c.send(page, "Input.dispatchKeyEvent", up, nil)
		if e.Key == "Tab" || e.Key == "ArrowDown" || e.Key == "ArrowUp" {
			c.fieldSoon()
		}
		return err
	}
	return nil
}

func (c *chrome) goTo(page, to string) error {
	switch to {
	case "reload":
		c.mu.Lock()
		here := c.wants
		c.mu.Unlock()
		if webAddress(here) == nil || !c.stuck(page, here) {
			c.tell(page, "Page.reload", nil)
		}
	case "stop":
		c.tell(page, "Page.stopLoading", nil)
	case "back", "forward":
		r, err := c.call(page, "Page.getNavigationHistory", nil)
		if err != nil {
			return err
		}
		var h struct {
			CurrentIndex int
			Entries      []struct {
				ID  int
				URL string
			}
		}
		if err := json.Unmarshal(r, &h); err != nil {
			return err
		}
		i := h.CurrentIndex + 1
		if to == "back" {
			i -= 2
		}
		if i >= 0 && i < len(h.Entries) && webAddress(h.Entries[i].URL) != nil && !c.stuck(page, h.Entries[i].URL) {
			c.tell(page, "Page.navigateToHistoryEntry", obj{"entryId": h.Entries[i].ID})
		}
	default:
		if to = inPlace(to); to != "" && !c.stuck(page, to) {
			c.mu.Lock()
			c.wants = to
			c.mu.Unlock()
			c.tell(page, "Page.navigate", obj{"url": to})
		}
	}
	return nil
}
