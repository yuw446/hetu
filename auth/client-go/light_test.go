package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// A pretend Hue Bridge: its certificate is made as Hue's are, with the ID as the common name and no address in it, and it keeps every request.
// What a real Bridge says while a lamp is still fading isn't known here. This one tells of the end of the fade.

const (
	theBridge = "001788fffe123456"
	theKey    = "pretend-key-0123456789"
	lampA     = "11111111-1111-4111-8111-111111111111"
	lampB     = "22222222-2222-4222-8222-222222222222"
	lampC     = "33333333-3333-4333-8333-333333333333"
)

type pretendLamp struct {
	on           bool
	bright       float64
	at           xy
	from         float64 // what it showed when its fade began
	began        time.Time
	over         time.Duration
	changes      []time.Time
	brights      []float64
	outAt        time.Time
	turnedOnByUs bool
	now          int // its white, in mirek, or 0 when it has a color
}

type pretendBridge struct {
	t      *testing.T
	mu     sync.Mutex
	lamps  map[string]*pretendLamp
	calls  []string
	status int // instead of an answer
	press  bool
	server *httptest.Server
}

type maker struct {
	key  *ecdsa.PrivateKey
	cert *x509.Certificate
}

func makeRoot(t *testing.T) maker {
	t.Helper()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	c := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "root-bridge"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour),
		IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	der, err := x509.CreateCertificate(rand.Reader, c, c, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	cert, _ := x509.ParseCertificate(der)
	return maker{key, cert}
}

func (m maker) leaf(t *testing.T, name string) tls.Certificate {
	t.Helper()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	c := &x509.Certificate{SerialNumber: big.NewInt(2), Subject: pkix.Name{CommonName: name}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), KeyUsage: x509.KeyUsageDigitalSignature}
	der, err := x509.CreateCertificate(rand.Reader, c, m.cert, &key.PublicKey, m.key)
	if err != nil {
		t.Fatal(err)
	}
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}
}

func startBridge(t *testing.T) *pretendBridge {
	t.Helper()
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	root := makeRoot(t)
	p := &pretendBridge{t: t, lamps: map[string]*pretendLamp{}}
	for i, id := range []string{lampA, lampB, lampC} {
		p.lamps[id] = &pretendLamp{on: true, bright: 40 + float64(i), at: xy{0.45, 0.41}}
	}
	roots, dial := bridgeRoots, bridgeDial
	bridgeRoots = x509.NewCertPool()
	bridgeRoots.AddCert(root.cert)
	p.present(root.leaf(t, theBridge))
	bridgeDial = func(ctx context.Context, _, addr string) (net.Conn, error) {
		if addr != "192.168.1.20:443" {
			t.Errorf("it went to %s", addr)
		}
		return (&net.Dialer{}).DialContext(ctx, "tcp", p.server.Listener.Addr().String())
	}
	was := []time.Duration{lampRest, lampFade, nightFade, nightNext, lightQuiet, lightLook, lightEnd}
	lampRest, lampFade, nightFade, nightNext, lightQuiet, lightLook, lightEnd = 50*time.Millisecond, 50*time.Millisecond, 140*time.Millisecond, 100*time.Millisecond, 3*time.Second, 40*time.Millisecond, 500*time.Millisecond
	t.Cleanup(func() {
		p.server.Close()
		bridgeRoots, bridgeDial = roots, dial
		lampRest, lampFade, nightFade, nightNext, lightQuiet, lightLook, lightEnd = was[0], was[1], was[2], was[3], was[4], was[5], was[6]
	})
	return p
}

// present starts it again with another certificate.
func (p *pretendBridge) present(c tls.Certificate) {
	if p.server != nil {
		p.server.Close()
	}
	p.server = httptest.NewUnstartedServer(p)
	p.server.TLS = &tls.Config{Certificates: []tls.Certificate{c}}
	p.server.Config.ErrorLog = log.New(io.Discard, "", 0)
	p.server.StartTLS()
}

