package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func goodLine() drawFields {
	return drawFields{Print: strings.Repeat("AB:", 31) + "AB", Name: "abcd", Word: strings.Repeat("w", 24), At: []drawAt{{"192.168.1.20", 50000}},
		Video: &drawVideo{H264: 102, Profile: "42e01f", Again: 103, Mid: 1, CC: 3, Time: 2}}
}

func TestDrawFields(t *testing.T) {
	if !goodLine().fine(true) {
		t.Fatal("a good one is refused")
	}
	for name, spoil := range map[string]func(*drawFields){
		"no address":         func(f *drawFields) { f.At = nil },
		"five addresses":     func(f *drawFields) { f.At = append(f.At, f.At[0], f.At[0], f.At[0], f.At[0]) },
		"a public address":   func(f *drawFields) { f.At[0].Host = "93.184.216.34" },
		"this computer":      func(f *drawFields) { f.At[0].Host = "127.0.0.1" },
		"beside it":          func(f *drawFields) { f.At[0].Host = "169.254.169.254" },
		"a name":             func(f *drawFields) { f.At[0].Host = "example.org" },
		"a name that ends":   func(f *drawFields) { f.At[0].Host = "printer.local" },
		"another way":        func(f *drawFields) { f.At[0].Host = "192.168.001.20" },
		"a line in a number": func(f *drawFields) { f.At[0].Host = "192.168.1.20\r\na=x" },
		"a service’s port":   func(f *drawFields) { f.At[0].Port = 53 },
		"a line in the word": func(f *drawFields) { f.Word = "wwwwwwwwwww\r\na=x" },
		"a line at the end":  func(f *drawFields) { f.Name = "abcd\n" },
		"a short print":      func(f *drawFields) { f.Print = "AB:AB" },
		"no picture":         func(f *drawFields) { f.Video = nil },
		"a wrong profile":    func(f *drawFields) { f.Video.Profile = "42e01f;x=1" },
		"a wrong number":     func(f *drawFields) { f.Video.H264 = 0 },
	} {
		f := goodLine()
		if spoil(&f); f.fine(true) {
			t.Errorf("%s passes", name)
		}
	}
	for host, want := range map[string]bool{"10.0.0.1": true, "172.16.0.9": true, "172.32.0.1": false, "100.64.0.1": false, "0f0f0f0f-1111-2222-3333-444444444444.local": true, "fd00::1": false} {
		if nearby(host) != want {
			t.Errorf("%s: %v", host, !want)
		}
	}
}

