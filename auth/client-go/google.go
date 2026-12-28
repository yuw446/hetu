package main

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Google's AIs, asked from this computer, because Google refuses Hetu's server by where it stands. Google's key stays Hetu's: it comes along
// with each job, locked so that only this computer can open it, and only for that job. It's never written down here.
//
// Hetu can't be trusted to ask only for what a card needs. So the addresses are fixed here, the body is written anew from what this file
// knows (google-body.go), and the most in a day is held here. Nothing else on the web or at home can be reached through it.

const (
	kindGoogle = "google"

	googlePictures = 100 // a day
	googleTexts    = 300
	googleClips    = 5
	googleAtOnce   = 2

	maxFromGoogle = 8_000_000 // bytes
	maxAsText     = 40 << 10  // of an answer that comes at once: a longer one goes in parts
	maxClip       = 64 << 20
	maxQueued     = 110 * time.Second // Hetu gives up on a job after two minutes
)

// googleSystem is the one system it's offered on. A build to try it elsewhere can name another one: -ldflags "-X main.googleSystem=linux".
var googleSystem = "darwin"

// freshFor is how long Hetu's yes to "begins" counts, from when this computer asked for it. A test makes it shorter.
var freshFor = 10 * time.Second

// googleWeb is where Google is. A test changes it.
var googleWeb = struct {
	base  string
	under []string // a clip may lie at these hosts, or under them
	roots *x509.CertPool
	dial  func(ctx context.Context, network, address string) (net.Conn, error)
}{
	base:  "https://generativelanguage.googleapis.com/v1beta",
	under: []string{"googleapis.com", "googleusercontent.com"},
	dial:  (&net.Dialer{Timeout: 15 * time.Second}).DialContext,
}

// Google is what is switched on here. nil in one of the numbers is the usual one.
type Google struct {
	On       bool `json:"on"`
	Pictures *int `json:"pictures,omitempty"`
	Texts    *int `json:"texts,omitempty"`
	Clips    *int `json:"clips,omitempty"`
}

func orUsual(n *int, usual int) int {
	if n == nil {
		return usual
	}
	return *n
}

func (s Settings) google() (on bool) {
	return s.Google != nil && s.Google.On && runtime.GOOS == googleSystem
}

// ---------- the key pair ----------

func googleKeyFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "google.key"), err
}

// googlePair is this computer's half of the lock. make: write a new one if there's none.
func googlePair(make bool) (*ecdh.PrivateKey, error) {
	file, err := googleKeyFile()
	if err != nil {
		return nil, err
	}
	b, err := os.ReadFile(file)
	if err == nil {
		if b, err = base64.RawURLEncoding.DecodeString(strings.TrimSpace(string(b))); err == nil {
			return ecdh.X25519().NewPrivateKey(b)
		}
		return nil, fmt.Errorf("%s can’t be read. Switch Google off and on again, then compare the code in Hetu’s Settings.", file)
	}
	if !make || !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	k, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	if err := write(file, []byte(base64.RawURLEncoding.EncodeToString(k.Bytes())+"\n")); err != nil {
		return nil, err
	}
	if runtime.GOOS == "darwin" { // Time Machine leaves it out. Without that the key still works, and a new one is easily made
		_ = exec.Command("/usr/bin/tmutil", "addexclusion", file).Run()
	}
	return k, nil
}