func (p *pretendBridge) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.calls = append(p.calls, r.Method+" "+r.URL.Path)
	if p.status != 0 {
		w.Header().Set("location", "https://192.168.1.99/elsewhere")
		w.WriteHeader(p.status)
		return
	}
	body, _ := io.ReadAll(r.Body)
	if r.URL.Path == "/api" && r.Method == "POST" {
		if strings.Contains(string(body), "clientkey") {
			p.t.Error("it asked for the Entertainment key")
		}
		if !p.press {
			fmt.Fprint(w, `[{"error":{"type":101,"address":"","description":"link button not pressed"}}]`)
			return
		}
		fmt.Fprintf(w, `[{"success":{"username":"%s"}}]`, theKey)
		return
	}
	if r.Header.Get("hue-application-key") != theKey {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	id := strings.TrimPrefix(r.URL.Path, "/clip/v2/resource/light")
	if id == "" && r.Method == "GET" {
		all := []string{}
		for _, k := range []string{lampA, lampB, lampC} {
			all = append(all, p.told(k))
		}
		fmt.Fprintf(w, `{"errors":[],"data":[%s]}`, strings.Join(all, ","))
		return
	}
	id = strings.TrimPrefix(id, "/")
	l := p.lamps[id]
	if l == nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if r.Method == "GET" {
		fmt.Fprintf(w, `{"errors":[],"data":[%s]}`, p.told(id))
		return
	}
	var d struct {
		On       *struct{ On bool }
		Dimming  *struct{ Brightness float64 }
		Color    *struct{ XY xy }
		White    *struct{ Mirek int } `json:"color_temperature"`
		Dynamics struct{ Duration int }
	}
	if r.Method != "PUT" || json.Unmarshal(body, &d) != nil {
		p.t.Errorf("unexpected %s %s %s", r.Method, r.URL.Path, body)
	}
	if d.On != nil {
		l.turnedOnByUs = l.turnedOnByUs || d.On.On
		l.on = d.On.On
		l.outAt = time.Now()
	}
	if d.Dimming != nil {
		l.from, l.began, l.over = l.shows(time.Now()), time.Now(), time.Duration(d.Dynamics.Duration)*time.Millisecond
		l.bright = math.Round(d.Dimming.Brightness*2.54) / 2.54 // it keeps 254 steps
		l.changes, l.brights = append(l.changes, time.Now()), append(l.brights, l.bright)
	}
	if d.Color != nil {
		l.at, l.now = d.Color.XY, 0
	}
	if d.White != nil {
		l.now = d.White.Mirek
	}
	fmt.Fprintf(w, `{"data":[{"rid":"%s","rtype":"light"}],"errors":[]}`, id)
}

func (l *pretendLamp) shows(at time.Time) float64 {
	if !l.on {
		return 0
	}
	if k := float64(at.Sub(l.began)) / float64(max(l.over, 1)); k < 1 {
		return l.from + (l.bright-l.from)*k
	}
	return l.bright
}

func (p *pretendBridge) told(id string) string {
	l := p.lamps[id]
	white := `{"mirek":null,"mirek_valid":false}`
	if l.now > 0 {
		white = fmt.Sprintf(`{"mirek":%d,"mirek_valid":true}`, l.now)
	}
	return fmt.Sprintf(`{"id":"%s","metadata":{"name":"Lamp\u001b[31m"},"on":{"on":%t},"dimming":{"brightness":%f,"min_dim_level":0.2},"color_temperature":%s,
		"color":{"xy":{"x":%f,"y":%f},"gamut":{"red":{"x":0.6915,"y":0.3083},"green":{"x":0.17,"y":0.7},"blue":{"x":0.1532,"y":0.0475}}}}`, id, l.on, l.bright, white, l.at.X, l.at.Y)
}

func (p *pretendBridge) lamp(id string) pretendLamp {
	p.mu.Lock()
	defer p.mu.Unlock()
	return *p.lamps[id]
}

func (p *pretendBridge) by(hand func(l map[string]*pretendLamp)) {
	p.mu.Lock()
	defer p.mu.Unlock()
	hand(p.lamps)
}

