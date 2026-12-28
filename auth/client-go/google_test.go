package main

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	aKey     = "AIza-the-key-itself"
	aPic     = `{"model":"gemini-nano-banana-3","store":false,"input":[{"type":"text","text":"A red cup “红杯”"}],"response_format":{"type":"image","mime_type":"image/jpeg","aspect_ratio":"1:1","image_size":"1K"}}`
	aClip    = `{"model":"gemini-omni-1.2-flash","input":[{"type":"text","text":"a walk"}],"response_format":{"type":"video","aspect_ratio":"16:9","resolution":"720p","duration":"8s","delivery":"uri"},"generation_config":{"video_config":{"task":"text_to_video"}},"background":true,"store":true}`
	aWriting = `{"systemInstruction":{"parts":[{"text":"Be brief."}]},"contents":[{"role":"user","parts":[{"text":"hi"}]}],"generationConfig":{"maxOutputTokens":500}}`
)

type googleBox struct {
	*httptest.Server // Hetu
	t                *testing.T
	half             string
	down             chan string
	halt             chan string
	hangUp           func()

	mu      sync.Mutex
	says    []said
	bytes   map[string][]byte // of the parts, by job
	partsAt []string
	how     string        // the answer to "begins": "" is a yes
	slow    time.Duration // how long the next answer to "begins" takes to arrive
	busy    bool          // that one is a 503
	asked   []string
	web     http.HandlerFunc // Google's
	state   State
}

func (g *googleBox) look(f func()) { g.mu.Lock(); defer g.mu.Unlock(); f() }

func (g *googleBox) of(job string) (all []said) {
	g.look(func() {
		for _, s := range g.says {
			if s.Job == job {
				all = append(all, s)
			}
		}
	})
	return
}

func (g *googleBox) end(job string) said {
	g.t.Helper()
	wait(g.t, "the end of "+job, func() bool { all := g.of(job); return len(all) > 0 && all[len(all)-1].last() })
	all := g.of(job)
	return all[len(all)-1]
}

func (g *googleBox) text(job string) (s string) {
	for _, x := range g.of(job) {
		s += x.Text
	}
	return
}

func (g *googleBox) times() (n int) { g.look(func() { n = len(g.asked) }); return }

// ask locks the key as Hetu does. about is what it's locked for, when that isn't the request itself.
func (g *googleBox) ask(job, do, model, of, body string, about ...string) {
	g.t.Helper()
	request := map[string]any{"do": do, "key": lockIt(g.t, g.half, aKey, append(about, lockedAbout("pc-1", job, googleAsk{Do: do, Model: model, Of: of, Body: body}))[0])}
	for name, v := range map[string]string{"model": model, "of": of, "body": body} {
		if v != "" {
			request[name] = v
		}
	}
	b, _ := json.Marshal(map[string]any{"type": "job", "job": job, "engine": "google", "id": "google", "request": request})
	g.down <- string(b)
}

func lockIt(t *testing.T, half, key, about string) map[string]string {
	t.Helper()
	b, _ := base64.RawURLEncoding.DecodeString(half)
	theirs, err := ecdh.X25519().NewPublicKey(b)
	if err != nil {
		t.Fatal(err)
	}
	mine, _ := ecdh.X25519().GenerateKey(rand.Reader)
	shared, _ := mine.ECDH(theirs)
	secret, _ := hkdf.Key(sha256.New, shared, append(mine.PublicKey().Bytes(), b...), "hetu google key v1", 32)
	block, _ := aes.NewCipher(secret)
	gcm, _ := cipher.NewGCM(block)
	iv := make([]byte, 12)
	_, _ = rand.Read(iv)
	e := base64.RawURLEncoding.EncodeToString
	return map[string]string{"pub": e(mine.PublicKey().Bytes()), "iv": e(iv), "box": e(gcm.Seal(nil, iv, []byte(key), []byte(about)))}
}

