package main

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

const (
	travelHetu = "https://hetu.example"
	travelHere = "pc-0a1b2c3d"
)

// A pretend passkey, and a pretend browser with a key of its own.
type pretendKey struct {
	id, public string
	sign       crypto.Signer
}

func b64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func publicOf(t *testing.T, k crypto.Signer) string {
	t.Helper()
	der, err := x509.MarshalPKIXPublicKey(k.Public())
	if err != nil {
		t.Fatal(err)
	}
	return b64(der)
}

func newKey(t *testing.T, id string) pretendKey {
	t.Helper()
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	return pretendKey{id + strings.Repeat("x", 20), publicOf(t, k), k}
}

// answered is what a browser gives back. how changes something about it, for the false ones.
type how struct {
	kind, origin, rp string
	flags            byte
	more             string // in the client's JSON
}

func (k pretendKey) proof(t *testing.T, text string, h how) passkeyProof {
	t.Helper()
	if h.kind == "" {
		h.kind = "webauthn.get"
	}
	if h.origin == "" {
		h.origin = travelHetu
	}
	if h.rp == "" {
		h.rp = "hetu.example"
	}
	if h.flags == 0 {
		h.flags = 1 | 4
	}
	sum, rp := sha256.Sum256([]byte(text)), sha256.Sum256([]byte(h.rp))
	client := []byte(fmt.Sprintf(`{"type":%q,"challenge":%q,"origin":%q,"crossOrigin":false%s}`, h.kind, b64(sum[:]), h.origin, h.more))
	data := append(append(rp[:], h.flags), 0, 0, 0, 9)
	hash := sha256.Sum256(client)
	signed := append(append([]byte{}, data...), hash[:]...)
	var sig []byte
	var err error
	if _, ed := k.sign.(ed25519.PrivateKey); ed {
		sig, err = k.sign.Sign(rand.Reader, signed, crypto.Hash(0))
	} else {
		s := sha256.Sum256(signed)
		sig, err = k.sign.Sign(rand.Reader, s[:], crypto.SHA256)
	}
	if err != nil {
		t.Fatal(err)
	}
	return passkeyProof{k.id, b64(client), b64(data), b64(sig)}
}

func (k pretendKey) device(t *testing.T, text string) string {
	t.Helper()
	s := sha256.Sum256([]byte(text))
	r, v, err := ecdsa.Sign(rand.Reader, k.sign.(*ecdsa.PrivateKey), s[:])
	if err != nil {
		t.Fatal(err)
	}
	return b64(append(r.FillBytes(make([]byte, 32)), v.FillBytes(make([]byte, 32))...))
}

type travelBox struct {
	*testing.T
	c *client
	s Settings
}

func traveling(t *testing.T) travelBox {
	t.Helper()
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	liveEngines["browser"] = &pretendBrowser{}
	clock := time.Date(2026, 12, 28, 10, 0, 0, 0, time.Local)
	travelNow = func() time.Time { return clock }
	t.Cleanup(func() { travelNow = time.Now; delete(liveEngines, "browser") })
	s := Settings{Hetu: travelHetu, ID: travelHere, Name: "Mac", Token: "hetu_pc_x", Browser: true}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	c := &client{to: s, log: t.Logf, jobs: map[string]*job{}, allowed: map[string]time.Time{}}
	c.main = c
	return travelBox{t, c, s}
}

func clockAt(day int, hour int) func() time.Time {
	return func() time.Time { return time.Date(2026, 12, day, hour, 0, 0, 0, time.Local) }
}

func (b travelBox) must(err error) {
	b.Helper()
	if err != nil {
		b.Fatal(err)
	}
}

func (b travelBox) refused(what string, err error) {
	b.Helper()
	if err == nil {
		b.Errorf("%s was taken", what)
	}
}

func (b travelBox) number() string {
	b.Helper()
	var says TravelSays
	b.must(b.c.doTravel(b.s, travelAsk{Do: "number"}, &says))
	return says.Numbers[0]
}