func aHome() LightHome {
	return LightHome{Bridge: Bridge{"192.168.1.20", theBridge, theKey},
		Lamps: []Lamp{{"l1", "Floor", lampA}, {"l2", "Desk", lampB}, {"l3", "Not ticked", lampC}},
		Cards: []LightCard{{Card: "c-1", Name: "Party, Lights", Lamps: []string{"l1", "l2"}, Most: 0.8, Night: true}}}
}

type running struct {
	do     chan json.RawMessage
	stop   context.CancelCauseFunc
	done   chan error
	mu     sync.Mutex
	home   LightHome
	events []Event
}

func (r *running) say(s string) { r.do <- json.RawMessage(s) }
func (r *running) colors(a, b [3]float64) {
	j, _ := json.Marshal(map[string]any{"type": "light", "lamps": map[string]any{"l1": a, "l2": b}})
	r.do <- j
}
func (r *running) told(id, why string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return slices.ContainsFunc(r.events, func(e Event) bool { return e.Text == id && e.Why == why })
}

func shine(t *testing.T, home LightHome) *running {
	t.Helper()
	ctx, stop := context.WithCancelCause(context.Background())
	r := &running{do: make(chan json.RawMessage, 100), stop: stop, done: make(chan error, 1), home: home}
	return shineOn(t, newLightEngine(nil), r, ctx)
}

func shineOn(t *testing.T, e *lightEngine, r *running, ctx context.Context) *running {
	t.Helper()
	stop := r.stop
	e.home = func(Settings) LightHome { r.mu.Lock(); defer r.mu.Unlock(); return r.home }
	ready, over := make(chan bool, 1), make(chan bool)
	go func() {
		defer close(over)
		r.done <- e.Live(ctx, Settings{}, "c-1", Live{Do: r.do, Ready: func() { ready <- true }, Tell: func(e Event) { r.mu.Lock(); r.events = append(r.events, e); r.mu.Unlock() }})
	}()
	select {
	case <-ready:
	case err := <-r.done:
		r.done <- err
	case <-time.After(5 * time.Second):
		t.Fatal("it never began")
	}
	t.Cleanup(func() { stop(nil); <-over })
	return r
}

func (r *running) ended(t *testing.T) error {
	t.Helper()
	select {
	case err := <-r.done:
		return err
	case <-time.After(8 * time.Second):
		t.Fatal("it didn’t end")
		return nil
	}
}

func lampsDo(t *testing.T, what string, is func() bool) {
	t.Helper()
	for end := time.Now().Add(4 * time.Second); time.Now().Before(end); time.Sleep(5 * time.Millisecond) {
		if is() {
			return
		}
	}
	t.Fatal(what)
}

func noted() bool { f, _ := heldFile(); _, err := os.Stat(f); return err == nil }

func TestLampsFollowAndGoBack(t *testing.T) {
	p := startBridge(t)
	p.by(func(l map[string]*pretendLamp) { l[lampB].now = 366 })
	r := shine(t, aHome())
	r.colors([3]float64{1, 0, 0}, [3]float64{0, 0, 0.5})
	lampsDo(t, "the lamps didn’t follow", func() bool { return len(p.lamp(lampB).changes) == 1 })
	a, b := p.lamp(lampA), p.lamp(lampB)
	if a.at.X < 0.6 || math.Abs(a.bright-80) > 0.5 {
		t.Errorf("red, no brighter than allowed here: %+v", a)
	}
	if b.at.Y > 0.1 || math.Abs(b.bright-50) > 0.5 {
		t.Errorf("a half bright blue: %+v", b)
	}
	if !noted() {
		t.Error("nothing was noted")
	}
	r.stop(nil)
	r.ended(t)
	a, b = p.lamp(lampA), p.lamp(lampB)
	if math.Abs(a.bright-40) > 0.5 || a.at != (xy{0.45, 0.41}) || b.now != 366 {
		t.Errorf("they didn’t go back: %+v %+v", a, b)
	}
	if noted() {
		t.Error("the note is still there")
	}
	for _, c := range p.calls {
		if strings.Contains(c, lampC) || !strings.HasSuffix(c, lampA) && !strings.HasSuffix(c, lampB) {
			t.Errorf("it had no business with %s", c)
		}
	}
}

