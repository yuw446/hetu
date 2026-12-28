package main

import (
	"errors"
	"slices"
	"strings"
	"time"
	"unicode"
)

// News is what Hetu says to whoever isn't looking at it: that something waits for a yes, that a long run is over, or that a message got its answer
// (../client/CONTRACT.md, "News"). Only the kinds switched on here are asked for, and any other that comes is dropped. Hetu says which kind and which
// card. The words are the front's own, the link is made here, and a press on one opens that card: nothing is ever answered with it.
type News struct {
	N     int    `json:"n"`
	Kind  string `json:"kind"`            // yes, done, failed, answer, or over: nothing waits for a yes any more
	Name  string `json:"name,omitempty"`  // of the card
	Shut  bool   `json:"shut,omitempty"`  // it's a private card, so there's no name
	Other bool   `json:"other,omitempty"` // nor for one that came from someone else
	Count int    `json:"count,omitempty"`
	Link  string `json:"link"`
}

// newsKinds are the ones to switch on. "failed" belongs to done.
var newsKinds = []string{"yes", "done", "answer"}

const (
	newsApart  = 2 * time.Second
	newsAnHour = 30 // of each kind, so that many of one can't crowd out another
	newsKept   = 8  // a front that is slow to look still sees each
	newsName   = 60 // characters
)

// setNews switches one kind on or off.
func setNews(s Settings, args []string) error {
	if len(args) != 2 || !slices.Contains(newsKinds, args[0]) || args[1] != "on" && args[1] != "off" {
		return errors.New("Say news yes on, news done on or news answer on, or off in place of on.")
	}
	s.News = slices.DeleteFunc(slices.Clone(s.News), func(kind string) bool { return kind == args[0] })
	if args[1] == "on" {
		s.News = append(s.News, args[0])
	}
	if err := save(s); err != nil {
		return err
	}
	if args[1] == "on" {
		show("Hetu Client shows a notification for that now, while it runs. A program in a terminal shows none.")
	} else {
		show("No more notifications for that.")
	}
	return nil
}

// newsFor is the kinds to ask Hetu for: none without a front to show them, and none from another Hetu.
func (c *client) newsFor(s Settings) []string {
	kinds := []string{}
	for _, kind := range newsKinds {
		if c == c.main && c.tell != nil && slices.Contains(s.News, kind) {
			kinds = append(kinds, kind)
		}
	}
	return kinds
}

// takeNews hands one on to the front, if it's of a kind that is on here now. Too many are dropped.
func (c *client) takeNews(kind string, by askedBy, shut, other bool, count int) {
	under := kind
	switch kind {
	case "failed":
		under = "done"
	case "over":
		under = "yes"
	}
	s, err := load()
	if err != nil || s.Token != c.to.Token || !slices.Contains(c.newsFor(s), under) {
		return
	}
	if now := time.Now(); kind != "over" { // that one shows nothing
		at := slices.DeleteFunc(c.newsAt[under], func(t time.Time) bool { return now.Sub(t) >= time.Hour })
		if n := len(at); n >= newsAnHour || n > 0 && now.Sub(at[n-1]) < newsApart {
			return
		}
		if c.newsAt == nil {
			c.newsAt = map[string][]time.Time{}
		}
		c.newsAt[under] = append(at, now)
	}
	is := News{Kind: kind, Shut: shut, Other: other && !shut, Count: min(max(count, 0), 99), Link: by.link(c.to.Hetu)}
	if !shut && !other {
		is.Name = shortName(by.Name)
	}
	if is.Link == "" {
		is.Link = c.to.Hetu
	}
	c.change(func(s *State) {
		c.newsN++
		is.N = c.newsN
		s.News = append(slices.Clone(s.News[max(0, len(s.News)-newsKept+1):]), is)
	})
}

// shortName is a card's name on one line, without characters that turn or hide the words around them. It's shown in quotation marks, so it has none
// itself: what comes after one would read like Hetu's own words.
func shortName(name string) string {
	name = strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if strings.ContainsRune("\"“”„‟«»〝〞＂", r) {
			return -1
		}
		if unicode.Is(unicode.C, r) || unicode.In(r, unicode.Zl, unicode.Zp) {
			return ' '
		}
		return r
	}, name)), " ")
	if r := []rune(name); len(r) > newsName {
		return strings.TrimSpace(string(r[:newsName-1])) + "…"
	}
	return name
}
