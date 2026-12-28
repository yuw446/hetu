package main

import "strings"

// askedBy is what a job is for, so that whoever is asked here can look at it first. It's what Hetu says, and nothing here goes by it.
type askedBy struct{ Card, Name string }

// link is the card's address, on the Hetu this computer is paired with and nowhere else.
func (a askedBy) link(hetu string) string {
	if !cardID.MatchString(a.Card) || !strings.HasPrefix(hetu, "https://") && !strings.HasPrefix(hetu, "http://") {
		return ""
	}
	return strings.TrimSuffix(hetu, "/") + "/?card=" + a.Card
}
