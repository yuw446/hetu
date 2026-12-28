package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/sha256"
	"crypto/x509"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"
)

// A newer app for the Mac or Windows, for a front that someone pressed Update in. Hetu's server hands it over but isn't trusted with it: whoever broke into
// the server could otherwise run anything here. So only a file signed by a key in update-keys.txt counts, and everything said about it comes
// from the signed text: version, day, size and hash. The front puts it in place
// (../client-mac/update.go, ../client-front/win/update.go).

//go:embed update-keys.txt
var updateKeys string

const (
	maxUpdate  = 200 << 20
	updateTime = 30 * time.Minute
)

// appSystem is thisSystem for the app on Windows. The program for a terminal there has no updates, and it's built for the same system.
const appSystem = "windows-x64"

// thisSystem names what an update has to be for. Empty: there are none for this system.
var thisSystem = map[string]string{"darwin/arm64": "mac-arm64"}[runtime.GOOS+"/"+runtime.GOARCH]

// Update is what a signed text says.
type Update struct {
	Version string `json:"version"`
	Day     string `json:"day"` // when it was signed
	Size    int64  `json:"size"`
	hash    string
}

var errNotOurs = errors.New("This update isn’t signed by Hetu’s makers, so it wasn’t used. Tell whoever runs this Hetu.")

type updateKey struct {
	id  string // the start of its hash, for the settings
	key *ecdsa.PublicKey
}

// signers are the keys in the list. One that can't be read counts as none.
func signers(list string) (keys []updateKey) {
	for l := range strings.Lines(list) {
		l = strings.TrimSpace(l)
		if l == "" || strings.HasPrefix(l, "#") {
			continue
		}
		der, err := base64.StdEncoding.DecodeString(l)
		if err != nil {
			return nil
		}
		k, err := x509.ParsePKIXPublicKey(der)
		p, ok := k.(*ecdsa.PublicKey)
		if err != nil || !ok || p.Curve.Params().BitSize != 256 {
			return nil
		}
		sum := sha256.Sum256(der)
		keys = append(keys, updateKey{hex.EncodeToString(sum[:8]), p})
	}
	return keys
}

// takesUpdates: whether this client can check one at all.
func takesUpdates() bool { return thisSystem != "" && len(signers(updateKeys)) > 0 }

const number = `(?:0|[1-9][0-9]{0,3})`

var signedText = regexp.MustCompile(`\Ahetu-client-update 1\n([a-z0-9-]{1,20})\n(` + number + `\.` + number + `\.` + number + `)\n([0-9]{4}-[0-9]{2}-[0-9]{2})\n([1-9][0-9]{0,9})\n([0-9a-f]{64})\n\z`)

// check gives what a signed text says, if a key that still counts signed it, it's for this system, and it's later than what runs here.
// retires: keys that stop counting once this update runs, because one after them signed it.
func check(text string, sig []byte, keys []updateKey, retired []string, system, running string) (u Update, retires []string, err error) {
	sum := sha256.Sum256([]byte(text))
	by := slices.IndexFunc(keys, func(k updateKey) bool {
		return !slices.Contains(retired, k.id) && ecdsa.VerifyASN1(k.key, sum[:], sig)
	})
	m := signedText.FindStringSubmatch(text)
	if by < 0 || m == nil || m[1] != system || system == "" {
		return u, nil, errNotOurs
	}
	size, err := strconv.ParseInt(m[4], 10, 64)
	if err != nil || size > maxUpdate {
		return u, nil, errNotOurs
	}
	u = Update{Version: m[2], Day: m[3], Size: size, hash: m[5]}
	if !later(u.Version, running) {
		return u, nil, errors.New("Hetu has no newer version than this one.")
	}
	for _, k := range keys[:by] {
		retires = append(retires, k.id)
	}
	return u, retires, nil
}

func fromHetu(ctx context.Context, s Settings, path string) (*http.Response, error) {
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, s.Hetu+path, nil)
	if err != nil {
		return nil, err
	}
	if s.Token != "" {
		r.Header.Set("authorization", "Bearer "+s.Token)
	}
	a, err := hetuWeb.Do(r) // it follows no redirect
	if err != nil {
		return nil, errNoAnswer
	}
	if a.StatusCode == http.StatusOK {
		return a, nil
	}
	a.Body.Close()
	if a.StatusCode == http.StatusUnauthorized && s.Token == "" { // a Hetu that doesn't yet tell apps that aren't paired
		a.StatusCode = http.StatusNotFound
	}
	switch a.StatusCode {
	case http.StatusTooManyRequests:
		return nil, errors.New("This computer has fetched updates too often today. Try again tomorrow.")
	case http.StatusNotFound:
		return nil, errors.New("Hetu has no signed update just now. You can get the new version in Hetu’s Settings.")
	}
	return nil, fmt.Errorf("Hetu didn’t give the update (error %d).", a.StatusCode)
}