// certFor makes a certificate for these names, and the pool that trusts it.
func certFor(t *testing.T, names ...string) (tls.Certificate, *x509.CertPool) {
	t.Helper()
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	is := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: names, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true}
	der, err := x509.CreateCertificate(rand.Reader, is, is, &k.PublicKey, k)
	if err != nil {
		t.Fatal(err)
	}
	c, _ := x509.ParseCertificate(der)
	pool := x509.NewCertPool()
	pool.AddCert(c)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: k}, pool
}

func googleHere(t *testing.T) *googleBox {
	t.Helper()
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	t.Setenv("HTTPS_PROXY", "http://127.0.0.1:1") // it isn't asked: Google is reached straight
	was, web := googleSystem, googleWeb
	googleSystem = runtime.GOOS
	g := &googleBox{t: t, down: make(chan string, 99), halt: make(chan string), bytes: map[string][]byte{}}
	g.web = func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, `{"ok":true}`) }
	cert, pool := certFor(t, "generativelanguage.googleapis.com", "*.googleusercontent.com", "evil.example")
	google := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		var f http.HandlerFunc
		g.look(func() {
			g.asked = append(g.asked, strings.Join([]string{r.Method, r.Host, r.URL.String(), r.Header.Get("x-goog-api-key"), string(b)}, " "))
			f = g.web
		})
		f(w, r)
	}))
	google.TLS = &tls.Config{Certificates: []tls.Certificate{cert}}
	google.StartTLS()
	googleWeb.roots = pool
	googleWeb.dial = func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, google.Listener.Addr().String())
	}
	g.Server = httptest.NewServer(http.HandlerFunc(g.hetu))
	s := Settings{Hetu: g.URL, ID: "pc-1", Name: "Mac", Token: "hetu_pc_x", Google: &Google{On: true}}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	k, err := googlePair(true)
	if err != nil {
		t.Fatal(err)
	}
	g.half = base64.RawURLEncoding.EncodeToString(k.PublicKey().Bytes())
	ctx, stop := context.WithCancel(context.Background())
	over := make(chan struct{})
	go func() {
		defer close(over)
		_ = stay(ctx, s, t.Logf, func(st State) { g.look(func() { g.state = st }) }, g.halt, nil)
	}()
	t.Cleanup(func() {
		stop()
		<-over
		google.CloseClientConnections()
		google.Close()
		g.CloseClientConnections()
		g.Server.Close()
		googleSystem, googleWeb = was, web
	})
	return g
}

func (g *googleBox) hetu(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.URL.Path == "/desk/client/jobs":
		fmt.Fprint(w, "data: {\"type\":\"hello\",\"name\":\"Mac\"}\n\n")
		for w.(http.Flusher).Flush(); ; w.(http.Flusher).Flush() {
			select {
			case x := <-g.down:
				fmt.Fprintf(w, "data: %s\n\n", x)
			case <-r.Context().Done():
				return
			}
		}
	case r.URL.Path == "/desk/client/say":
		b, _ := io.ReadAll(r.Body)
		if len(b) > 64<<10 {
			g.t.Error("too much at once:", len(b))
		}
		var x struct{ Says []said }
		_ = json.Unmarshal(b, &x)
		gone, begun := []string{}, []string{}
		var slow time.Duration
		var busy bool
		g.look(func() {
			g.says = append(g.says, x.Says...)
			if len(x.Says) > 0 && x.Says[0].Begins {
				if len(x.Says) != 1 {
					g.t.Error("begins goes alone")
				}
				slow, busy, g.slow, g.busy = g.slow, g.busy, 0, false
				switch g.how {
				case "":
					begun = append(begun, x.Says[0].Job)
				case "gone":
					gone = append(gone, x.Says[0].Job)
				case "another":
					begun = append(begun, "another")
				}
			}
		})
		time.Sleep(slow)
		if busy {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"gone": gone, "begun": begun})
	case r.URL.Path == "/desk/client/offer":
		fmt.Fprint(w, `{"google":"agreed"}`)
	case strings.HasPrefix(r.URL.Path, "/desk/client/file/") && r.Method == http.MethodPut:
		job := strings.TrimPrefix(r.URL.Path, "/desk/client/file/")
		b, _ := io.ReadAll(r.Body)
		at, _ := strconv.Atoi(r.URL.Query().Get("at"))
		g.look(func() {
			if at != len(g.bytes[job]) || !slices.ContainsFunc(g.says, func(s said) bool { return s.Job == job && s.Status != 0 }) {
				w.WriteHeader(http.StatusConflict)
			} else {
				g.bytes[job] = append(g.bytes[job], b...)
				g.partsAt = append(g.partsAt, fmt.Sprint(at, "+", len(b)))
			}
			fmt.Fprintf(w, `{"got":%d}`, len(g.bytes[job]))
		})
	default:
		http.NotFound(w, r)
	}
}