func TestPeopleInTheRoomWin(t *testing.T) {
	p := startBridge(t)
	p.by(func(l map[string]*pretendLamp) { l[lampB].on = false })
	r := shine(t, aHome())
	r.colors([3]float64{0, 1, 0}, [3]float64{0, 1, 0})
	lampsDo(t, "it didn’t follow", func() bool { return len(p.lamp(lampA).changes) == 1 })
	if !r.told("l2", "off") || len(p.lamp(lampB).changes) > 0 {
		t.Error("a lamp that is off is left alone")
	}
	p.by(func(l map[string]*pretendLamp) { l[lampA].bright = 12 })
	r.colors([3]float64{0, 0, 1}, [3]float64{0, 0, 1})
	if err := r.ended(t); err == nil || !strings.Contains(err.Error(), "by hand") {
		t.Errorf("no lamp was left: %v", err)
	}
	if a, b := p.lamp(lampA), p.lamp(lampB); a.bright != 12 || b.on || a.turnedOnByUs || b.turnedOnByUs {
		t.Errorf("what someone set stays: %+v %+v", a, b)
	}

	// Switched off by hand, and then the board closes.
	p.by(func(l map[string]*pretendLamp) { l[lampB].on = true })
	r = shine(t, aHome())
	r.colors([3]float64{0, 1, 0}, [3]float64{0, 1, 0})
	lampsDo(t, "it didn’t follow again", func() bool { return len(p.lamp(lampB).changes) == 1 })
	p.by(func(l map[string]*pretendLamp) { l[lampA].on = false })
	r.stop(nil)
	r.ended(t)
	if a := p.lamp(lampA); a.on || a.turnedOnByUs {
		t.Error("closing a board lit a lamp")
	}
}

// Whatever Hetu sends and however fast, a lamp changes at most once in a rest, and the room as a whole flashes at most once in one.
func TestRoomDoesNotFlash(t *testing.T) {
	t.Run("together", func(t *testing.T) { strobe(t, func(v float64) [3]float64 { return [3]float64{v, v, v} }) })
	t.Run("against each other", func(t *testing.T) { strobe(t, func(v float64) [3]float64 { return [3]float64{1 - v, 0, 0} }) })
}

func strobe(t *testing.T, second func(v float64) [3]float64) {
	p := startBridge(t)
	r := shine(t, aHome())
	stop := time.Now().Add(1500 * time.Millisecond)
	for began := time.Now(); time.Now().Before(stop); {
		v := float64(time.Since(began) / (lampRest * 11 / 10) % 2)
		r.colors([3]float64{v, v, v}, second(v))
		time.Sleep(4 * time.Millisecond)
	}
	a, b := p.lamp(lampA), p.lamp(lampB)
	if len(a.changes) < 5 {
		t.Fatalf("too few to tell: %d", len(a.changes))
	}
	for _, l := range []pretendLamp{a, b} {
		for i := 1; i < len(l.changes); i++ {
			if gap := l.changes[i].Sub(l.changes[i-1]); gap < lampRest {
				t.Errorf("two changes %v apart", gap)
			}
		}
	}
	// The light of both together, with their fades. A flash is a rise and a fall, each of a tenth or more.
	total := func(at time.Time) float64 {
		sum := 0.0
		for _, l := range []pretendLamp{a, b} {
			now := 40.0
			for i, c := range l.changes {
				if at.Before(c) {
					break
				}
				k := min(float64(at.Sub(c))/float64(lampFade), 1)
				if i+1 < len(l.changes) && !at.Before(l.changes[i+1]) {
					k = min(float64(l.changes[i+1].Sub(c))/float64(lampFade), 1)
				}
				now += (l.brights[i] - now) * k
			}
			sum += math.Pow(now/100, 2.2) / 2
		}
		return sum
	}
	turns, dir, edge := []time.Time{}, 0, total(a.changes[0])
	for at := a.changes[0]; at.Before(stop); at = at.Add(time.Millisecond) {
		v := total(at)
		if dir < 0 && v < edge || dir > 0 && v > edge {
			edge = v
		}
		if d := v - edge; math.Abs(d) >= 0.1 {
			dir, edge = map[bool]int{true: 1, false: -1}[d > 0], v
			turns = append(turns, at)
		}
	}
	if len(turns) < 2 {
		t.Error("the light never turned, so this says nothing")
	}
	for i := 2; i < len(turns); i++ {
		if gap := turns[i].Sub(turns[i-2]); gap < lampRest {
			t.Errorf("the room flashed twice in %v", gap)
		}
	}
	t.Logf("%d changes a lamp, %d turns of the room’s light, in %d rests", len(a.changes), len(turns), 1500/lampRest.Milliseconds())
}

