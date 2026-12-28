package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func newSigner(t *testing.T) (*ecdsa.PrivateKey, string) {
	t.Helper()
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalPKIXPublicKey(&k.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	return k, base64.StdEncoding.EncodeToString(der) + "\n"
}

func signWith(t *testing.T, k *ecdsa.PrivateKey, text string) []byte {
	t.Helper()
	sum := sha256.Sum256([]byte(text))
	sig, err := ecdsa.SignASN1(rand.Reader, k, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	return sig
}

func words(version string, file []byte) string {
	return fmt.Sprintf("hetu-client-update 1\nmac-arm64\n%s\n2026-12-23\n%d\n%x\n", version, len(file), sha256.Sum256(file))
}

func TestOnlySignedUpdates(t *testing.T) {
	first, a := newSigner(t)
	second, b := newSigner(t)
	other, _ := newSigner(t)
	keys := signers("# a word\n" + a + b)
	if len(keys) != 2 {
		t.Fatal("two keys were given")
	}
	if signers(a+"rubbish\n") != nil {
		t.Error("a list with something else in it counts as none")
	}
	good := words("0.5.10", []byte("app"))
	try := func(text string, by *ecdsa.PrivateKey, retired ...string) (Update, []string, error) {
		return check(text, signWith(t, by, text), keys, retired, "mac-arm64", "0.5.9")
	}
	if u, retires, err := try(good, first); err != nil || u.Version != "0.5.10" || u.Day != "2026-12-23" || u.Size != 3 || len(retires) != 0 {
		t.Errorf("a good one: %+v %v %v", u, retires, err)
	}
	_, retires, err := try(good, second)
	if err != nil || !slices.Equal(retires, []string{keys[0].id}) {
		t.Errorf("one by the second key retires the first: %v %v", retires, err)
	}
	if _, _, err := try(good, first, retires...); err == nil {
		t.Error("a retired key doesn't count")
	}
	if _, _, err := try(good, second, retires...); err != nil {
		t.Error("the second still does:", err)
	}
	if _, _, err := try(good, other); err == nil {
		t.Error("another key doesn't count")
	}
	if _, _, err := check(strings.Replace(good, "0.5.10", "0.5.11", 1), signWith(t, first, good), keys, nil, "mac-arm64", "0.5.9"); err == nil {
		t.Error("a changed text doesn't count")
	}
	for why, text := range map[string]string{
		"the same version":     words("0.5.9", nil) + "",
		"an older one":         words("0.5.8", []byte("app")),
		"older, by its number": words("0.4.99", []byte("app")),
		"another system":       strings.Replace(good, "mac-arm64", "windows-x64", 1),
		"a line more":          good + "more\n",
		"a line before":        "\n" + good,
		"a space":              strings.Replace(good, "0.5.10", "0.5.10 ", 1),
		"no last line end":     strings.TrimSuffix(good, "\n"),
		"Windows line ends":    strings.ReplaceAll(good, "\n", "\r\n"),
		"a zero in front":      strings.Replace(good, "0.5.10", "0.05.10", 1),
		"four numbers":         strings.Replace(good, "0.5.10", "0.5.10.1", 1),
		"too big":              strings.Replace(good, "\n3\n", "\n999999999\n", 1),
		"another kind of text": strings.Replace(good, "update 1", "update 2", 1),
	} {
		if _, _, err := try(text, first); err == nil {
			t.Error("was taken:", why)
		}
	}
	if _, _, err := check(good, signWith(t, first, good), keys, nil, "", "0.5.9"); err == nil {
		t.Error("a system with no updates takes none")
	}
}

func TestUpdateFromHetu(t *testing.T) {
	first, a := newSigner(t)
	second, b := newSigner(t)
	oldKeys, oldSystem, oldVersion := updateKeys, thisSystem, version
	updateKeys, thisSystem, version = a+b, "mac-arm64", "0.5.9"
	defer func() { updateKeys, thisSystem, version = oldKeys, oldSystem, oldVersion }()
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())

	app := []byte(strings.Repeat("an app ", 9999))
	by, text, body, status, asked := first, words("0.5.10", app), app, 200, []string{}
	hetu := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.Path+" "+r.Header.Get("authorization"))
		if r.URL.Path == "/desk/client/update" {
			_ = json.NewEncoder(w).Encode(map[string]any{"text": text, "sig": signWith(t, by, text), "version": "9.9.9"})
			return
		}
		if status == 302 {
			http.Redirect(w, r, "/elsewhere", status)
			return
		}
		w.WriteHeader(status)
		_, _ = w.Write(body)
	}))
	defer hetu.Close()
	s := Settings{Hetu: hetu.URL, Name: "Mac", Token: "t", Places: []string{}, Shared: []Shared{}}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	fetch := func(version string) (string, error) {
		into := t.TempDir()
		err := update(t.Context(), s, []string{version, into})
		left, _ := os.ReadDir(into)
		if err != nil && len(left) > 0 {
			t.Error("what isn't ours stays on the disk:", left)
		}
		return filepath.Join(into, "Hetu-Client.dmg"), err
	}
	at, err := fetch("0.5.10")
	if err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(at); string(got) != string(app) {
		t.Error("not the file that was sent")
	}
	if _, err := fetch("0.5.11"); err == nil {
		t.Error("only the version that the person was shown")
	}
	changed := slices.Clone(app)
	changed[7]++
	for why, b := range map[string][]byte{"a changed byte": changed, "one byte more": append(slices.Clone(app), 'x'), "half of it": app[:100], "nothing": {}} {
		if body = b; true {
			if _, err := fetch("0.5.10"); err == nil {
				t.Error("was taken:", why)
			}
		}
	}
	body = app
	for _, status = range []int{302, 404, 429, 500} {
		if _, err := fetch("0.5.10"); err == nil {
			t.Error("was taken with a", status)
		}
	}
	for _, x := range asked {
		if strings.HasPrefix(x, "/elsewhere") || !strings.HasSuffix(x, " Bearer t") {
			t.Error("asked", x)
		}
	}

	// The first key is stolen: the second signs, and the first is out for good, also after forgetting this Hetu.
	status, by = 200, second
	if _, err := fetch("0.5.10"); err != nil {
		t.Fatal(err)
	}
	if s, err = load(); err != nil || len(s.retired()) != 0 || s.Retiring == nil {
		t.Fatal("the first key counts until the new version runs", err)
	}
	version, text = "0.5.10", words("0.5.11", app)
	if _, err := fetch("0.5.11"); err != nil {
		t.Fatal(err)
	}
	if s, err = load(); err != nil || len(s.retired()) != 1 || len(s.Retired) != 1 {
		t.Fatal("the first key wasn't retired", err)
	}
	by = first
	if _, err := fetch("0.5.11"); err == nil {
		t.Error("the stolen key still counts")
	}
	if err := forget(s, false); err != nil {
		t.Fatal(err)
	}
	if s, _ = load(); len(s.Retired) != 1 || s.Token != "" {
		t.Error("after forgetting:", s)
	}
}