func (b travelBox) ask(do, text string, p passkeyProof, key string) error {
	return b.c.doTravel(b.s, travelAsk{Do: do, Said: text, Proof: p, Key: key}, &TravelSays{})
}

func (b travelBox) ready(k pretendKey) {
	b.Helper()
	b.must(setTravel(b.s, []string{"on"}))
	text := b.keyText()
	b.must(b.ask("key", text, k.proof(b.T, text, how{}), k.public))
}

func (b travelBox) keyText() string {
	return forKey + "\norigin " + travelHetu + "\ncomputer " + travelHere + " " + b.number()
}
func (b travelBox) onText(until string, d pretendKey) string {
	return forOn + "\norigin " + travelHetu + "\nuntil " + until + "\ndevice " + d.public + "\nname iPad\ncomputer " + travelHere + " " + b.number()
}
func (b travelBox) dayText(d pretendKey) string {
	return forDay + "\norigin " + travelHetu + "\ndevice " + d.public + "\nname iPhone\ncomputer " + travelHere + " " + b.number()
}
func (b travelBox) openText(d pretendKey) string {
	return forOpen + "\norigin " + travelHetu + "\ndevice " + d.public + "\ncomputer " + travelHere + " " + b.number()
}
func (b travelBox) on(until string, k, d pretendKey) error {
	text := b.onText(until, d)
	return b.ask("on", text, k.proof(b.T, text, how{}), "")
}
func (b travelBox) opens(text, sig string) error {
	request, _ := json.Marshal(map[string]any{"travel": map[string]string{"said": text, "sig": sig}})
	asked, err := b.c.travels(&job{engine: "browser", request: request, live: &live{}})
	if !asked {
		b.Error("someone at the computer would be asked")
	}
	return err
}
func (b travelBox) open(d pretendKey) error {
	text := b.openText(d)
	return b.opens(text, d.device(b.T, text))
}

func TestTravel(t *testing.T) {
	b := traveling(t)
	face, ipad, phone := newKey(t, "face"), newKey(t, "ipad"), newKey(t, "phone")
	b.refused("an opening before it's on", b.open(ipad))
	b.refused("a passkey nobody here asked for", func() error { x := b.keyText(); return b.ask("key", x, face.proof(t, x, how{}), face.public) }())
	b.ready(face)
	b.refused("a second passkey for one press", func() error {
		x, k := b.keyText(), newKey(t, "more")
		return b.ask("key", x, k.proof(t, x, how{}), k.public)
	}())
	b.must(b.on("2027-01-04", face, ipad))
	b.must(b.open(ipad))
	b.refused("a device that never had a passkey", b.open(phone))
	day := b.dayText(phone)
	b.must(b.ask("day", day, face.proof(t, day, how{}), ""))
	b.must(b.open(phone))
	if s, _ := load(); loadTravel(s).until() != "2027-01-04" || len(loadTravel(s).Opened) != 2 || loadTravel(s).Opened[1].Device != "iPhone" {
		t.Errorf("%+v", loadTravel(s))
	}

	travelNow = clockAt(29, 11) // a day later each needs its passkey again
	b.refused("yesterday's passkey", b.open(ipad))
	day = b.dayText(ipad)
	b.must(b.ask("day", day, face.proof(t, day, how{}), ""))
	b.must(b.open(ipad))

	b.must(b.ask("off", "", passkeyProof{}, ""))
	b.refused("an opening once it's off", b.open(ipad))
	day = b.dayText(ipad)
	b.refused("a day of travel mode that is off", b.ask("day", day, face.proof(t, day, how{}), ""))
	b.must(b.on("2026-12-30", face, ipad)) // and on again from afar
	b.must(setTravel(b.s, []string{"off"}))
	b.refused("turning it on once it was taken back here", b.on("2026-12-30", face, ipad))
}

// Without a signature the question at the computer stays as it was.
func TestTravelAsksOthers(t *testing.T) {
	b := traveling(t)
	for _, request := range []string{`{}`, ``, `{"travel":null}`} {
		if asked, err := b.c.travels(&job{engine: "browser", request: json.RawMessage(request), live: &live{}}); asked || err != nil {
			t.Error(request, asked, err)
		}
	}
	if asked, _ := b.c.travels(&job{engine: "light", request: json.RawMessage(`{"travel":{"said":"x"}}`), live: &live{}}); asked {
		t.Error("only a browser opens this way")
	}
}