func TestGoodNightGoesLampByLamp(t *testing.T) {
	p := startBridge(t)
	r := shine(t, aHome())
	r.colors([3]float64{1, 0.5, 0}, [3]float64{1, 0.5, 0})
	lampsDo(t, "it didn’t follow", func() bool { return len(p.lamp(lampB).changes) == 1 })
	r.say(`{"type":"end","how":"soon"}`) // not a way to end
	r.say(`{"type":"end","how":"night"}`)
	lampsDo(t, "the first didn’t begin", func() bool { return len(p.lamp(lampA).changes) == 2 })
	if n := len(p.lamp(lampB).changes); n != 1 {
		t.Errorf("the second goes after the first: %d", n)
	}
	r.stop(nil) // the board closes, and the night goes on
	if err := r.ended(t); err != nil {
		t.Error(err)
	}
	a, b := p.lamp(lampA), p.lamp(lampB)
	if a.on || b.on || b.outAt.Sub(a.outAt) < nightNext/2 || noted() {
		t.Errorf("one after another: %+v %+v", a, b)
	}

	// Someone at home stops it, and what isn’t out yet goes back.
	p.by(func(l map[string]*pretendLamp) { l[lampA].on, l[lampB].on = true, true })
	was := p.lamp(lampB).bright
	r = shine(t, aHome())
	r.colors([3]float64{0, 1, 0}, [3]float64{0, 1, 0})
	lampsDo(t, "it didn’t follow", func() bool { return len(p.lamp(lampB).changes) == 3 })
	r.say(`{"type":"end","how":"night"}`)
	lampsDo(t, "it didn’t begin", func() bool { return len(p.lamp(lampA).changes) == 4 })
	r.stop(Trouble{"Closed at that computer.", false})
	r.ended(t)
	if b := p.lamp(lampB); !b.on || math.Abs(b.bright-was) > 1 {
		t.Errorf("stopped at home: %+v", b)
	}
}

func TestOnlyWhatWasAllowedHere(t *testing.T) {
	p := startBridge(t)
	e := newLightEngine(func(Settings) LightHome { return aHome() })
	if o := e.Offers(context.Background(), Settings{}); len(o) != 2 || o[0].ID != "new" || o[1].ID != "c-1" || strings.Contains(fmt.Sprint(o), "Party") {
		t.Errorf("%+v", o)
	}
	if err := e.Live(context.Background(), Settings{}, "c-2", Live{}); err == nil || len(p.calls) > 0 {
		t.Error("another card drove the lights")
	}
	r := shine(t, aHome())
	for _, bad := range []string{`{"type":"light","lamps":{"l1":[1,1,2]}}`, `{"type":"light","lamps":{"l1":[1,1]}}`, `{"type":"light","lamps":{"l1":[1,1,-0.1]}}`, `{"type":"light","lamps":{"l1":null}}`,
		`{"type":"light"}`, `{"type":"scene","lamps":{"l1":[1,1,1]}}`, `[]`, `{"type":"light","lamps":{"l3":[1,1,1],"` + lampC + `":[1,1,1],"../config":[1,1,1]}}`} {
		r.say(bad)
	}
	time.Sleep(200 * time.Millisecond)
	for _, id := range []string{lampA, lampB, lampC} {
		if len(p.lamp(id).changes) > 0 {
			t.Errorf("%s changed", id)
		}
	}
	// Taken back at home while it runs.
	r.mu.Lock()
	r.home.Cards = nil
	r.mu.Unlock()
	if err := r.ended(t); err != error(errChanged) || len(p.lamp(lampA).changes) > 0 { // at once, with no color coming
		t.Errorf("it went on: %v", err)
	}
}