func TestGoogleExample(t *testing.T) {
	b, err := os.ReadFile("../client/google-example.json")
	if err != nil {
		t.Fatal(err)
	}
	var x struct {
		Private, Half, Code, Computer, Job, Do, Body, Bound, Opens string
		Key                                                        lockedKey
	}
	if err := json.Unmarshal(b, &x); err != nil {
		t.Fatal(err)
	}
	d, _ := base64.RawURLEncoding.DecodeString(x.Private)
	k, err := ecdh.X25519().NewPrivateKey(d)
	if err != nil {
		t.Fatal(err)
	}
	if base64.RawURLEncoding.EncodeToString(k.PublicKey().Bytes()) != x.Half || codeOf(k.PublicKey().Bytes()) != x.Code {
		t.Error("another half or code:", codeOf(k.PublicKey().Bytes()))
	}
	q := googleAsk{Do: x.Do, Body: x.Body}
	if about := lockedAbout(x.Computer, x.Job, q); about != x.Bound {
		t.Error(about)
	}
	if key, err := x.Key.open(k, x.Bound); err != nil || key != x.Opens {
		t.Error(key, err)
	}
	// Moved to another computer, job, thing to do or body, it stays shut.
	for _, about := range []string{lockedAbout("pc-2", x.Job, q), lockedAbout(x.Computer, "f"+x.Job[1:], q), lockedAbout(x.Computer, x.Job, googleAsk{Do: "clip", Body: x.Body}),
		lockedAbout(x.Computer, x.Job, googleAsk{Do: x.Do, Body: x.Body + " "}), lockedAbout(x.Computer, x.Job, googleAsk{Do: x.Do, Body: x.Body, Model: "m"})} {
		if key, err := x.Key.open(k, about); err == nil || key != "" {
			t.Error("opened for", about)
		}
	}
	other, _ := ecdh.X25519().GenerateKey(rand.Reader)
	if _, err := x.Key.open(other, x.Bound); err == nil {
		t.Error("opened with another half")
	}
	for _, bad := range []lockedKey{{}, {Pub: x.Key.Pub, IV: x.Key.IV}, {Pub: strings.Repeat("A", 43), IV: x.Key.IV, Box: x.Key.Box}, {Pub: x.Key.Pub, IV: "AAAA", Box: x.Key.Box}} {
		if _, err := bad.open(k, x.Bound); err == nil {
			t.Error(bad)
		}
	}
}