func TestTravelFalseSignatures(t *testing.T) {
	b := traveling(t)
	face, ipad, thief := newKey(t, "face"), newKey(t, "ipad"), newKey(t, "thief")
	b.ready(face)
	for what, h := range map[string]how{
		"another address":           {origin: "https://todo.example"},
		"its address without TLS":   {origin: "http://hetu.example"},
		"another site's passkey":    {rp: "example"},
		"nobody there":              {flags: 4},
		"no face or finger":         {flags: 1},
		"a new passkey's answer":    {kind: "webauthn.create"},
		"more than was asked for":   {flags: 1 | 4 | 128},
		"a page inside another one": {more: `,"topOrigin":"https://evil.example"`},
		"across addresses":          {more: `,"crossOrigin":true`},
	} {
		text := b.onText("2027-01-04", ipad)
		b.refused(what, b.ask("on", text, face.proof(t, text, h), ""))
	}
	text := b.onText("2027-01-04", ipad)
	stolen := thief.proof(t, text, how{})
	stolen.ID = face.id
	b.refused("another key under this one's name", b.ask("on", text, stolen, ""))
	text = b.onText("2027-01-04", ipad)
	b.refused("a passkey it doesn't know", b.ask("on", text, thief.proof(t, text, how{}), ""))
	text = b.onText("2027-01-04", ipad)
	p := face.proof(t, text, how{})
	b.refused("a later day than was signed", b.ask("on", strings.Replace(text, "2027-01-04", "2027-01-05", 1), p, ""))
	b.refused("a number that was used up", b.ask("on", text, p, ""))
	text = strings.Replace(b.onText("2027-01-04", ipad), travelHere, "pc-ffffffff", 1)
	b.refused("another computer's", b.ask("on", text, face.proof(t, text, how{}), ""))
	text = strings.Replace(b.onText("2027-01-04", ipad), travelHetu, "https://other.example", 1)
	b.refused("another Hetu's text", b.ask("on", text, face.proof(t, text, how{}), ""))
	for _, day := range []string{"2027-01-28", "2026-12-27", "2027-02-30"} { // the 27th is the 30th day
		b.refused(day, b.on(day, face, ipad))
	}

	if s, _ := load(); loadTravel(s).On != nil {
		t.Fatal("one of them turned it on")
	}
	b.must(b.on("2027-01-27", face, ipad))
	day := b.dayText(thief)
	b.refused("a daily text to turn it on", b.ask("on", day, face.proof(t, day, how{}), ""))
	text = b.onText("2027-01-04", ipad)
	b.refused("a text for turning it on, as the daily one", b.ask("day", text, face.proof(t, text, how{}), ""))

	// A copied sign-in sees all that Hetu sees, but has no key of the device.
	text = b.openText(ipad)
	b.refused("the thief's own signature", b.opens(text, thief.device(t, text)))
	text = b.openText(ipad)
	sig := ipad.device(t, text)
	b.must(b.opens(text, sig))
	b.refused("the same opening twice", b.opens(text, sig))
	b.refused("no signature", b.opens(b.openText(ipad), ""))
	old := b.openText(ipad)
	b.c.numbers.mu.Lock()
	for i := range b.c.numbers.made {
		b.c.numbers.made[i].until = time.Now().Add(-time.Second)
	}
	b.c.numbers.mu.Unlock()
	b.refused("an old number", b.opens(old, ipad.device(t, old)))
}