func forgetGoogle() error {
	file, err := googleKeyFile()
	if err != nil {
		return err
	}
	if err := os.Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// codeOf is what a person compares, here and in Hetu's Settings: 60 bits of the public half's hash.
func codeOf(public []byte) string {
	const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	sum := sha256.Sum256(append([]byte("hetu google code v1\n"), public...))
	code := ""
	for i := range 12 {
		if i > 0 && i%4 == 0 {
			code += "-"
		}
		n := 0
		for b := i * 5; b < i*5+5; b++ {
			n = n<<1 | int(sum[b/8]>>(7-b%8)&1)
		}
		code += letters[n : n+1]
	}
	return code
}

type lockedKey struct{ Pub, IV, Box string }

// open gives Google's key, if it was locked for this very job on this computer.
func (l lockedKey) open(mine *ecdh.PrivateKey, about string) (string, error) {
	bad := Trouble{"Google’s key didn’t come in a form this computer can open. Compare the code in Hetu’s Settings again.", true}
	pub, e1 := base64.RawURLEncoding.Strict().DecodeString(l.Pub)
	iv, e2 := base64.RawURLEncoding.Strict().DecodeString(l.IV)
	box, e3 := base64.RawURLEncoding.Strict().DecodeString(l.Box)
	if e1 != nil || e2 != nil || e3 != nil || len(iv) != 12 || len(box) > 1000 {
		return "", bad
	}
	theirs, err := ecdh.X25519().NewPublicKey(pub)
	if err != nil {
		return "", bad
	}
	shared, err := mine.ECDH(theirs)
	if err != nil {
		return "", bad
	}
	secret, err := hkdf.Key(sha256.New, shared, append(bytes.Clone(pub), mine.PublicKey().Bytes()...), "hetu google key v1", 32)
	if err != nil {
		return "", bad
	}
	block, err := aes.NewCipher(secret)
	if err != nil {
		return "", bad
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", bad
	}
	key, err := gcm.Open(nil, iv, box, []byte(about))
	if err != nil || !regexp.MustCompile(`^[\x21-\x7e]{10,500}$`).Match(key) {
		return "", bad
	}
	return string(key), nil
}

// lockedAbout is what the lock is tied to.
func lockedAbout(computer, job string, q googleAsk) string {
	sum := sha256.Sum256([]byte(q.Body))
	return strings.Join([]string{"hetu google v1", computer, job, q.Do, q.Model + q.Of, hex.EncodeToString(sum[:])}, "\n")
}

// ---------- what a day may hold ----------

// countGoogle takes one from today's, before anything is sent. One that fails counts too.
func countGoogle(s Settings, do string) error {
	g := Google{}
	if s.Google != nil {
		g = *s.Google
	}
	return changePlan(func(p *Plan) error {
		used, most, what := (*int)(nil), 0, ""
		switch do {
		case "picture":
			used, most, what = &p.GooglePictures, orUsual(g.Pictures, googlePictures), "picture"
		case "write":
			used, most, what = &p.GoogleTexts, orUsual(g.Texts, googleTexts), "text"
		case "clip":
			used, most, what = &p.GoogleClips, orUsual(g.Clips, googleClips), "clip"
		default:
			return nil // these cost nothing
		}
		if *used >= most {
			return Trouble{fmt.Sprintf("Today’s limit of %d %s from Google through that computer is reached. You can change it in the Hetu client there.", most, plural(most, what)), true}
		}
		*used++
		return nil
	})
}

// ---------- a job ----------

// itsYes is Hetu's answer to "begins": it names the job when it has noted that this computer began it. Silence is a no, or two computers could
// both ask. at is when "begins" was sent, not when the answer was read. It's on both clocks: the first stops while this computer sleeps, and the second can be set.
type itsYes struct {
	yes bool
	at  time.Time
}

func (h itsYes) fresh(now time.Time) bool {
	awake, wall := now.Sub(h.at), now.Round(0).Sub(h.at.Round(0))
	return h.yes && awake <= freshFor && wall <= freshFor && wall >= -time.Second
}

// takeGoogle is take, for these. They have a line of their own, so a clip doesn't hold up the models here.
func (c *client) takeGoogle(j *job) {
	c.mu.Lock()
	if c.jobs[j.id] != nil {
		c.mu.Unlock()
		return
	}
	full := len(c.jobs) >= maxJobs
	j.ctx, j.stop = context.WithCancelCause(c.ctx)
	ctx, enough := context.WithCancelCause(j.ctx)
	c.jobs[j.id] = j
	c.mu.Unlock()
	if full {
		enough(nil)
		c.say(j, said{Error: fmt.Sprintf("This computer has %d things to do already.", maxJobs), Offline: true})
		return
	}
	c.say(j, said{Took: true})
	c.busy.Go(func() {
		defer enough(nil)
		done, err := c.doGoogle(ctx, enough, j)
		if j.ctx.Err() != nil { // stopped from Hetu, or it doesn't know the job
			return
		}
		var why Trouble
		if ctx.Err() != nil && errors.As(context.Cause(ctx), &why) {
			var was Trouble
			why.Offline = errors.As(err, &was) && was.Offline
			err = why
		}
		if err == nil {
			c.say(j, done)
			return
		}
		if !errors.As(err, &why) {
			c.log("Something went wrong with Google: %v", err)
			why = Trouble{"Something went wrong in the Hetu client.", false}
		}
		c.say(j, said{Error: why.Text, Offline: why.Offline})
	})
}

func (c *client) doGoogle(ctx context.Context, enough context.CancelCauseFunc, j *job) (said, error) {
	none := said{}
	s, err := load()
	if err != nil {
		return none, Trouble{"The Hetu client on that computer can’t read its settings.", true}
	}
	if !s.google() || j.what != kindGoogle {
		return none, Trouble{"Asking Google is off on that computer.", true}
	}
	q, body, err := googleAskOf(j.request)
	if err != nil {
		return none, err
	}
	mine, err := googlePair(false)
	if err != nil {
		return none, Trouble{"That computer has no key pair for Google. Switch Google off and on again there.", true}
	}
	key, err := q.Key.open(mine, lockedAbout(c.to.ID, j.id, q))
	if err != nil {
		return none, err
	}
	late := time.NewTimer(maxQueued)
	defer late.Stop()
	select {
	case c.google <- struct{}{}:
		defer func() { <-c.google }()
	case <-late.C:
		return none, Trouble{"That computer is busy asking Google already.", true}
	case <-ctx.Done():
		return none, Trouble{"Stopped.", true}
	}
	ctx, stop := context.WithTimeoutCause(ctx, maxTime, Trouble{"It took too long, so that computer stopped it.", false})
	defer stop()
	a := &asking{c: c, j: j, s: s, q: q, key: key}
	a.stop = enough
	c.showGoogle(a, true)
	defer c.showGoogle(a, false)

	yes := make(chan itsYes, 1)
	c.say(j, said{Begins: true, heard: yes})
	select {
	case a.yes = <-yes:
	case <-ctx.Done():
		return none, Trouble{"Stopped.", true}
	}
	if !a.yes.yes {
		return none, Trouble{"Hetu didn’t say yes to it.", true}
	}
	if s, err = load(); err != nil || !s.google() { // switched off meanwhile
		return none, Trouble{"Asking Google is off on that computer.", true}
	}
	if err := countGoogle(s, q.Do); err != nil {
		var why Trouble
		if !errors.As(err, &why) {
			c.log("%v", err)
			err = Trouble{"That computer can’t note down what it asks Google, so it didn’t ask.", true}
		}
		return none, err
	}
	if q.Do == "file" {
		return a.file(ctx)
	}
	method, path := q.address()
	answer, err := a.ask(ctx, method, googleWeb.base+path, body, true)
	if err != nil {
		return none, a.failed(err)
	}
	defer answer.Body.Close()
	if err := a.status(ctx, answer.StatusCode); err != nil {
		return none, err
	}
	if q.Do == "write" {
		return said{Done: true}, a.pass(answer.Body)
	}
	return said{Done: true}, a.whole(ctx, answer.Body)
}

// asking is one job under way.
type asking struct {
	c    *client
	j    *job
	s    Settings
	q    googleAsk
	key  string
	yes  itsYes
	stop context.CancelCauseFunc

	mu    sync.Mutex
	begun bool // a byte of a request went out, so it may cost something
}

var errLate = errors.New("the yes is too old")

// gate looks at Hetu's yes at the last moment: when the first byte of a request goes out, with the connection made.
type gate struct {
	net.Conn
	a *asking
}

func (g gate) Write(b []byte) (int, error) {
	g.a.mu.Lock()
	if !g.a.begun {
		if !g.a.yes.fresh(time.Now()) {
			g.a.mu.Unlock()
			return 0, errLate
		}
		g.a.begun = true
	}
	g.a.mu.Unlock()
	return g.Conn.Write(b)
}

// ask makes one request, on a connection of its own and with no proxy: nothing on this computer or in Hetu says where it goes.
func (a *asking) ask(ctx context.Context, method, to string, body []byte, withKey bool) (*http.Response, error) {
	at := googleWeb
	u, err := url.Parse(to)
	if err != nil || u.Scheme != "https" || u.User != nil {
		return nil, errors.New("not an address for this")
	}
	var in io.Reader
	if body != nil {
		in = bytes.NewReader(body)
	}
	r, err := http.NewRequestWithContext(ctx, method, to, in)
	if err != nil {
		return nil, err
	}
	r.GetBody = nil // never a second time by itself
	if body != nil {
		r.Header.Set("content-type", "application/json")
	}
	if withKey {
		r.Header.Set("x-goog-api-key", a.key)
	}
	web := &http.Transport{Proxy: nil, DisableKeepAlives: true, DisableCompression: true, Protocols: onlyHTTP1(), MaxResponseHeaderBytes: 1 << 20,
		DialTLSContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			raw, err := at.dial(ctx, network, address)
			if err != nil {
				return nil, err
			}
			safe := tls.Client(raw, &tls.Config{ServerName: u.Hostname(), RootCAs: at.roots, MinVersion: tls.VersionTLS12})
			ctx, stop := context.WithTimeout(ctx, 15*time.Second)
			defer stop()
			if err := safe.HandshakeContext(ctx); err != nil {
				_ = raw.Close()
				return nil, err
			}
			return gate{safe, a}, nil
		}}
	return (&http.Client{Transport: web, CheckRedirect: stayHere}).Do(r)
}

