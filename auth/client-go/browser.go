package main

import (
	"context"
	"encoding/json"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// Web pages on a board that refuse to be shown in a frame: they open in the browser that is installed on this computer, out of sight, and the
// card shows pictures of them. live.go asks here first, keeps the time and lets one be open at a time.

type browserEngine struct{}

func init() { liveEngines["browser"] = browserEngine{} }

func (browserEngine) Offers(_ context.Context, s Settings) []Offer {
	if !s.Browser {
		return nil
	}
	_, name := findChrome()
	if name == "" {
		return nil
	}
	return []Offer{{ID: "browser", Name: name, On: true, Reads: s.reads()}}
}

func (browserEngine) Live(ctx context.Context, s Settings, _ string, l Live) error {
	program, _ := findChrome()
	if program == "" {
		return Trouble{"There’s no browser on that computer that Hetu can use. Chrome is one.", true}
	}
	dir, err := browserDir()
	if err != nil {
		return err
	}
	if err := os.RemoveAll(dir); err != nil { // one that a crash left behind
		return err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	defer removeSoon(dir)
	if err := os.MkdirAll(filepath.Join(dir, "Default"), 0o700); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "Default", "Preferences"), handlers(), 0o600); err != nil {
		return err
	}
	ctx, end := context.WithCancel(ctx)
	defer end()
	pass := &proxy{closed: closedHosts(s.Hetu), onRefuse: func(host, why string) { l.Tell(Event{Kind: "blocked", Host: host, Why: why}) }}
	if browserTest != nil {
		browserTest(pass)
	}
	if err := openProxy(ctx, pass); err != nil {
		return err
	}
	c, err := openChrome(ctx, program, dir, pass, l)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return Trouble{"The browser didn’t start on that computer.", true}
	}
	defer c.close()
	l.Ready()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-c.gone:
			return Trouble{"The browser closed. Open the page again.", false}
		case why := <-c.ends:
			return why
		case d := <-l.Do:
			if err := c.do(d); err != nil {
				return Trouble{"The browser stopped answering. Open the page again.", false}
			}
		}
	}
}

// nowhere is where links to other programs go instead: chrome.go stops every request to it, and the page stays.
const nowhere = "nowhere.invalid"

// handlers is what the profile starts with. Chrome opens this computer's mail program for a mailto link without asking, unless a web page
// takes those links. For other programs it asks in a window, and here nobody can say yes to that.
func handlers() []byte {
	var all []obj
	for _, scheme := range []string{"mailto", "news", "nntp", "tel", "sms", "smsto", "webcal", "irc", "ircs", "xmpp", "sip", "sips", "ssh", "sftp", "magnet"} {
		all = append(all, obj{"protocol": scheme, "url": "https://" + nowhere + "/?%s", "title": "nothing", "default": true, "last_modified": "13300000000000000"})
	}
	b, _ := json.Marshal(obj{"custom_handlers": obj{"enabled": true, "registered_protocol_handlers": all, "ignored_protocol_handlers": []obj{}}})
	return b
}

// browserTest lets a test change where the proxy goes.
var browserTest func(*proxy)

// removeSoon tries for a while: what the browser started may still be writing for a moment.
func removeSoon(dir string) {
	for range 20 {
		if os.RemoveAll(dir) == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func browserDir() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "browser"), err
}

// closedHosts is Hetu's own address and what is beside it: the apps it signs its owner in to are there. Of hetu.example.org that is all
// of example.org; of hetu.co.uk or example.org only that name and what is under it.
func closedHosts(hetu string) []string {
	u, err := url.Parse(hetu)
	if err != nil {
		return nil
	}
	host := strings.TrimRight(strings.ToLower(u.Hostname()), ".")
	if _, err := netip.ParseAddr(host); err == nil {
		return []string{host}
	}
	parts := strings.Split(host, ".")
	if len(parts) > 3 || len(parts) == 3 && !slices.Contains([]string{"co", "com", "org", "net", "ac", "gov", "edu", "or", "ne", "go", "gob"}, parts[1]) {
		return []string{strings.Join(parts[1:], ".")}
	}
	return []string{host}
}
