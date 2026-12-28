package main

import (
	"context"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// The browser that draws a card for another screen: draw.go.

//go:embed draw
var drawFiles embed.FS

//go:embed draw/paced.js
var paced string

// findDrawer gives the program and what to call it, or "". Windows always has Edge.
func findDrawer() (program, name string) {
	if runtime.GOOS != "windows" {
		return findChrome()
	}
	if p := os.Getenv("HETU_CHROME"); p != "" { // for trying things out, set by whoever starts the client
		return p, "Chrome"
	}
	for _, x := range [][2]string{{`Google\Chrome\Application\chrome.exe`, "Chrome"}, {`Microsoft\Edge\Application\msedge.exe`, "Microsoft Edge"}} {
		for _, at := range programDirs() {
			p := filepath.Join(at, x[0])
			if f, err := os.Stat(p); err == nil && !f.IsDir() {
				return p, x[1]
			}
		}
	}
	return "", ""
}

type drawn struct {
	*chrome
	card []byte // its page
	says chan string

	mu         sync.Mutex
	line, held string // the sessions of the two tabs: the line's, and the card's
	ends       func()
	scale      int // dots for each point
	want       drawSize
	sizing     sync.Mutex
	hands      map[int]bool // fingers that are down, and where
	at         [mostTouch][2]float64
	began      time.Time
	count      int
}

// drawSwitches: nothing of its own, nothing of this person's, nothing kept, and nothing found by name but the other screen, which hides its number behind a
// .local one. Chrome only looks for such a name while it hides its own numbers too (WebRtcHideLocalIpsWithMdns), so that stays on: plainly puts this one's back.
var drawSwitches = []string{"--headless=new", "--remote-debugging-pipe", "--window-size=1280,1280",
	"--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE *.local", "--no-proxy-server", "--disable-quic", "--dns-prefetch-disable",
	"--auto-select-tab-capture-source-by-title=hetu-cards", "--force-high-performance-gpu", "--ignore-gpu-blocklist", "--disable-gpu-shader-disk-cache",
	"--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
	"--use-mock-keychain", "--password-store=basic", "--disable-extensions", "--disable-sync", "--disable-background-networking",
	"--disable-component-update", "--disable-default-apps", "--no-first-run", "--no-default-browser-check", "--no-service-autorun", "--disable-breakpad", "--disable-crash-reporter", "--disable-client-side-phishing-detection",
	"--disable-features=MediaRouter,DialMediaRouteProvider,GlobalMediaControls,Translate,AutofillServerCommunication,OptimizationHints",
	"--hide-scrollbars", "--mute-audio"}

func openDrawing(ctx context.Context, program, dir string, page []byte, size drawSize) (*drawn, error) {
	c := &chrome{gone: make(chan struct{}), calls: map[int]chan devMessage{}, ready: make(chan struct{}), windows: map[string]string{}, tries: map[string]int{}}
	d := &drawn{chrome: c, card: page, says: make(chan string, 64), hands: map[int]bool{}}
	c.other = d.hear
	d.scale = int(clamp(math.Ceil(size.Scale), 1, 2))
	out, ends, err := startPiped(c, program, append(append([]string{"--user-data-dir=" + dir, fmt.Sprintf("--force-device-scale-factor=%d", d.scale)}, append(drawSwitches, drawMore...)...), "about:blank"))
	if err != nil {
		return nil, err
	}
	d.ends = ends
	go func() {
		c.read(out)
		out.Close()
		_ = c.cmd.Wait()
		close(c.gone)
	}()
	if err := d.begin(ctx, size); err != nil {
		d.close()
		return nil, err
	}
	return d, nil
}

func (d *drawn) close() {
	d.chrome.close()
	d.ends()
}

func (d *drawn) begin(ctx context.Context, size drawSize) error {
	var v struct{ Product string }
	r, err := d.call("", "Browser.getVersion", nil)
	if err != nil {
		return err
	}
	if json.Unmarshal(r, &v) != nil || majorOf(v.Product) < oldestDraw {
		return Trouble{"The browser on that computer is too old to draw cards safely. Update it.", true}
	}
	for _, x := range []struct {
		do   string
		with obj
	}{
		{"Browser.setDownloadBehavior", obj{"behavior": "deny"}},
		{"Browser.grantPermissions", obj{"origin": drawHost, "permissions": []string{"displayCapture"}}},
		{"Target.setAutoAttach", obj{"autoAttach": true, "waitForDebuggerOnStart": true, "flatten": true}},
	} {
		if _, err := d.call("", x.do, x.with); err != nil {
			return err
		}
	}
	if err := d.waitFor(ctx, d.ready); err != nil {
		return err
	}
	if _, err := d.call(d.held, "Page.navigate", obj{"url": drawHost + "/cards"}); err != nil {
		return err
	}
	if _, err := d.until(ctx, d.held, `document.title`); err != nil {
		return err
	}
	// Only now: another page is another process, which forgets its size.
	if err := d.resize(size); err != nil {
		return err
	}
	r, err = d.call("", "Target.createTarget", obj{"url": "about:blank"})
	var t struct{ TargetID string }
	if err != nil || json.Unmarshal(r, &t) != nil {
		return errors.Join(err, errors.New("no second tab"))
	}
	// It was attached before the answer came.
	d.mu.Lock()
	line := d.line
	d.mu.Unlock()
	if line == "" {
		return errors.New("no second tab")
	}
	if _, err := d.call(line, "Runtime.addBinding", obj{"name": "hetuHand"}); err != nil {
		return err
	}
	if _, err := d.call(line, "Page.navigate", obj{"url": drawHost + "/line"}); err != nil {
		return err
	}
	chip, err := d.until(ctx, line, `globalThis.hetuChip ? 'x' + hetuChip() : ''`)
	if err != nil {
		return err
	}
	if chip = strings.TrimPrefix(chip, "x"); !drawSoft && (chip == "" || softDrawn.MatchString(chip)) {
		return Trouble{"The browser on that computer draws without its graphics card, so it would be slower than this screen.", true}
	}
	return nil
}

func (d *drawn) waitFor(ctx context.Context, it any) error {
	late := time.After(20 * time.Second)
	var a <-chan struct{}
	var b <-chan time.Time
	switch x := it.(type) {
	case chan struct{}:
		a = x
	case <-chan time.Time:
		b = x
	}
	select {
	case <-a:
	case <-b:
	case <-d.gone:
		return errors.New("the browser closed as it started")
	case <-ctx.Done():
		return ctx.Err()
	case <-late:
		return errors.New("the browser didn’t open a page")
	}
	return nil
}

// until runs a line in a tab until it gives something: its page may still be loading.
func (d *drawn) until(ctx context.Context, session, js string) (string, error) {
	for range 100 {
		if text, err := d.text(session, js); err != nil || text != "" {
			return text, err
		}
		if err := d.waitFor(ctx, time.After(50*time.Millisecond)); err != nil {
			return "", err
		}
	}
	return "", errors.New("the browser’s own pages didn’t open")
}

// text runs one of this file's own lines in one of the two tabs, never in the card's frame.
func (d *drawn) text(session, js string) (string, error) {
	r, err := d.call(session, "Runtime.evaluate", obj{"expression": js, "returnByValue": true, "awaitPromise": true, "userGesture": true})
	var v struct {
		Result           struct{ Value string }
		ExceptionDetails *struct{ Text string }
	}
	if err != nil {
		return "", err
	}
	if err := json.Unmarshal(r, &v); err != nil {
		return "", err
	}
	if v.ExceptionDetails != nil {
		return "", errors.New(string(r))
	}
	return v.Result.Value, nil
}

// join gives the line's tab the fields of the screen, and answers with its own.
func (d *drawn) join(f drawFields, size drawSize) (drawFields, error) {
	theirs, _ := json.Marshal(f)
	text, err := d.text(d.line, `hetuLine(`+string(theirs)+`, `+d.dots(size)+`).then((f) => JSON.stringify(f))`)
	var mine drawFields
	if err != nil {
		return mine, err
	}
	if json.Unmarshal([]byte(text), &mine) == nil {
		mine.At = plainly(mine.At, outAddress())
	}
	if !mine.fine(false) {
		return mine, errors.New("not a line: " + text)
	}
	// The pictures keep the size of the window until the size changes under them, and the same one again is no change.
	other := size.W + 1
	if size.W > 200 {
		other = size.W - 1
	}
	return mine, errors.Join(d.resize(drawSize{W: other, H: size.H}), d.resize(size))
}

// plainly adds this computer's number to the name its browser gave in its place, for a screen that can't look up names. The name stays, as the last one.
func plainly(at []drawAt, here string) []drawAt {
	if !nearby(here) {
		return at
	}
	var plain []drawAt
	for _, a := range at {
		if drawLocal.MatchString(a.Host) {
			plain = append(plain, drawAt{here, a.Port})
		}
	}
	return append(plain, at...)[:min(4, len(plain)+len(at))]
}

// outAddress is the one this computer's way out has, which is the only one that the browser uses. Nothing is sent: it only asks which it would be.
func outAddress() string {
	c, err := net.Dial("udp4", "192.0.2.1:9")
	if err != nil {
		return ""
	}
	defer c.Close()
	host, _, _ := net.SplitHostPort(c.LocalAddr().String())
	return host
}

func (d *drawn) resize(s drawSize) error {
	d.mu.Lock()
	d.want = s
	d.mu.Unlock()
	d.sizing.Lock() // many can come at once: whichever is last sets the newest
	defer d.sizing.Unlock()
	d.mu.Lock()
	s = d.want
	d.mu.Unlock()
	w, h := drawnAs(s)
	d.chrome.mu.Lock()
	d.w, d.h = int(w), int(h)
	d.chrome.mu.Unlock()
	// 0: as sharp as the browser started. Another number here would shrink the card's frame, and the picture would keep one dot for each.
	_, err := d.call(d.held, "Emulation.setDeviceMetricsOverride", obj{"width": int(w), "height": int(h), "deviceScaleFactor": 0, "mobile": false})
	d.mu.Lock()
	line := d.line
	d.mu.Unlock()
	if err != nil || line == "" {
		return err
	}
	_, err = d.text(line, `globalThis.hetuSize ? hetuSize(`+d.dots(s)+`) : ''`)
	return err
}

func drawnAs(s drawSize) (w, h float64) { return clamp(s.W, 120, 1600), clamp(s.H, 80, 1600) }

// dots is how wide and high the picture is, for line.js.
func (d *drawn) dots(s drawSize) string {
	w, h := drawnAs(s)
	return fmt.Sprintf("%d, %d", int(w)*d.scale, int(h)*d.scale)
}

// noCalls runs in every frame of the card's tab before anything else does. For calls out, the page's own headers say the same (cardHeaders), and this is the
// second lock. For execCommand it's the only one: after a press that's passed on, it could write to this computer's clipboard.
const noCalls = `for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCIceGatherer', 'WebTransport']) try { Object.defineProperty(window, k, { value: undefined, configurable: false }) } catch {}
for (const k of ['alert', 'confirm', 'prompt', 'print', 'open']) try { Object.defineProperty(window, k, { value: () => null, configurable: false }) } catch {}
try { Object.defineProperty(Document.prototype, 'execCommand', { value: () => false, configurable: false }) } catch {}`

// hear must not wait for an answer: the answers come through the same reader.
func (d *drawn) hear(m devMessage) {
	var p struct {
		SessionID          string
		WaitingForDebugger bool
		TargetInfo         struct{ TargetID, Type string }
		RequestID          string
		Request            struct{ URL, Method string }
		Name, Payload      string
	}
	if json.Unmarshal(m.Params, &p) != nil {
		return
	}
	switch m.Method {
	case "Target.attachedToTarget":
		d.attached(m.SessionID, p.SessionID, p.TargetInfo.TargetID, p.TargetInfo.Type)
	case "Fetch.requestPaused":
		d.answer(m.SessionID, p.RequestID, p.Request.URL)
	case "Page.javascriptDialogOpening":
		d.tell(m.SessionID, "Page.handleJavaScriptDialog", obj{"accept": false})
	case "Runtime.bindingCalled":
		if p.Name == "hetuHand" && m.SessionID == d.line {
			d.hand([]byte(p.Payload))
		}
	}
}

func (d *drawn) attached(from, session, target, kind string) {
	d.mu.Lock()
	held, line := kind == "page" && from == "" && d.held == "", false
	if held {
		d.held = session
	} else if kind == "page" && from == "" && d.line == "" {
		d.line, line = session, true
	}
	d.mu.Unlock()
	if kind == "page" && !held && !line { // a window the card opened
		d.tell("", "Target.closeTarget", obj{"targetId": target})
		return
	}
	d.tell(session, "Fetch.enable", obj{"patterns": []obj{{"urlPattern": "*"}}})
	if kind == "page" || kind == "iframe" {
		d.tell(session, "Page.enable", nil)
		d.tell(session, "Page.setInterceptFileChooserDialog", obj{"enabled": true})
		if !line {
			d.tell(session, "Page.addScriptToEvaluateOnNewDocument", obj{"source": noCalls + "\n" + paced, "runImmediately": true})
		} else {
			d.tell(session, "Runtime.enable", nil)
		}
	}
	d.tell(session, "Target.setAutoAttach", obj{"autoAttach": true, "waitForDebuggerOnStart": true, "flatten": true})
	d.tell(session, "Runtime.runIfWaitingForDebugger", nil)
	if held {
		d.starting.Do(func() { close(d.ready) })
	}
}

// cardHeaders seal the card's page as Hetu's own do (auth/src/custom/made.js): it reaches no address, and Connection-Allowlist stops calls between browsers.
func cardHeaders(page []byte) http.Header {
	worker := "'none'"
	if hasData.Match(page) {
		worker = "blob:"
	}
	return http.Header{"Content-Type": {"text/html; charset=utf-8"}, "Connection-Allowlist": {"()"}, "Referrer-Policy": {"no-referrer"}, "X-Content-Type-Options": {"nosniff"}, "X-DNS-Prefetch-Control": {"off"},
		"Content-Security-Policy": {"sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src " + worker + "; form-action 'none'; base-uri 'none'; frame-ancestors " + drawHost}}
}

var hasData = regexp.MustCompile(`(?i)<script\b[^>]{0,200}\btype\s*=\s*["']?hetu/data\b`)

// answer gives the tabs their own few files, the card's frame its page, and refuses everything else.
func (d *drawn) answer(session, request, at string) {
	give := func(h http.Header, body []byte) {
		all := []obj{}
		for k, v := range h {
			all = append(all, obj{"name": k, "value": v[0]})
		}
		d.tell(session, "Fetch.fulfillRequest", obj{"requestId": request, "responseCode": 200, "responseHeaders": all, "body": base64.StdEncoding.EncodeToString(body)})
	}
	name, ours := strings.CutPrefix(at, drawHost+"/")
	d.mu.Lock()
	line, held := d.line, d.held
	d.mu.Unlock()
	switch {
	case at == drawCard && session != line:
		give(cardHeaders(d.card), d.card)
		return
	case ours && (session == held && (name == "cards" || name == "cards.js") || session == line && (name == "line" || name == "line.js" || name == "wire.js" || name == "pace.js")):
		kind := "text/javascript; charset=utf-8"
		if !strings.HasSuffix(name, ".js") {
			name, kind = name+".html", "text/html; charset=utf-8"
		}
		if b, err := drawFiles.ReadFile("draw/" + name); err == nil {
			give(http.Header{"Content-Type": {kind}, "Content-Security-Policy": {"default-src 'none'; script-src " + drawHost + "; style-src 'unsafe-inline'; frame-src https://card.invalid; base-uri 'none'; form-action 'none'"}}, b)
			return
		}
	}
	d.tell(session, "Fetch.failRequest", obj{"requestId": request, "errorReason": "BlockedByClient"})
}

func (d *drawn) say(what string) {
	select {
	case d.says <- what:
	default:
	}
}

// majorOf is the number of a browser that calls itself Chrome/159.0.1.2, or 0.
func majorOf(product string) int {
	_, v, _ := strings.Cut(product, "/")
	v, _, _ = strings.Cut(v, ".")
	n, _ := strconv.Atoi(v)
	return n
}

// plainEnv leaves out what a browser has no use for.
func plainEnv() []string {
	return slices.DeleteFunc(os.Environ(), func(e string) bool {
		k, _, _ := strings.Cut(strings.ToUpper(e), "=")
		return strings.HasSuffix(k, "_PROXY") || strings.Contains(k, "KEY") || strings.Contains(k, "TOKEN") || strings.Contains(k, "SECRET") || strings.HasPrefix(k, "HETU_")
	})
}

// startPiped starts it with the ends of two pipes, and gives the end that is read here.
func startPiped(c *chrome, program string, args []string) (out *os.File, release func(), err error) {
	theirIn, in, err := os.Pipe()
	if err != nil {
		return nil, nil, err
	}
	out, theirOut, err := os.Pipe()
	if err != nil {
		theirIn.Close()
		in.Close()
		return nil, nil, err
	}
	c.in, c.cmd = in, exec.CommandContext(context.Background(), program, args...) // plain Command refuses the Cancel that startTied sets
	c.cmd.Env = plainEnv()
	release, err = startOn(c.cmd, theirIn, theirOut)
	theirIn.Close()
	theirOut.Close()
	if err != nil {
		in.Close()
		out.Close()
		return nil, nil, err
	}
	return out, release, nil
}