// The app on Windows has a name of its own in the signed text, and gets a program it can put in its place.
func TestUpdateForWindows(t *testing.T) {
	key, list := newSigner(t)
	oldKeys, oldSystem, oldVersion := updateKeys, thisSystem, version
	updateKeys, thisSystem, version = list, appSystem, "0.5.9"
	defer func() { updateKeys, thisSystem, version = oldKeys, oldSystem, oldVersion }()
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	app, system := []byte("a program"), "windows-x64"
	hetu := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/desk/client/update" {
			_, _ = w.Write(app)
			return
		}
		text := strings.Replace(words("0.5.10", app), "mac-arm64", system, 1)
		_ = json.NewEncoder(w).Encode(map[string]any{"text": text, "sig": signWith(t, key, text)})
	}))
	defer hetu.Close()
	s, into := Settings{Hetu: hetu.URL, Name: "PC", Token: "t"}, t.TempDir()
	if err := update(t.Context(), s, []string{"0.5.10", into}); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(filepath.Join(into, "Hetu-Client.exe")); string(got) != string(app) {
		t.Error("not the program that was sent")
	}
	if system = "mac-arm64"; update(t.Context(), s, []string{"0.5.10", t.TempDir()}) == nil {
		t.Error("took the Mac's")
	}
}

func TestNoKeysNoUpdates(t *testing.T) {
	old := thisSystem
	defer func() { thisSystem = old }()
	thisSystem = "mac-arm64"
	if keys := signers(updateKeys); takesUpdates() != (len(keys) > 0) {
		t.Error("without a key, no update is offered")
	}
	for l := range strings.Lines(updateKeys) { // a line that can't be read would switch all updates off without a word
		if l = strings.TrimSpace(l); l != "" && !strings.HasPrefix(l, "#") && len(signers(l)) != 1 {
			t.Error("not a key:", l)
		}
	}
}
