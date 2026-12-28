package main

import "testing"

func TestTheAskersCard(t *testing.T) {
	for _, x := range []struct{ card, hetu, want string }{
		{"c-1a2b", "https://hetu.example", "https://hetu.example/?card=c-1a2b"},
		{"c-1a2b", "https://hetu.example/", "https://hetu.example/?card=c-1a2b"},
		{"", "https://hetu.example", ""},
		{"../../x", "https://hetu.example", ""},
		{"a&go=https://b.example", "https://hetu.example", ""},
		{"https://b.example", "https://hetu.example", ""},
		{"c-1", "file:///C:/", ""},
	} {
		if got := (askedBy{Card: x.card}).link(x.hetu); got != x.want {
			t.Errorf("%q at %q: %q", x.card, x.hetu, got)
		}
	}
}