func findUpdate(ctx context.Context, s Settings) (Update, []string, error) {
	ctx, stop := context.WithTimeout(ctx, 20*time.Second)
	defer stop()
	a, err := fromHetu(ctx, s, "/desk/client/update")
	if err != nil {
		return Update{}, nil, err
	}
	defer a.Body.Close()
	var got struct {
		Text string
		Sig  []byte
	}
	if json.NewDecoder(io.LimitReader(a.Body, 4096)).Decode(&got) != nil {
		return Update{}, nil, errNotOurs
	}
	return check(got.Text, got.Sig, signers(updateKeys), s.retired(), thisSystem, version)
}

// download writes the file into the folder and gives where it is. One that isn't the signed one is deleted.
func download(ctx context.Context, s Settings, u Update, folder string) (at string, err error) {
	ctx, stop := context.WithTimeout(ctx, updateTime)
	defer stop()
	silent := time.AfterFunc(quiet, stop)
	defer silent.Stop()
	a, err := fromHetu(ctx, s, "/desk/client/update/file")
	if err != nil {
		return "", err
	}
	defer a.Body.Close()
	at = filepath.Join(folder, "Hetu-Client"+map[bool]string{true: ".exe", false: ".dmg"}[thisSystem == appSystem])
	f, err := os.OpenFile(at, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return "", err
	}
	defer func() {
		if e := f.Close(); err == nil {
			err = e
		}
		if err != nil {
			_ = os.Remove(at)
			at = ""
		}
	}()
	sum := sha256.New()
	// One byte more than was signed is enough to know that it's another file.
	n, err := io.Copy(io.MultiWriter(f, sum), &slowly{io.LimitReader(a.Body, u.Size+1), silent})
	if ctx.Err() != nil {
		return at, errors.New("The download stopped partway. Try again.")
	}
	if err != nil {
		return at, fmt.Errorf("The download didn’t finish: %w", err)
	}
	if n < u.Size {
		return at, errors.New("The download stopped partway. Try again.")
	}
	if n != u.Size || hex.EncodeToString(sum.Sum(nil)) != u.hash {
		return at, errNotOurs
	}
	return at, f.Sync()
}

// slowly puts off giving up for as long as something comes.
type slowly struct {
	from   io.Reader
	silent *time.Timer
}

func (h *slowly) Read(p []byte) (int, error) {
	n, err := h.from.Read(p)
	if n > 0 {
		h.silent.Reset(quiet)
	}
	return n, err
}

// update is for a front. "update" says which version there is. "update <version> <folder>" fetches that one into the folder, and no other: it's the
// one that the person was shown.
func update(ctx context.Context, s Settings, args []string) error {
	if i := slices.Index(args, "--alone"); i >= 0 || s.Token == "" {
		own, err := loadOwn()
		if err != nil {
			return err
		}
		if !own.On {
			return errors.New("This computer isn’t paired with Hetu.")
		}
		if s = unpaired(s); i >= 0 {
			args = slices.Delete(slices.Clone(args), i, i+1)
		}
	}
	if !takesUpdates() {
		return errors.New("This client can’t check updates. Get the new version in Hetu’s Settings.")
	}
	if len(args) != 0 && len(args) != 2 {
		return errors.New("Say update, or update <version> <folder>.")
	}
	u, retires, err := findUpdate(ctx, s)
	if err != nil {
		return err
	}
	if len(args) == 0 {
		return json.NewEncoder(os.Stdout).Encode(u)
	}
	if u.Version != args[0] {
		return errors.New("Another version came out just now. Try again.")
	}
	at, err := download(ctx, s, u, args[1])
	if err != nil {
		return err
	}
	if len(retires) > 0 { // the first key was lost or stolen, or this wouldn't be signed by the next one
		if err := alter(func(now *Settings) error {
			now.Retired, now.Retiring = now.retired(), &Retiring{Version: u.Version, Keys: retires}
			return nil
		}); err != nil {
			return err
		}
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]string{"file": at, "sha256": u.hash})
}

// Retiring are keys that stop counting once that version runs here. If it doesn't start, the one before goes on as it was.
type Retiring struct {
	Version string   `json:"version"`
	Keys    []string `json:"keys"`
}

// retired are the keys that don't count for the version that runs.
func (s Settings) retired() []string {
	all := slices.Clone(s.Retired)
	if s.Retiring != nil && !later(s.Retiring.Version, version) {
		for _, id := range s.Retiring.Keys {
			if !slices.Contains(all, id) {
				all = append(all, id)
			}
		}
	}
	return all
}