func TestQuietBoardLetsGo(t *testing.T) {
	p := startBridge(t)
	lightQuiet = 200 * time.Millisecond
	r := shine(t, aHome())
	r.colors([3]float64{1, 0, 0}, [3]float64{1, 0, 0})
	if err := r.ended(t); err == nil || math.Abs(p.lamp(lampA).bright-40) > 0.5 {
		t.Errorf("%v %+v", err, p.lamp(lampA))
	}
}

func TestAfterACrash(t *testing.T) {
	p := startBridge(t)
	before, red := Look{Bright: 40, Color: &xy{0.45, 0.41}}, Look{Bright: 70, Color: &xy{0.6, 0.3}}
	p.by(func(l map[string]*pretendLamp) {
		l[lampA].bright, l[lampA].at = 70, xy{0.6, 0.3}
		l[lampB].bright = 25 // someone changed this one since
		l[lampC].bright, l[lampC].at = 70, xy{0.6, 0.3}
	})
	note := []*held{{Hue: lampA, Before: before, Shows: []Look{{Bright: 5}, red}}, {Hue: lampB, Before: before, Shows: []Look{red}}, {Hue: lampC, Before: before, Shows: []Look{red}, Night: true}}
	for _, h := range note {
		h.At = time.Now()
	}
	if err := writeNote(theBridge, note); err != nil {
		t.Fatal(err)
	}
	f, _ := heldFile()
	if i, err := os.Stat(f); err != nil || i.Mode().Perm() != 0o600 {
		t.Error("the note is for this person alone")
	}
	b, err := openBridge(aHome().Bridge)
	if err != nil {
		t.Fatal(err)
	}
	p.mu.Lock()
	p.status = 503
	p.mu.Unlock()
	e := newLightEngine(nil)
	right := func() error { _, err := e.putRight(context.Background(), b); return err }
	if err := right(); err != nil || !noted() {
		t.Errorf("a busy Bridge: the note stays. %v", err)
	}
	p.mu.Lock()
	p.status = 0
	p.mu.Unlock()
	if err := right(); err != nil || noted() {
		t.Errorf("%v", err)
	}
	if a, b, c := p.lamp(lampA), p.lamp(lampB), p.lamp(lampC); math.Abs(a.bright-40) > 0.5 || b.bright != 25 || c.on {
		t.Errorf("%+v %+v %+v", a, b, c)
	}
	_ = writeNote("001788fffe000000", note)
	n := len(p.calls)
	if err := right(); err != nil || noted() || len(p.calls) != n {
		t.Error("another Bridge’s note is dropped")
	}
}

func TestBridgeIsTheOneThatWasPaired(t *testing.T) {
	p := startBridge(t)
	b := aHome().Bridge
	read := func(b Bridge) error {
		l, err := openBridge(b)
		if err != nil {
			return err
		}
		defer l.close()
		_, err = l.read(context.Background(), lampA)
		return err
	}
	if err := read(b); err != nil {
		t.Fatal(err)
	}
	for _, at := range []string{"127.0.0.1", "8.8.8.8", "169.254.1.1", "fd00::1", "bridge.local", "192.168.1.20:80", "192.168.1.20/x", "::ffff:192.168.1.20", ""} {
		if _, err := openBridge(Bridge{at, theBridge, theKey}); err == nil {
			t.Errorf("%q was taken", at)
		}
	}
	other := b
	other.ID = "001788fffe999999"
	n := len(p.calls)
	if err := read(other); err != error(errOtherBridge) || len(p.calls) != n {
		t.Errorf("another Bridge: %v", err)
	}
	other = b
	other.Key = "a-wrong-key-0123456789"
	if err := read(other); err != error(errBridgeKey) || strings.Contains(err.Error(), "192.") || strings.Contains(err.Error(), "wrong") {
		t.Errorf("a wrong key: %v", err)
	}
	p.mu.Lock()
	p.status = 307
	p.mu.Unlock()
	if err := read(b); err == nil {
		t.Error("it followed a redirect")
	}
	p.mu.Lock()
	p.status = 0
	p.mu.Unlock()

	// One with the right name that Hue didn’t sign.
	n = len(p.calls)
	p.present(makeRoot(t).leaf(t, theBridge))
	if err := read(b); err == nil || len(p.calls) != n {
		t.Error("a made-up certificate was taken")
	}
	var why Trouble
	if err := read(b); !errors.As(err, &why) || !strings.Contains(why.Text, "real one") {
		t.Errorf("%v", err)
	}
}