// stayHere: being sent elsewhere is an answer like any other. Only file() looks where to.
func stayHere(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

// failed is a request that got no answer, in words, and whether it was asked at all.
func (a *asking) failed(err error) error {
	a.mu.Lock()
	begun := a.begun
	a.mu.Unlock()
	var at *url.Error
	if errors.As(err, &at) { // without the address: a clip's lets whoever has it fetch the clip
		a.c.log("Google: %v", at.Err)
	}
	switch {
	case errors.Is(err, errLate):
		return Trouble{"That computer was asleep or too slow, so Google wasn’t asked.", true}
	case !begun:
		return Trouble{"That computer can’t reach Google.", true}
	}
	return Trouble{"The connection to Google broke off.", false}
}

// status tells Hetu Google's, and waits until it has it: no part may come before.
func (a *asking) status(ctx context.Context, n int) error {
	there := make(chan itsYes, 1)
	a.c.say(a.j, said{Status: n, heard: there})
	select {
	case <-there:
		return nil
	case <-ctx.Done():
		return Trouble{"Hetu couldn’t be reached with the answer.", false}
	}
}

// whole hands an answer on once it's all there, without the key if it's in it.
func (a *asking) whole(ctx context.Context, from io.Reader) error {
	b, err := io.ReadAll(io.LimitReader(from, maxFromGoogle+1))
	if err != nil {
		return a.failed(err)
	}
	if len(b) > maxFromGoogle {
		return errTooLong
	}
	b = bytes.ReplaceAll(b, []byte(a.key), []byte("(key)"))
	if len(b) <= maxAsText {
		if len(b) > 0 {
			a.words(strings.ToValidUTF8(string(b), "\ufffd"))
		}
		return nil
	}
	for at := 0; at < len(b); at += partSize {
		if err := a.put(ctx, int64(at), b[at:min(at+partSize, len(b))]); err != nil {
			return err
		}
	}
	return nil
}

func (a *asking) words(text string) {
	for r := []rune(text); len(r) > 0; r = r[min(len(r), maxPiece):] {
		a.c.say(a.j, said{Text: string(r[:min(len(r), maxPiece)])})
	}
}

var errTooLong = Trouble{"Google’s answer got too long, so that computer stopped it.", false}

// pass hands Google's answer on as it comes, without the key if it's in there.
func (a *asking) pass(from io.Reader) error {
	size, rest, b := 0, []byte(nil), make([]byte, 64<<10)
	for {
		n, err := from.Read(b)
		rest = append(rest, b[:n]...)
		over := err != nil
		if over && !errors.Is(err, io.EOF) {
			return a.failed(err)
		}
		rest = bytes.ReplaceAll(rest, []byte(a.key), []byte("(key)"))
		// What stays for the next time: a character that isn't whole, and what could be the beginning of the key.
		keep := 0
		if !over {
			keep = beginOf(rest, a.key)
			for i := 1; i <= min(utf8.UTFMax, len(rest)-keep); i++ {
				if at := len(rest) - keep - i; utf8.RuneStart(rest[at]) {
					if !utf8.FullRune(rest[at : len(rest)-keep]) {
						keep += i
					}
					break
				}
			}
		}
		text := strings.ToValidUTF8(string(rest[:len(rest)-keep]), "\ufffd")
		rest = bytes.Clone(rest[len(rest)-keep:])
		if size += len(text); size > maxFromGoogle {
			return errTooLong
		}
		a.words(text)
		if over {
			return nil
		}
	}
}

// beginOf is how many of the last bytes are the beginning of the key.
func beginOf(b []byte, key string) int {
	for n := min(len(b), len(key)-1); n > 0; n-- {
		if string(b[len(b)-n:]) == key[:n] {
			return n
		}
	}
	return 0
}

// file fetches a clip that is ready, and passes it to Hetu in parts.
func (a *asking) file(ctx context.Context) (said, error) {
	none := said{}
	at := googleWeb.base + "/files/" + a.q.Of
	answer, err := a.ask(ctx, http.MethodGet, at, nil, true)
	if err != nil {
		return none, a.failed(err)
	}
	b, err := io.ReadAll(io.LimitReader(answer.Body, 1<<20))
	_ = answer.Body.Close()
	if err != nil {
		return none, a.failed(err)
	}
	var is struct{ State string }
	if answer.StatusCode != http.StatusOK || json.Unmarshal(b, &is) != nil || is.State != "ACTIVE" {
		if err := a.status(ctx, answer.StatusCode); err != nil {
			return none, err
		}
		return said{Done: true}, a.whole(ctx, bytes.NewReader(b))
	}
	to, withKey := at+":download?alt=media", true
	for hops := 0; ; hops++ {
		if answer, err = a.ask(ctx, http.MethodGet, to, nil, withKey); err != nil {
			return none, a.failed(err)
		}
		if answer.StatusCode < 300 || answer.StatusCode > 399 {
			break
		}
		_ = answer.Body.Close()
		// Google may send it on to where the file is. There it goes without the key, and only to Google.
		if to = clipAt(to, answer.Header.Get("location")); to == "" || hops >= 3 {
			return none, Trouble{"Google sent that computer to an address that isn’t Google’s, so it didn’t go there.", false}
		}
		withKey = false
	}
	defer answer.Body.Close()
	if answer.StatusCode != http.StatusOK {
		if err := a.status(ctx, answer.StatusCode); err != nil {
			return none, err
		}
		return said{Done: true}, a.whole(ctx, io.LimitReader(answer.Body, 1<<20))
	}
	if err := a.status(ctx, http.StatusOK); err != nil {
		return none, err
	}
	sum, size, part := sha256.New(), int64(0), make([]byte, partSize)
	for {
		n, err := io.ReadFull(answer.Body, part)
		if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
			return none, a.failed(err)
		}
		if n > 0 {
			if size+int64(n) > maxClip {
				return none, Trouble{fmt.Sprintf("The clip is over %d MB.", maxClip>>20), false}
			}
			_, _ = sum.Write(part[:n])
			if err := a.put(ctx, size, part[:n]); err != nil {
				return none, err
			}
			size += int64(n)
		}
		if err != nil {
			break
		}
	}
	if answer.ContentLength >= 0 && size != answer.ContentLength || size == 0 {
		return none, Trouble{"The clip didn’t arrive whole.", false}
	}
	return said{Done: true, Size: size, SHA: hex.EncodeToString(sum.Sum(nil))}, nil
}

