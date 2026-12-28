package main

import (
	"bytes"
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// What a passkey or a browser signed for travel mode (travel.go), checked here and nowhere else. Hetu only passes it on, so nothing it says
// about it counts.

// Each kind of text begins with a purpose of its own, so that what was signed for one is worth nothing for another.
const (
	forKey  = "hetu travel key v1"  // this passkey may turn travel mode on at that computer
	forOn   = "hetu travel on v1"   // it's on until a day, for this device
	forDay  = "hetu travel day v1"  // it's still that person at this device
	forOpen = "hetu travel open v1" // this device opens a browser
)

const maxTravels = 20 // computers in one text

// isTravelKey: a public key or a passkey's name, as it's written. A name is at most 1,023 bytes.
func isTravelKey(is string) bool {
	return len(is) >= 16 && len(is) <= 1364 && travelWord.MatchString(is)
}

// travelText is what one says. Each field stands in a line of its own, in one order, and nothing else is in it.
type travelText struct {
	Origin    string
	Until     string // forOn alone: the last day
	Device    string // the public half of a key that never leaves one browser
	Name      string // what kind of device that is
	Computers map[string]string
}

var (
	travelDay    = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	travelNumber = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
	travelWord   = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
	travelPC     = regexp.MustCompile(`^pc-[a-f0-9]{8}$`)
	travelKinds  = []string{"Mac", "iPad", "iPhone", "Android", "Windows", "Linux"}

	errTravelText = Trouble{"That computer couldn’t read it. Load Hetu again.", true}
)

// readSigned reads one strictly: a field that is missing, twice, new or out of order is a no.
func readSigned(text, purpose string) (s travelText, err error) {
	if len(text) > 8<<10 {
		return s, errTravelText
	}
	lines := strings.Split(text, "\n")
	next := func(name string, fits func(string) bool) string {
		if err != nil || len(lines) == 0 {
			err = errTravelText
			return ""
		}
		is, ok := strings.CutPrefix(lines[0], name+" ")
		if !ok || !fits(is) {
			err = errTravelText
			return ""
		}
		lines = lines[1:]
		return is
	}
	if lines[0] != purpose {
		return s, errTravelText
	}
	lines = lines[1:]
	s.Origin = next("origin", func(is string) bool { return is != "" })
	if purpose == forOn {
		s.Until = next("until", travelDay.MatchString)
	}
	if purpose != forKey {
		s.Device = next("device", isTravelKey)
	}
	if purpose == forOn || purpose == forDay {
		s.Name = next("name", func(is string) bool { return slices.Contains(travelKinds, is) })
	}
	if err != nil || len(lines) == 0 || len(lines) > maxTravels || (purpose == forKey || purpose == forOpen) && len(lines) != 1 {
		return s, errTravelText
	}
	s.Computers = map[string]string{}
	for len(lines) > 0 {
		next("computer", func(is string) bool {
			pc, number, _ := strings.Cut(is, " ")
			if !travelPC.MatchString(pc) || !travelNumber.MatchString(number) || s.Computers[pc] != "" {
				return false
			}
			s.Computers[pc] = number
			return true
		})
		if err != nil {
			return s, err
		}
	}
	return s, nil
}

// passkeyProof is what a browser gives back when a passkey was used.
type passkeyProof struct{ ID, Client, Data, Sig string }

var errProof = Trouble{"That passkey’s answer doesn’t count here.", true}

// passkeySigned: whether this key signed this text, at this Hetu, with whoever holds it there and known to it by a face, a finger or a code.
func passkeySigned(p passkeyProof, key crypto.PublicKey, origin, text string) error {
	client, err1 := unpad(p.Client)
	data, err2 := unpad(p.Data)
	sig, err3 := unpad(p.Sig)
	at, err4 := url.Parse(origin)
	if errors.Join(err1, err2, err3, err4) != nil || len(client) > 4<<10 {
		return errProof
	}
	var c struct {
		Type, Challenge, Origin string
		CrossOrigin             bool
		TopOrigin               *string
	}
	want := sha256.Sum256([]byte(text))
	if json.Unmarshal(client, &c) != nil || c.Type != "webauthn.get" || c.Challenge != base64.RawURLEncoding.EncodeToString(want[:]) ||
		c.Origin != origin || c.CrossOrigin || c.TopOrigin != nil {
		return errProof
	}
	const present, verified, more = 1, 4, 64 | 128
	rp := sha256.Sum256([]byte(at.Hostname()))
	if len(data) != 37 || !bytes.Equal(data[:32], rp[:]) || data[32]&present == 0 || data[32]&verified == 0 || data[32]&more != 0 {
		return errProof
	}
	hash := sha256.Sum256(client)
	signed := slices.Concat(data, hash[:])
	sum := sha256.Sum256(signed)
	ok := false
	switch k := key.(type) {
	case *ecdsa.PublicKey:
		ok = ecdsa.VerifyASN1(k, sum[:], sig)
	case ed25519.PublicKey:
		ok = ed25519.Verify(k, signed, sig)
	case *rsa.PublicKey:
		ok = rsa.VerifyPKCS1v15(k, crypto.SHA256, sum[:], sig) == nil
	}
	if !ok {
		return errProof
	}
	return nil
}

// passkeyKey reads a passkey's public key, if it's one of the three kinds Hetu takes, and strong enough.
func passkeyKey(text string) (crypto.PublicKey, error) {
	der, err := unpad(text)
	if err != nil {
		return nil, errProof
	}
	key, err := x509.ParsePKIXPublicKey(der)
	if err != nil {
		return nil, errProof
	}
	switch k := key.(type) {
	case *ecdsa.PublicKey:
		if k.Curve == elliptic.P256() {
			return k, nil
		}
	case ed25519.PublicKey:
		return k, nil
	case *rsa.PublicKey:
		if n := k.N.BitLen(); n >= 2048 && n <= 8192 {
			return k, nil
		}
	}
	return nil, errProof
}

// deviceSigned: whether the key that lives in one browser signed this text. A browser writes such a signature as two numbers of 32 bytes.
func deviceSigned(device, text, signature string) bool {
	key, err := passkeyKey(device)
	k, ok := key.(*ecdsa.PublicKey)
	sig, err2 := unpad(signature)
	if err != nil || !ok || err2 != nil || len(sig) != 64 {
		return false
	}
	sum := sha256.Sum256([]byte(text))
	return ecdsa.Verify(k, sum[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:]))
}

func unpad(text string) ([]byte, error) { return base64.RawURLEncoding.Strict().DecodeString(text) }

func isEC(key crypto.PublicKey) bool { _, ok := key.(*ecdsa.PublicKey); return ok }