func TestGoogleAsks(t *testing.T) {
	g := googleHere(t)
	g.web = func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(400)
		fmt.Fprint(w, `{"error":{"message":"不行 `+aKey+`"}}`)
	}
	g.ask("pic", "picture", "", "", aPic)
	if e := g.end("pic"); !e.Done || e.Error != "" {
		t.Fatal(e)
	}
	all := g.of("pic")
	if !all[0].Took || !all[1].Begins || all[2].Status != 400 || g.text("pic") != `{"error":{"message":"不行 (key)"}}` {
		t.Errorf("%+v", all)
	}
	for i, s := range all {
		if s.N != i {
			t.Error("out of order", all)
		}
	}
	// Google gets the key in its header alone, and nothing else gets it.
	if g.asked[0] != "POST generativelanguage.googleapis.com /v1beta/interactions "+aKey+" "+aPic {
		t.Error(g.asked[0])
	}
	g.web = func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, `{}`) }
	for _, x := range [][4]string{{"write", "gemini-3.8-flash", "", aWriting}, {"look", "", "v1_x-y", ""}, {"cancel", "", "v1_x-y", ""}, {"models", "", "", ""}, {"clip", "", "", aClip}} {
		g.ask("j-"+x[0], x[0], x[1], x[2], x[3])
		if e := g.end("j-" + x[0]); !e.Done {
			t.Error(x[0], e)
		}
	}
	want := []string{"POST /v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse", "GET /v1beta/interactions/v1_x-y", "POST /v1beta/interactions/v1_x-y/cancel", "GET /v1beta/models?pageSize=200", "POST /v1beta/interactions"}
	for i, w := range want {
		f := strings.Fields(g.asked[i+1])
		if f[0]+" "+f[2] != w {
			t.Error(f, w)
		}
	}
	p, _ := loadPlan()
	if p.GooglePictures != 1 || p.GoogleTexts != 1 || p.GoogleClips != 1 {
		t.Errorf("%+v", p)
	}
	wait(t, "nothing is asked, and it's agreed", func() (ok bool) { g.look(func() { ok = g.state.Google == "" && g.state.Agreed }); return })
	dir, _ := settingsDir()
	_ = filepath.WalkDir(dir, func(p string, d os.DirEntry, _ error) error {
		if !d.IsDir() {
			if b, _ := os.ReadFile(p); bytes.Contains(b, []byte(aKey)) {
				t.Error("the key is in", p)
			}
		}
		return nil
	})
}

func TestGoogleAnswers(t *testing.T) {
	g := googleHere(t)
	long := strings.Repeat("红x"+aKey, 300_000)
	g.web = func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, long) }
	g.ask("big", "picture", "", "", aPic)
	if e := g.end("big"); !e.Done || string(g.bytes["big"]) != strings.ReplaceAll(long, aKey, "(key)") || g.text("big") != "" {
		t.Error(e, len(g.bytes["big"]))
	}
	// Words that stream come as they are, with a character or the key cut in two between pieces.
	words := "data: 你好 " + aKey + " end\n"
	g.web = func(w http.ResponseWriter, r *http.Request) {
		for _, b := range []byte(words) {
			_, _ = w.Write([]byte{b})
			w.(http.Flusher).Flush()
		}
	}
	g.ask("words", "write", "gemini-3.8-flash", "", aWriting)
	if e := g.end("words"); !e.Done || g.text("words") != strings.ReplaceAll(words, aKey, "(key)") {
		t.Error(e, g.text("words"))
	}
	g.web = func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(bytes.Repeat([]byte("x"), maxFromGoogle+1))
	}
	for _, x := range [][3]string{{"much", "picture", ""}, {"many", "write", "gemini-3.8-flash"}} {
		g.ask(x[0], x[1], x[2], "", map[string]string{"picture": aPic, "write": aWriting}[x[1]])
		if e := g.end(x[0]); !strings.Contains(e.Error, "too long") || e.Offline {
			t.Error(e)
		}
	}
	g.web = func(w http.ResponseWriter, r *http.Request) { panic(http.ErrAbortHandler) }
	n := g.times()
	g.ask("broke", "picture", "", "", aPic)
	if e := g.end("broke"); e.Error == "" || e.Offline || g.times() != n+1 {
		t.Error("it may have cost something, and it's never asked twice", e, g.times()-n)
	}
	g.web = func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "https://evil.example/", 307) }
	n = g.times()
	g.ask("away", "picture", "", "", aPic)
	if e := g.end("away"); !e.Done || g.of("away")[2].Status != 307 || g.times() != n+1 {
		t.Error("it went along", e)
	}
}