func TestTravelTextIsStrict(t *testing.T) {
	number := strings.Repeat("A", 43)
	key := newKey(t, "k").public
	good := []string{forOn, "origin https://a.b", "until 2027-01-04", "device " + key, "name iPad", "computer pc-00000000 " + number, "computer pc-00000001 " + number}
	if x, err := readSigned(strings.Join(good, "\n"), forOn); err != nil || len(x.Computers) != 2 {
		t.Fatal(err)
	}
	for i := range good {
		less := append(append([]string{}, good[:i]...), good[i+1:]...)
		if i < 5 {
			if _, err := readSigned(strings.Join(less, "\n"), forOn); err == nil {
				t.Errorf("without %q", good[i])
			}
		}
		twice := append(append([]string{}, good[:i+1]...), good[i:]...)
		if _, err := readSigned(strings.Join(twice, "\n"), forOn); err == nil {
			t.Errorf("twice %q", good[i])
		}
	}
	for _, more := range []string{"\n", "\nnote hello", " ", "\r"} {
		if _, err := readSigned(strings.Join(good, "\n")+more, forOn); err == nil {
			t.Errorf("with %q", more)
		}
	}
	for _, text := range []string{"", "\n", forOn, forOn + "\n"} {
		if _, err := readSigned(text, forOn); err == nil {
			t.Errorf("%q", text)
		}
	}
}

func TestTravelKindsOfKeys(t *testing.T) {
	_, ed, _ := ed25519.GenerateKey(rand.Reader)
	good, _ := rsa.GenerateKey(rand.Reader, 2048)
	for _, k := range []crypto.Signer{ed, good} {
		b := traveling(t)
		face := pretendKey{strings.Repeat("e", 20), publicOf(t, k), k}
		b.ready(face)
		b.must(b.on("2026-12-28", face, newKey(t, "ipad")))
	}
	other, _ := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	if _, err := passkeyKey(publicOf(t, other)); err == nil {
		t.Error("a kind that isn't on the list")
	}
}

func TestTravelEnds(t *testing.T) {
	b := traveling(t)
	face, ipad := newKey(t, "face"), newKey(t, "ipad")
	is := func() bool { return loadTravel(b.s).On != nil }
	b.ready(face)
	b.must(b.on("2026-12-30", face, ipad))
	travelNow = clockAt(30, 23)
	b.c.lookTravel(b.s) // which it does every other second
	if !is() {
		t.Error("the last day counts whole")
	}
	travelNow = clockAt(31, 0)
	b.c.lookTravel(b.s)
	if is() {
		t.Error("it's over at midnight")
	}
	b.must(b.on("2027-01-02", face, ipad))
	travelNow = clockAt(20, 0)
	day := loadTravel(b.s).now().Day()
	if day != 31 || !is() {
		t.Error("a clock that was set back gives no more days", day)
	}
	travelNow = clockAt(31, 1)

	b.c.keepTravel(b.s, nil)
	if !is() {
		t.Error("an older Hetu says nothing of passkeys")
	}
	b.c.keepTravel(b.s, []string{"another"})
	if is() || len(loadTravel(b.s).Keys) != 0 {
		t.Error("its passkey was removed in Hetu")
	}

	b.ready(face)
	travelNow = func() time.Time { return clockAt(31, 1)().Add(travelUnused + time.Hour) }
	b.refused("one that wasn't used for 90 days", b.on(travelNow().Format(time.DateOnly), face, ipad))

	b.ready(face)
	b.must(b.on(travelNow().Format(time.DateOnly), face, ipad))
	other := b.s
	other.ID = "pc-ffffffff"
	if loadTravel(other).On != nil {
		t.Error("it's for one pairing")
	}
	file, _ := travelFile()
	_ = os.WriteFile(file, []byte("{"), 0o600)
	if is() {
		t.Error("a file that can't be read is a no")
	}
}

// The press here is good for ten minutes.
func TestTravelWaits(t *testing.T) {
	b := traveling(t)
	b.must(setTravel(b.s, []string{"on"}))
	travelNow = func() time.Time { return time.Date(2026, 12, 28, 10, 10, 0, 0, time.Local) }
	x, k := b.keyText(), newKey(t, "late")
	b.refused("a passkey ten minutes later", b.ask("key", x, k.proof(t, x, how{}), k.public))
	off := b.s
	off.Browser = false
	if setTravel(off, []string{"on"}) == nil {
		t.Error("there's nothing it would open")
	}
}