// clipAt is where Google sent it on to, if that is Google's.
func clipAt(from, to string) string {
	base, err := url.Parse(from)
	if err != nil {
		return ""
	}
	u, err := base.Parse(to)
	if err != nil || to == "" || u.Scheme != "https" || u.User != nil || u.Port() != "" && u.Port() != "443" && u.Host != base.Host {
		return ""
	}
	for _, name := range googleWeb.under {
		if h := strings.ToLower(u.Hostname()); h == name || strings.HasSuffix(h, "."+name) {
			return u.String()
		}
	}
	return ""
}

// put hands Hetu one part. The same part again changes nothing there, so a lost answer is no trouble.
func (a *asking) put(ctx context.Context, at int64, part []byte) error {
	lost := Trouble{"Hetu couldn’t be reached with the answer.", false}
	for tries := 0; ; tries++ {
		status, got := a.putOnce(ctx, at, part)
		switch {
		case (status == http.StatusOK || status == http.StatusConflict) && got == at+int64(len(part)):
			return nil
		case status == http.StatusUnauthorized:
			a.c.end(errRemoved)
			return lost
		case status == http.StatusOK || status >= 400 && status < 500 && status != http.StatusTooManyRequests && status != http.StatusConflict:
			return Trouble{"Hetu didn’t take the answer.", false}
		case tries >= 5:
			return lost
		}
		select {
		case <-time.After(min(time.Second<<tries, 10*time.Second)):
		case <-ctx.Done():
			return lost
		}
	}
}