func TestGoogleRefuses(t *testing.T) {
	g := googleHere(t)
	no := func(job, why string) {
		t.Helper()
		if e := g.end(job); e.Error == "" || !e.Offline || !strings.Contains(e.Error, why) || g.times() != 0 {
			t.Errorf("%s: %+v, asked %d", job, e, g.times())
		}
	}
	q := googleAsk{Do: "picture", Body: aPic}
	g.ask("a1", "picture", "", "", aPic, lockedAbout("pc-1", "another", q))
	no("a1", "form")
	g.ask("a2", "picture", "", "", aPic, lockedAbout("pc-2", "a2", q))
	no("a2", "form")
	g.ask("a3", "fetch", "", "", "")
	no("a3", "doesn’t ask")
	g.ask("a4", "write", "gemini-ultra", "", aWriting)
	no("a4", "doesn’t ask")
	for i, how := range []string{"silence", "another"} {
		g.look(func() { g.how = how })
		job := fmt.Sprint("b", i)
		g.ask(job, "picture", "", "", aPic)
		no(job, "didn’t say yes")
	}
	g.look(func() { g.how = "gone" })
	g.ask("a5", "picture", "", "", aPic)
	wait(t, "begins", func() bool { return len(g.of("a5")) == 2 })
	g.look(func() { g.how = "" })
	time.Sleep(50 * time.Millisecond)
	if p, _ := loadPlan(); g.times() != 0 || p.GooglePictures != 0 {
		t.Error("Hetu didn't want it any more")
	}
	s, _ := load()
	zero := 0
	s.Google.Pictures = &zero
	_ = save(s)
	g.ask("a6", "picture", "", "", aPic)
	no("a6", "limit of 0")
	s.Google = &Google{}
	_ = save(s)
	g.ask("a7", "picture", "", "", aPic)
	no("a7", "off")
	if len(offerOfGoogle(s)) != 0 {
		t.Error("offered while off")
	}
	// Elsewhere it's never offered, whatever the settings say.
	googleSystem = "plan9"
	if (Settings{Google: &Google{On: true}}).google() || setGoogle(s, []string{"on"}) == nil {
		t.Error("not on this system")
	}
	googleSystem = runtime.GOOS
}

func TestGoogleYesGetsOld(t *testing.T) {
	now := time.Now()
	for _, x := range []struct {
		h    itsYes
		want bool
	}{{itsYes{true, now.Add(-9 * time.Second)}, true}, {itsYes{true, now.Add(-11 * time.Second)}, false}, {itsYes{false, now}, false},
		{itsYes{true, now.Round(0).Add(-time.Hour)}, false}, {itsYes{true, now.Round(0).Add(time.Hour)}, false}} { // the clock went on while it slept, or was set back
		if x.h.fresh(now) != x.want {
			t.Error(x)
		}
	}
	g := googleHere(t)
	a := &asking{c: &client{log: t.Logf}, key: aKey, yes: itsYes{true, now.Add(-11 * time.Second)}}
	_, err := a.ask(t.Context(), "GET", googleWeb.base+"/models?pageSize=200", nil, true)
	if err == nil || g.times() != 0 || a.begun {
		t.Error("asked with an old yes")
	}
	if why, ok := a.failed(err).(Trouble); !ok || !why.Offline || !strings.Contains(why.Text, "asleep") {
		t.Error(a.failed(err))
	}
	// A server that isn't Google's gets nothing.
	_, googleWeb.roots = certFor(t, "generativelanguage.googleapis.com")
	a.yes.at = time.Now()
	if _, err = a.ask(t.Context(), "GET", googleWeb.base+"/models?pageSize=200", nil, true); err == nil || a.begun || g.times() != 0 {
		t.Error("another certificate", err)
	}
}