func TestPairing(t *testing.T) {
	p := startBridge(t)
	if _, err := pairBridge(context.Background(), "192.168.1.20"); err != error(errPress) {
		t.Errorf("before the button: %v", err)
	}
	p.press = true
	b, err := pairBridge(context.Background(), "192.168.1.20")
	if err != nil || b != aHome().Bridge {
		t.Fatalf("%v", err)
	}
	l, err := lampsOf(context.Background(), b)
	if err != nil || len(l) != 3 || l[0].Metadata.Name != "Lamp[31m" {
		t.Errorf("%v %+v", err, l)
	}
}

func TestHueRootsAreThere(t *testing.T) {
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(hueRoots) || strings.Count(string(hueRoots), "BEGIN CERTIFICATE") != 2 {
		t.Error("both of Hue’s certificates")
	}
}

// Many short jobs are no way around the rest between two changes.
func TestShortJobsDoNotFlash(t *testing.T) {
	p := startBridge(t)
	e := newLightEngine(nil)
	for end := time.Now().Add(time.Second); time.Now().Before(end); {
		ctx, stop := context.WithCancelCause(context.Background())
		r := shineOn(t, e, &running{do: make(chan json.RawMessage, 100), stop: stop, done: make(chan error, 1), home: aHome()}, ctx)
		r.colors([3]float64{1, 1, 1}, [3]float64{1, 1, 1})
		time.Sleep(3 * time.Millisecond)
		stop(nil)
		r.ended(t)
	}
	a := p.lamp(lampA)
	if len(a.changes) < 4 {
		t.Fatalf("too few to tell: %d", len(a.changes))
	}
	for i := 1; i < len(a.changes); i++ {
		if gap := a.changes[i].Sub(a.changes[i-1]); gap < lampRest {
			t.Errorf("two changes %v apart", gap)
		}
	}
}

// One lamp that fails keeps neither the others nor its own way back: it stays in the note, and the next job doesn't write over it.
func TestOneMissingLamp(t *testing.T) {
	p := startBridge(t)
	r := shine(t, aHome())
	r.colors([3]float64{1, 0, 0}, [3]float64{1, 0, 0})
	lampsDo(t, "it didn’t follow", func() bool { return len(p.lamp(lampB).changes) == 1 })
	var gone *pretendLamp
	p.by(func(l map[string]*pretendLamp) { gone = l[lampA]; delete(l, lampA) })
	r.stop(nil)
	r.ended(t)
	if b := p.lamp(lampB); math.Abs(b.bright-41) > 0.5 || !noted() {
		t.Errorf("the other goes back: %+v", b)
	}
	r = shine(t, aHome())
	r.colors([3]float64{0, 1, 0}, [3]float64{0, 1, 0})
	lampsDo(t, "it didn’t follow again", func() bool { return len(p.lamp(lampB).changes) == 3 })
	if r.told("l1", "on") || !r.told("l2", "on") {
		t.Error("a lamp that waits to be put right isn’t taken")
	}
	p.by(func(l map[string]*pretendLamp) { l[lampA] = gone })
	r.stop(nil)
	r.ended(t)
	if a := p.lamp(lampA); math.Abs(a.bright-40) > 0.5 || a.at != (xy{0.45, 0.41}) || noted() {
		t.Errorf("it went back once it was there: %+v", a)
	}
}