func (a *asking) putOnce(ctx context.Context, at int64, part []byte) (status int, got int64) {
	ctx, stop := context.WithTimeout(ctx, 3*time.Minute)
	defer stop()
	r, err := http.NewRequestWithContext(ctx, http.MethodPut, a.c.to.Hetu+"/desk/client/file/"+a.j.id+"?at="+strconv.FormatInt(at, 10), bytes.NewReader(part))
	if err != nil {
		return 0, 0
	}
	r.Header.Set("content-type", "application/octet-stream")
	r.Header.Set("authorization", "Bearer "+a.c.to.Token)
	answer, err := hetuWeb.Do(r)
	if err != nil {
		return 0, 0
	}
	defer answer.Body.Close()
	var is struct{ Got int64 }
	_ = json.NewDecoder(io.LimitReader(answer.Body, 1<<16)).Decode(&is)
	return answer.StatusCode, is.Got
}

// ---------- for whoever sits here ----------

var googleWords = map[string]string{"write": "a text", "picture": "a picture", "clip": "a clip", "look": "how far a clip is", "cancel": "to stop a clip", "file": "for a clip", "models": "for its models"}

func (c *client) showGoogle(a *asking, on bool) {
	c.mu.Lock()
	if on {
		c.askings = append(c.askings, a)
	} else {
		for i, x := range c.askings {
			if x == a {
				c.askings = append(c.askings[:i:i], c.askings[i+1:]...)
				break
			}
		}
	}
	words := ""
	for _, x := range c.askings { // the last one that costs something
		if x.q.Do == "write" || x.q.Do == "picture" || x.q.Do == "clip" || words == "" {
			words = googleWords[x.q.Do]
		}
	}
	c.mu.Unlock()
	c.change(func(s *State) { s.Google = words })
}