func TestGoogleOtherModel(t *testing.T) {
	g := googleHere(t)
	g.ask("other", "write", "gemini-3.5-flash", "", aWriting)
	if e := g.end("other"); !e.Offline || g.times() != 0 || e.Error != "That computer doesn’t ask Google for gemini-3.5-flash. Choose gemini-3.8-flash or gemini-3.1-flash-lite on the card." {
		t.Error(e, g.times())
	}
}

// The yes counts from when "begins" went out: this computer may sleep between Hetu's answer and reading it, and by then Hetu has given up.
func TestGoogleYesComesLate(t *testing.T) {
	was := freshFor
	t.Cleanup(func() { freshFor = was }) // after googleHere's own, which waits for the client to end
	freshFor = 500 * time.Millisecond
	g := googleHere(t)
	g.look(func() { g.slow = 600 * time.Millisecond })
	g.ask("late", "picture", "", "", aPic)
	if e := g.end("late"); !e.Offline || !strings.Contains(e.Error, "asleep") || g.times() != 0 {
		t.Error("asked with a yes that came late", e, g.times())
	}
	// Each try counts from its own start: a slow no at first doesn't make the next yes old.
	g.look(func() { g.slow, g.busy = 600*time.Millisecond, true })
	g.ask("again", "picture", "", "", aPic)
	if e := g.end("again"); !e.Done || g.times() != 1 {
		t.Error(e, g.times())
	}
}

func TestGoogleClips(t *testing.T) {
	g := googleHere(t)
	film := make([]byte, 9_500_000)
	_, _ = rand.Read(film)
	sum := sha256.Sum256(film)
	to, state := "https://r1.googleusercontent.com/clip", "ACTIVE"
	g.web = func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/clip":
			_, _ = w.Write(film)
		case r.URL.RawQuery == "alt=media":
			http.Redirect(w, r, to, 302)
		default:
			fmt.Fprintf(w, `{"state":%q}`, state)
		}
	}
	g.ask("f1", "file", "", "abc", "")
	if e := g.end("f1"); !e.Done || e.Size != int64(len(film)) || e.SHA != hex.EncodeToString(sum[:]) || !bytes.Equal(g.bytes["f1"], film) {
		t.Error(e, len(g.bytes["f1"]))
	}
	if len(g.partsAt) != 3 || g.of("f1")[2].Status != 200 {
		t.Error(g.partsAt)
	}
	if len(g.asked) != 3 || strings.Contains(g.asked[2], aKey) || !strings.Contains(g.asked[2], "r1.googleusercontent.com") {
		t.Error("the key went along", g.asked)
	}
	for i, bad := range []string{"https://evil.example/clip", "https://evilgoogleusercontent.com/clip", "http://r1.googleusercontent.com/clip", "https://r1.googleusercontent.com:8443/clip", "https://x@r1.googleusercontent.com/clip", "https://127.0.0.1/clip", "https://googleusercontent.com.evil.example/clip"} {
		g.look(func() { to = bad; g.asked = nil })
		job := fmt.Sprint("bad", i)
		g.ask(job, "file", "", "abc", "")
		if e := g.end(job); e.Error == "" || g.times() != 2 {
			t.Error(bad, e, g.asked)
		}
	}
	g.look(func() { state = "PROCESSING"; g.asked = nil })
	g.ask("f2", "file", "", "abc", "")
	if e := g.end("f2"); !e.Done || e.Size != 0 || g.text("f2") != `{"state":"PROCESSING"}` || g.times() != 1 {
		t.Error(e, g.text("f2"))
	}
}

func TestGoogleStopsHere(t *testing.T) {
	g := googleHere(t)
	hold := make(chan struct{})
	defer close(hold)
	g.web = func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-hold:
		case <-r.Context().Done():
		}
	}
	for _, job := range []string{"s1", "s2", "s3"} {
		g.ask(job, "picture", "", "", aPic)
	}
	wait(t, "two at once", func() bool { return g.times() == 2 })
	time.Sleep(50 * time.Millisecond)
	if g.times() != 2 {
		t.Error("more than two at once")
	}
	var now string
	g.look(func() { now = g.state.Google })
	if now != "a picture" {
		t.Error(now)
	}
	g.halt <- "google"
	wait(t, "two ended", func() bool {
		n := 0
		for _, job := range []string{"s1", "s2", "s3"} {
			if all := g.of(job); len(all) > 0 && strings.Contains(all[len(all)-1].Error, "Stopped at") && !all[len(all)-1].Offline {
				n++
			}
		}
		return n == 2
	})
}