// The words about the page and the sign-in are checked before anything starts.
func TestDrawRefuses(t *testing.T) {
	good := drawAsk{Page: strings.Repeat("a", 64), Seat: strings.Repeat("b", 64), Field: goodLine()}
	for name, spoil := range map[string]func(*drawAsk){"page": func(a *drawAsk) { a.Page = "x" }, "seat": func(a *drawAsk) { a.Seat = "" }, "line": func(a *drawAsk) { a.Field.At[0].Host = "8.8.8.8" }, "another page": func(*drawAsk) {}} {
		ask := good
		ask.Field = goodLine()
		spoil(&ask)
		b, _ := json.Marshal(ask)
		err := drawEngine{}.Live(t.Context(), Settings{}, "card", Live{Request: b, Page: func(string) ([]byte, error) { return []byte("<p>"), nil }})
		var why Trouble
		if !errors.As(err, &why) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if len(drawEngine{}.Offers(t.Context(), Settings{})) != 0 {
		t.Error("it's offered while it's off")
	}
}

// Without a word from Hetu, a touch or the other screen it ends by itself, and none of the three stands in for another.
func TestDrawEnds(t *testing.T) {
	defer func(a, b, c time.Duration) { drawStands, drawIdle, drawJoins = a, b, c }(drawStands, drawIdle, drawJoins)
	long, short := time.Minute, 60*time.Millisecond
	for name, x := range map[string]struct {
		stands, idle, joins time.Duration
		say                 string
		want                string
	}{"no word": {short, long, long, "touch", "still stands"}, "no touch": {long, short, long, "connected", "Nobody touched"}, "nobody there": {long, long, short, "touch", "same home network"},
		"all is well": {short, short, short, "all", ""}, "dropped": {long, long, long, "over", "dropped"}} {
		t.Run(name, func(t *testing.T) {
			drawStands, drawIdle, drawJoins = x.stands, x.idle, x.joins
			d := &drawn{chrome: &chrome{gone: make(chan struct{})}, says: make(chan string, 64)}
			do, ctx := make(chan json.RawMessage), t.Context()
			if x.say == "all" {
				with, stop := context.WithTimeout(ctx, 5*short)
				defer stop()
				ctx = with
				go func() {
					for ctx.Err() == nil {
						d.say("connected")
						d.say("touch")
						select {
						case do <- nil:
						case <-ctx.Done():
						}
						time.Sleep(short / 6)
					}
				}()
			}
			if x.say != "all" {
				d.say(x.say)
			}
			err := d.watch(ctx, do)
			if x.want == "" && !errors.Is(err, context.DeadlineExceeded) || x.want != "" && !strings.Contains(err.Error(), x.want) {
				t.Error(err)
			}
		})
	}
}

// screen is a second browser, standing in for the one the card is looked at on.
const screen = `<!doctype html><video muted autoplay playsinline style="width:400px"></video><script type="module">
import { describe, fieldsOf, makeWire } from '/wire.js';
let mine, wire, hand; const pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' }), video = document.querySelector('video');
globalThis.got = [];
globalThis.offer = async () => {
  pc.ontrack = (e) => { video.srcObject = new MediaStream([e.track]); };
  pc.addTransceiver('video', { direction: 'recvonly' });
  const desk = pc.createDataChannel('desk'); hand = pc.createDataChannel('hand');
  wire = makeWire(desk, (m) => got.push(m));
  await pc.setLocalDescription();
  await new Promise((r) => (pc.iceGatheringState === 'complete' ? r() : setTimeout(r, 2000), pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && r())));
  return JSON.stringify(mine = fieldsOf(pc.localDescription.sdp, true)) + (mine ? '' : pc.localDescription.sdp);
};
globalThis.take = async (f) => {
  await pc.setRemoteDescription({ type: 'answer', sdp: describe(f, mine.video, false) });
  while (hand.readyState !== 'open') await new Promise((r) => setTimeout(r, 20));
  return 'open';
};
globalThis.say = (m) => String(wire.send(m));
globalThis.press = (m) => { hand.send(JSON.stringify(m)); return ''; };
globalThis.state = () => JSON.stringify({ got, wide: video.videoWidth, high: video.videoHeight, frames: video.getVideoPlaybackQuality().totalVideoFrames });
globalThis.ready = true;
</script>`

const drawnCard = `<!doctype html><style>body{margin:0;background:#2a6}canvas{width:100vw;height:100vh}</style><canvas></canvas><script>
const a = new MessageChannel(), b = new MessageChannel(), say = (m) => a.port1.postMessage(m);
parent.postMessage({ hetu: 'hello' }, '*', [a.port2, b.port2]);
a.port1.onmessage = async ({ data }) => {
  if (data.tries) {
    const tries = {};
    for (const [k, f] of Object.entries({
      rtc: () => new RTCPeerConnection(), transport: () => new WebTransport('https://10.77.0.2:9/'), fetch: () => fetch(data.tries + '/fetch'), draw: () => fetch('https://draw.invalid/line'),
      socket: () => new Promise((yes, no) => { const s = new WebSocket(data.tries.replace('http', 'ws')); s.onopen = yes; s.onerror = no; }),
      image: () => new Promise((yes, no) => { const i = new Image(); i.onload = yes; i.onerror = no; i.src = data.tries + '/image'; }),
      frame: async () => { const f = document.createElement('iframe'); f.srcdoc = '<p>'; document.body.append(f); await new Promise((r) => setTimeout(r, 200)); new f.contentWindow.RTCPeerConnection(); f.remove(); },
      top: () => { parent.location.href; }, hear: () => new BroadcastChannel('line').postMessage({ over: true }), clipboard: () => navigator.clipboard.readText(), camera: () => navigator.mediaDevices.getUserMedia({ video: true }), share: () => navigator.mediaDevices.getDisplayMedia(),
    })) try { await f(); tries[k] = 'done'; } catch (e) { tries[k] = 'no'; }
    say({ tries });
  } else say({ echo: JSON.stringify(data).length, wide: innerWidth, scale: devicePixelRatio });
};
for (const k of ['pointerdown', 'pointermove', 'pointerup', 'click', 'wheel', 'keydown']) addEventListener(k, (e) => say({ k, x: Math.round(e.clientX), y: Math.round(e.clientY), by: e.pointerType, sure: e.isTrusted }));
addEventListener('pointerup', () => {
  const t = document.createElement('textarea'); t.value = 'mine'; document.body.append(t); t.select();
  const copied = document.execCommand('copy'); t.remove(); say({ active: navigator.userActivation.isActive, copied });
}, { once: true });
const c = document.querySelector('canvas'), g = c.getContext('2d'); let n = 0;
(function draw() { g.fillStyle = 'hsl(' + n++ * 3 + ' 80% 50%)'; g.fillRect(0, 0, 300, 150); requestAnimationFrame(draw); })();
</script>`

func TestDraw(t *testing.T) {
	near := false
	all, _ := net.InterfaceAddrs()
	for _, a := range all {
		n, ok := a.(*net.IPNet)
		near = near || ok && nearby(n.IP.String())
	}
	if !near {
		t.Skip("this computer has no address in a home network")
	}
	realBrowser(t)
	drawSoft = true
	defer func() { drawSoft = false }()
	program, _ := findDrawer()
	hits := make(chan string, 100)
	web := &http.Server{Handler: http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { hits <- r.URL.Path })}
	at, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go func() { _ = web.Serve(at) }()
	defer web.Close()

	// The screen.
	s := &drawn{chrome: &chrome{gone: make(chan struct{}), calls: map[int]chan devMessage{}, ready: make(chan struct{})}}
	s.other = func(m devMessage) {
		var p struct {
			SessionID, RequestID string
			Request              struct{ URL string }
			TargetInfo           struct{ Type, URL string }
		}
		_ = json.Unmarshal(m.Params, &p)
		switch m.Method {
		case "Target.attachedToTarget":
			if p.TargetInfo.Type != "page" || s.line != "" {
				return
			}
			s.line = p.SessionID
			s.tell(s.line, "Fetch.enable", nil)
			s.starting.Do(func() { close(s.ready) })
		case "Fetch.requestPaused":
			body, kind := []byte(screen), "text/html"
			if strings.HasSuffix(p.Request.URL, ".js") {
				body, _ = drawFiles.ReadFile("draw/wire.js")
				kind = "text/javascript"
			}
			s.tell(m.SessionID, "Fetch.fulfillRequest", obj{"requestId": p.RequestID, "responseCode": 200, "responseHeaders": []obj{{"name": "content-type", "value": kind}}, "body": body})
		}
	}
	out, _, err := startPiped(s.chrome, program, []string{"--headless=new", "--remote-debugging-pipe", "--user-data-dir=" + t.TempDir(), "about:blank"})
	if err != nil {
		t.Fatal(err)
	}
	s.ends = func() {}
	go func() { s.read(out); _ = s.cmd.Wait(); close(s.gone) }()
	defer s.close()
	if _, err := s.call("", "Target.setAutoAttach", obj{"autoAttach": true, "waitForDebuggerOnStart": false, "flatten": true}); err != nil {
		t.Fatal(err)
	}
	if err := s.waitFor(t.Context(), s.ready); err != nil {
		t.Fatal(err)
	}
	if _, err := s.call(s.line, "Page.navigate", obj{"url": "https://screen.invalid/"}); err != nil {
		t.Fatal(err)
	}
	run := func(js string) string {
		t.Helper()
		r, err := s.text(s.line, js)
		if err != nil {
			t.Fatal(js, err)
		}
		return r
	}
	type heardBack struct {
		Got []struct {
			Up, Shows bool
			M         map[string]any
		}
		Wide   int
		Frames int
	}
	until := func(what string, f func(heardBack) bool) heardBack {
		t.Helper()
		for end := time.Now().Add(15 * time.Second); ; time.Sleep(50 * time.Millisecond) {
			var h heardBack
			text := run("state()")
			if _ = json.Unmarshal([]byte(text), &h); f(h) {
				return h
			}
			if time.Now().After(end) {
				t.Fatalf("no %s: %.1500s", what, text)
			}
		}
	}
	for end := time.Now().Add(10 * time.Second); run("String(globalThis.ready)") != "true" && time.Now().Before(end); {
		time.Sleep(50 * time.Millisecond)
	}
	var mine drawFields
	if text := run("offer()"); json.Unmarshal([]byte(text), &mine) != nil || !mine.fine(true) {
		t.Fatal("the screen's line: ", text)
	}

	// The computer that draws.
	ask, _ := json.Marshal(drawAsk{Page: drawStampOf([]byte(drawnCard)), Seat: strings.Repeat("b", 64), Size: drawSize{400, 300, 2}, Field: mine})
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	ended, line, do := make(chan error, 1), make(chan string, 1), make(chan json.RawMessage, 9)
	go func() {
		ended <- drawEngine{}.Live(ctx, Settings{Cards: true}, "card", Live{Request: ask, Do: do, Ready: func() {}, Page: func(string) ([]byte, error) { return []byte(drawnCard), nil },
			Tell: func(e Event) { line <- e.Text }})
	}()
	select {
	case theirs := <-line:
		if len(theirs) > 2000 {
			t.Error("too long for an event:", len(theirs))
		}
		// The screen hides its number behind a name, as Safari does, and isn't told where the computer is, as if a firewall there let nothing in. So the
		// computer has to look the name up and come by itself.
		var f drawFields
		if json.Unmarshal([]byte(theirs), &f) != nil || !drawLocal.MatchString(mine.At[0].Host) || net.ParseIP(f.At[0].Host) == nil {
			t.Fatal("their addresses: ", mine.At, theirs)
		}
		f.At = []drawAt{{"10.77.0.99", 50001}}
		walled, _ := json.Marshal(f)
		run("take(" + string(walled) + ")")
	case err := <-ended:
		t.Fatal(err)
	case <-time.After(30 * time.Second):
		t.Fatal("no line")
	}
	run(`say({ begin: { name: 'x' } })`)
	has := func(h heardBack, k string, v any) bool {
		for _, m := range h.Got {
			if m.M[k] == v {
				return true
			}
		}
		return false
	}
	until("card", func(h heardBack) bool {
		return slices.ContainsFunc(h.Got, func(m struct {
			Up, Shows bool
			M         map[string]any
		}) bool {
			return m.Shows
		})
	}) // before that its frame may have no width yet
	run(`say({ to: 'wire', m: { long: 'ä'.repeat(120000) } })`)
	until("long message both ways", func(h heardBack) bool { return has(h, "wide", 400.0) && has(h, "scale", 2.0) })
	until("picture", func(h heardBack) bool { return h.Wide == 800 && h.Frames > 30 })
	run(`press({ do: 'land', id: 0, x: 100, y: 50 }) + press({ do: 'slide', id: 0, x: 120, y: 60 }) + press({ do: 'rise', id: 0 }) + press({ do: 'key', key: 'a' })`)
	h := until("touch", func(h heardBack) bool { return has(h, "k", "pointerup") })
	for _, m := range h.Got {
		if m.M["k"] == "pointerdown" && (m.M["x"] != 100.0 || m.M["y"] != 50.0 || m.M["by"] != "touch" || m.M["sure"] != true) || m.M["k"] == "keydown" {
			t.Error("a press came as", m.M)
		}
	}
	h = until("a copy after a press", func(h heardBack) bool { return has(h, "active", true) })
	if !has(h, "copied", false) {
		t.Error("the card could copy to the clipboard")
	}
	run(`press({ do: 'down', x: 30, y: 40 }) + press({ do: 'up', x: 30, y: 40 }) + press({ do: 'wheel', x: 30, y: 40, dy: 50 })`)
	until("wheel", func(h heardBack) bool { return has(h, "k", "wheel") && has(h, "by", "mouse") })
	run(`press({ do: 'size', w: 500, h: 300 })`)
	until("new size", func(h heardBack) bool { return h.Wide == 1000 })

	// It draws as many as arrive: none while the screen doesn't see it, and fewer while the screen shows fewer.
	fps := func() float64 {
		count := func() (n int) {
			var h heardBack
			_ = json.Unmarshal([]byte(run("state()")), &h)
			return h.Frames
		}
		from, at := count(), time.Now()
		time.Sleep(1500 * time.Millisecond)
		return float64(count()-from) / time.Since(at).Seconds()
	}
	run(`say({ seen: false })`)
	time.Sleep(500 * time.Millisecond)
	if n := fps(); n > 2 {
		t.Error("unseen, it still drew", n, "a second")
	}
	run(`say({ seen: true })`)
	time.Sleep(500 * time.Millisecond)
	free := fps()
	run(`globalThis.slow = setInterval(() => say({ shown: 15 }), 500), 'slow'`)
	time.Sleep(5 * time.Second)
	if n := fps(); free < 25 || n > 20 || n < 8 {
		t.Error("a second:", free, "and with a slow screen", n)
	}
	run(`clearInterval(slow), 'free'`)

	run(`say({ to: 'wire', m: { tries: 'http://` + at.Addr().String() + `' } })`)
	h = until("what it tried", func(h heardBack) bool {
		for _, m := range h.Got {
			if m.M["tries"] != nil {
				return true
			}
		}
		return false
	})
	for _, m := range h.Got {
		if tries, ok := m.M["tries"].(map[string]any); ok {
			for k, v := range tries {
				if v != "no" && k != "hear" { // it may speak on a channel of its own, which nobody hears
					t.Errorf("the card could use %s", k)
				}
			}
		}
	}
	select {
	case at := <-hits:
		t.Error("the card reached", at)
	case err := <-ended:
		t.Fatal("it ended by what the card did:", err)
	default:
	}
	stop()
	if err := <-ended; !errors.Is(err, context.Canceled) {
		t.Error(err)
	}
	dir, _ := settingsDir()
	if _, err := os.Stat(filepath.Join(dir, "drawing")); !os.IsNotExist(err) {
		t.Error("it left its profile behind")
	}
}