func TestGoodNightNeedsItsOwnTick(t *testing.T) {
	p := startBridge(t)
	home := aHome()
	home.Cards[0].Night = false
	r := shine(t, home)
	r.colors([3]float64{1, 0, 0}, [3]float64{1, 0, 0})
	lampsDo(t, "it didn’t follow", func() bool { return len(p.lamp(lampB).changes) == 1 })
	r.say(`{"type":"end","how":"night"}`)
	if err := r.ended(t); err == nil || !strings.Contains(err.Error(), "Good night isn’t") || !p.lamp(lampA).on || math.Abs(p.lamp(lampA).bright-40) > 0.5 {
		t.Errorf("%v %+v", err, p.lamp(lampA))
	}
}

// Unticked while it runs: the next good night does nothing.
func TestGoodNightTakenBack(t *testing.T) {
	p := startBridge(t)
	r := shine(t, aHome())
	r.colors([3]float64{1, 0, 0}, [3]float64{1, 0, 0})
	lampsDo(t, "it didn’t follow", func() bool { return len(p.lamp(lampB).changes) == 1 })
	r.mu.Lock()
	r.home.Cards = slices.Clone(r.home.Cards)
	r.home.Cards[0].Night = false
	r.mu.Unlock()
	r.say(`{"type":"end","how":"night"}`)
	r.ended(t)
	for _, id := range []string{lampA, lampB} {
		if l := p.lamp(id); !l.on || math.Abs(l.bright-40) > 1.5 {
			t.Errorf("%s: %+v", id, l)
		}
	}
}

// A lamp that still waits to be put right keeps its own time, however many jobs run with the others.
func TestAWaitingLampGetsOlder(t *testing.T) {
	startBridge(t)
	b, err := openBridge(aHome().Bridge)
	if err != nil {
		t.Fatal(err)
	}
	was := time.Now().Add(-5 * time.Minute).Round(0)
	waits := &held{Hue: lampC, Shows: []Look{{Bright: 5}, {Bright: 6}}, Night: true, At: was}
	r := &room{e: newLightEngine(nil), bridge: b, most: 0.8, left: []*held{waits}, tell: func(string, string) {}}
	if err := r.take(context.Background(), aHome().Lamps[0]); err != nil {
		t.Fatal(err)
	}
	if err := r.round(context.Background(), wish{lamps: map[string][3]float64{"l1": {1, 0, 0}}}); err != nil {
		t.Fatal(err)
	}
	var n heldNote
	f, _ := heldFile()
	if raw, err := os.ReadFile(f); err != nil || json.Unmarshal(raw, &n) != nil || len(n.Lamps) != 2 {
		t.Fatalf("%v %+v", err, n)
	}
	if time.Since(n.Lamps[0].At) > time.Minute || !n.Lamps[1].At.Equal(was) {
		t.Errorf("%v %v", n.Lamps[0].At, n.Lamps[1].At)
	}
}

func TestAnOldNoteIsDropped(t *testing.T) {
	p := startBridge(t)
	b, _ := openBridge(aHome().Bridge)
	shows := func(id string) []Look { l := p.lamp(id); return []Look{{Bright: l.bright, Color: &l.at}} }
	for _, c := range []struct {
		night bool
		old   time.Duration
		acts  bool
	}{{true, 5 * time.Minute, true}, {true, 20 * time.Minute, false}, {false, time.Hour, true}, {false, 24 * time.Hour, false}} {
		p.by(func(l map[string]*pretendLamp) { l[lampA].on, l[lampA].bright, l[lampA].changes = true, 70, nil })
		_ = writeNote(theBridge, []*held{{Hue: lampA, At: time.Now().Add(-c.old), Before: Look{Bright: 40}, Shows: shows(lampA), Night: c.night}})
		if _, err := newLightEngine(nil).putRight(context.Background(), b); err != nil || noted() {
			t.Errorf("%+v: %v", c, err)
		}
		if a := p.lamp(lampA); (!a.on || len(a.changes) > 0) != c.acts || a.on == (c.night && c.acts) {
			t.Errorf("%+v: %+v", c, a)
		}
	}
}