func TestGoogleBodies(t *testing.T) {
	ask := func(do, model, body string) error {
		b, _ := json.Marshal(map[string]any{"do": do, "body": body, "key": map[string]string{"pub": "a", "iv": "b", "box": "c"}})
		if model != "" {
			b = bytes.Replace(b, []byte(`{`), []byte(`{"model":"`+model+`",`), 1)
		}
		_, _, err := googleAskOf(b)
		return err
	}
	image := `{"type":"image","mime_type":"image/jpeg","data":"/9j/"}`
	tools := strings.Replace(aWriting, `"generationConfig"`, `"tools":[{"functionDeclarations":[{"name":"n","description":"d","parameters":{"type":"OBJECT","properties":{"uri":{"type":"STRING"}}}}]}],"toolConfig":{"functionCallingConfig":{"mode":"NONE"}},"generationConfig"`, 1)
	swap := func(in, a, b string) string {
		if !strings.Contains(in, a) {
			t.Fatal("not there:", a)
		}
		return strings.Replace(in, a, b, 1)
	}
	for i, x := range [][3]string{{"picture", "", aPic}, {"clip", "", aClip}, {"write", "gemini-3.8-flash", aWriting}, {"write", "gemini-3.8-flash", tools},
		{"picture", "", swap(aPic, `"input":[`, `"input":[`+strings.Repeat(image+",", 6))},
		{"write", "gemini-3.8-flash", swap(aWriting, `{"text":"hi"}`, `{"thoughtSignature":"x","functionCall":{"name":"n","args":{"a":[1,2.5,null]}}},{"functionResponse":{"name":"n","response":{}}},{"inlineData":{"mimeType":"image/png","data":"AAAA"}}`)}} {
		if err := ask(x[0], x[1], x[2]); err != nil {
			t.Error(i, err)
		}
	}
	for i, x := range [][3]string{
		{"picture", "gemini-nano-banana-3", aPic}, {"picture", "", aClip}, {"clip", "", aPic}, {"write", "", aWriting}, {"look", "", aPic},
		{"picture", "", swap(aPic, "gemini-nano-banana-3", "gemini-ultra")},
		{"picture", "", swap(aPic, `"store":false`, `"store":true`)}, {"picture", "", swap(aPic, `"store"`, `"Store"`)},
		{"picture", "", swap(aPic, `"store":false`, `"store":false,"store":false`)}, {"picture", "", swap(aPic, `"store":false`, `"store":false,"tools":[{"type":"url_context"}]`)},
		{"picture", "", swap(aPic, `"input":[`, `"input":[{"type":"image","mime_type":"image/jpeg","uri":"https://x"},`)},
		{"picture", "", swap(aPic, `"input":[`, `"input":[`+strings.Repeat(image+",", 7))},
		{"picture", "", swap(aPic, `"input":[`, `"input":[{"type":"image","mime_type":"image/jpeg","data":"not base64!"},`)},
		{"picture", "", aPic + aPic}, {"picture", "", aPic[1:]},
		{"clip", "", swap(aClip, `"8s"`, `"99s"`)}, {"clip", "", swap(aClip, `"delivery":"uri"`, `"delivery":"gcs","gcs_uri":"gs://x"`)}, {"clip", "", swap(aClip, `"duration"`, `"webhook":"https://x","duration"`)},
		{"write", "gemini-3.8-flash", swap(aWriting, `"generationConfig"`, `"cachedContent":"x","generationConfig"`)},
		{"write", "gemini-3.8-flash", swap(aWriting, `{"text":"hi"}`, `{"fileData":{"fileUri":"https://x"}}`)},
		{"write", "gemini-3.8-flash", swap(aWriting, `"generationConfig"`, `"tools":[{"urlContext":{}}],"generationConfig"`)},
		{"write", "gemini-3.8-flash", swap(tools, `"functionDeclarations"`, `"googleSearch":{},"functionDeclarations"`)},
		{"write", "gemini-3.8-flash", swap(aWriting, `500`, `9999999`)}, {"write", "gemini-3.8-flash", swap(aWriting, `500`, `5e2`)},
	} {
		if ask(x[0], x[1], x[2]) == nil {
			t.Error("taken:", i, x)
		}
	}
	for _, bad := range []string{`{"do":"look","of":"../x"`, `{"do":"look","of":"a/b"`, `{"do":"look","of":"a?b"`, `{"do":"look","of":".."`, `{"do":"look"`, `{"do":"models","of":"x"`, `{"do":"look","of":"a","url":"https://x"`, `{"do":"look","do":"models","of":"a"`, `{"Do":"look","of":"a"`} {
		if _, _, err := googleAskOf([]byte(bad + `,"key":{"pub":"a","iv":"b","box":"c"}}`)); err == nil {
			t.Error("taken:", bad)
		}
	}
}

