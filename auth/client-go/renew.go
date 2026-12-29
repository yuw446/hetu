package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
)

// Letting a computer that's paired already do what this client has learned since. It stays the same computer to Hetu, and everything that was
// chosen here stays. It takes a code that Hetu made for this very computer, typed here, so neither Hetu alone nor someone with a copy of
// this computer's token can do it.

// lacks is what this client could do and wasn't paired for.
func (s Settings) lacks() (all []string) {
	for _, a := range abilities {
		if s.Work && a != kindAgent {
			continue
		}
		if s.Token != "" && !slices.Contains(s.May, a) {
			all = append(all, a)
		}
	}
	return all
}

// renewed puts the new token in the place of the old one.
func (s Settings) renewed() Settings {
	s.Token, s.May, s.Next = s.Next, slices.Clone(abilities), ""
	return s
}

func renew(ctx context.Context, s Settings, args []string) error {
	if s.Token == "" {
		return errors.New("Pair this computer first.")
	}
	if len(args) != 1 {
		return errors.New("Give the code too. In Hetu’s Settings, press Let it… beside this computer.")
	}
	// The new token is written down before Hetu hears of it. If the answer gets lost, this computer still has the one that counts.
	if s.Next == "" {
		b := make([]byte, 32)
		_, _ = rand.Read(b)
		s.Next = "hetu_pc_" + base64.RawURLEncoding.EncodeToString(b)
		if err := save(s); err != nil {
			return err
		}
		var err error
		if s, err = load(); err != nil {
			return err
		}
	}
	body, err := json.Marshal(map[string]any{"contract": 1, "code": args[0], "version": version, "abilities": abilities, "token": s.Next})
	if err != nil {
		return err
	}
	var r struct{ Error string }
	status, err := post(ctx, s.Hetu+"/desk/client/renew", s.Token, body, &r)
	switch {
	case err != nil:
		return fmt.Errorf("Hetu can’t be reached at %s. Try again with the same code: %w", host(s.Hetu), err)
	case status == http.StatusUnauthorized: // the old token is over: Hetu heard this the last time, or it removed this computer
		if !takes(ctx, s.Hetu, s.Next) {
			return errors.New("This computer was removed in Hetu’s Settings. To use it again: forget, then pair.")
		}
	case status == http.StatusNotFound:
		return errors.New("This Hetu is older than this client. Try again after its next update.")
	case status != http.StatusOK:
		if r.Error == "" {
			r.Error = fmt.Sprintf("Hetu didn’t take it (error %d).", status)
		}
		return errors.New(oneLine(r.Error, 200)) // one line, so a server’s words can’t look like a line this client asks to type
	}
	now, err := load() // the service may have put it in place already
	if err != nil {
		return err
	}
	if now.Next == s.Next {
		if err := save(now.renewed()); err != nil {
			return err
		}
	}
	show("Hetu lets this computer do more now. What you had chosen here is as it was, and what’s new is off until you switch it on.")
	return nil
}

// takes: whether Hetu knows a token.
func takes(ctx context.Context, hetu, token string) bool {
	status, err := post(ctx, hetu+"/desk/client/say", token, []byte(`{"says":[]}`), &struct{}{})
	return err == nil && status == http.StatusOK
}

// again is what to go on with after Hetu refused a token: the settings with a newer one, if there is one.
func again(was Settings) (Settings, bool) {
	now, err := load()
	if err != nil || now.ID != was.ID || !sameHetu(now.Hetu, was.Hetu) {
		return was, false
	}
	if now.Token != was.Token {
		return now, now.Token != ""
	}
	if now.Next == "" {
		return was, false
	}
	if err := save(now.renewed()); err != nil {
		return was, false
	}
	now, err = load()
	return now, err == nil
}