// haltGoogle stops what is being asked, because someone at this computer said so.
func (c *client) haltGoogle() {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, a := range c.askings {
		a.stop(Trouble{"Stopped at that computer.", false})
	}
}

func offerOfGoogle(s Settings) []Offer {
	if !s.google() {
		return nil
	}
	k, err := googlePair(false)
	if err != nil {
		return nil
	}
	return []Offer{{Engine: kindGoogle, ID: kindGoogle, Name: "Google", On: true, Key: base64.RawURLEncoding.EncodeToString(k.PublicKey().Bytes())}}
}

// setGoogle: google on|off, google pictures|texts|clips <number>, or google alone, which says how it is.
func setGoogle(s Settings, args []string) error {
	if runtime.GOOS != googleSystem {
		return errors.New("Only the Mac app asks Google for your Hetu, for now.")
	}
	if s.Token == "" {
		return errors.New("Pair this computer first.")
	}
	g := Google{}
	if s.Google != nil {
		g = *s.Google
	}
	what := strings.Join(args[:min(1, len(args))], "")
	switch what {
	case "":
		if !g.On {
			show("Asking Google from here is off. To switch it on:\n  %s google on", me())
			return nil
		}
	case "on", "off":
		if len(args) != 1 {
			return errors.New("Say google on, or google off.")
		}
		if g.On = what == "on"; g.On {
			if _, err := googlePair(true); err != nil { // one that can't be read is made anew: Hetu then asks for another yes
				if err := forgetGoogle(); err != nil {
					return err
				}
				if _, err := googlePair(true); err != nil {
					return err
				}
			}
		}
	case "new": // another pair, when the old one may be known to someone
		if err := forgetGoogle(); err != nil {
			return err
		}
		if _, err := googlePair(g.On); g.On && err != nil {
			return err
		}
	case "pictures", "texts", "clips":
		n, err := aDay(args[1:], what)
		if err != nil {
			return err
		}
		*map[string]**int{"pictures": &g.Pictures, "texts": &g.Texts, "clips": &g.Clips}[what] = &n
	default:
		return errors.New("Say google on, google off, or google pictures, texts or clips with a number.")
	}
	s.Google = &g
	if err := save(s); err != nil {
		return err
	}
	if !g.On {
		show("This computer doesn’t ask Google for your Hetu.")
		return nil
	}
	k, err := googlePair(true)
	if err != nil {
		return err
	}
	show("Your Hetu may ask Google from this computer: %d pictures, %d texts and %d clips a day at most, paid with the key saved in Hetu.\nHetu’s Settings has to show this code: %s",
		orUsual(g.Pictures, googlePictures), orUsual(g.Texts, googleTexts), orUsual(g.Clips, googleClips), codeOf(k.PublicKey().Bytes()))
	return nil
}

// googleForFront is what a front shows of it, or nil where it can't be switched on.
func (s Settings) googleForFront(p Plan) any {
	if runtime.GOOS != googleSystem {
		return nil
	}
	g := Google{}
	if s.Google != nil {
		g = *s.Google
	}
	code := ""
	if g.On {
		if k, err := googlePair(false); err == nil {
			code = codeOf(k.PublicKey().Bytes())
		}
	}
	return map[string]any{"on": g.On, "code": code, "pictures": orUsual(g.Pictures, googlePictures), "texts": orUsual(g.Texts, googleTexts), "clips": orUsual(g.Clips, googleClips),
		"madePictures": p.GooglePictures, "madeTexts": p.GoogleTexts, "madeClips": p.GoogleClips}
}