func TestStrictJSON(t *testing.T) {
	for _, bad := range []string{"{\"a\":\"\xff\"}", `{"a":1,"a":1}`, `{"a":1} 2`, `{"a":1`, ``, strings.Repeat("[", 100) + strings.Repeat("]", 100)} {
		if _, err := readStrict([]byte(bad)); err == nil {
			t.Error("read:", bad)
		}
	}
	in := `{"b":[1.50,-0,null,true],"a":"<红>\"\\n"}`
	v, err := readStrict([]byte(in))
	if out, e := writeStrict(v); err != nil || e != nil || string(out) != in {
		t.Error(string(out), err, e)
	}
}

func TestGoogleSwitch(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	was := googleSystem
	googleSystem = runtime.GOOS
	defer func() { googleSystem = was }()
	if setGoogle(Settings{}, []string{"on"}) == nil {
		t.Error("not paired")
	}
	do := func(args ...string) map[string]any {
		t.Helper()
		s, _ := load()
		s.Token, s.Hetu = "x", "https://h"
		if err := setGoogle(s, args); err != nil {
			t.Fatal(args, err)
		}
		s, _ = load()
		return s.googleForFront(Plan{GoogleClips: 2}).(map[string]any)
	}
	first := do("on")
	file, _ := googleKeyFile()
	if i, err := os.Stat(file); err != nil || runtime.GOOS != "windows" && i.Mode().Perm() != 0o600 {
		t.Error(i, err)
	}
	if first["on"] != true || len(first["code"].(string)) != 14 || first["clips"] != 5 || first["madeClips"] != 2 {
		t.Error(first)
	}
	if off := do("off"); off["on"] != false || off["code"] != "" {
		t.Error(off)
	}
	if again := do("on"); again["code"] != first["code"] {
		t.Error("another code")
	}
	if anew := do("new"); anew["code"] == first["code"] || anew["code"] == "" {
		t.Error("the same code")
	}
	_ = os.WriteFile(file, []byte("broken"), 0o600)
	if x := do("on"); x["code"] == "" {
		t.Error("a broken one is made anew")
	}
	if x := do("clips", "9"); x["clips"] != 9 || x["pictures"] != 100 {
		t.Error(x)
	}
	s, _ := load()
	if setGoogle(s, []string{"clips", "-1"}) == nil || setGoogle(s, []string{"maybe"}) == nil {
		t.Error("taken")
	}
	if forgetGoogle() != nil || forgetGoogle() != nil {
		t.Error("forgetting twice is fine")
	}
	if _, err := os.Stat(file); err == nil {
		t.Error("still there")
	}
}
