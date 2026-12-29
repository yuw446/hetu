//go:build unix

package main

import (
	"slices"
	"strings"
	"testing"
)

// Hetu asks for a summary only where a conversation goes on, and hears when one begins and ends, with its numbers and none of its words.
func TestAgentSumsUp(t *testing.T) {
	a := tryAgent(t, "summed")
	text, end := a.ended(a.job(1, map[string]any{"sum": true}))
	if text != "It is blue." || end.Held != 10003 {
		t.Fatalf("%q %+v", text, end)
	}
	if strings.Contains(a.read("args1"), "--autocompact") {
		t.Error("a new conversation has nothing to sum up")
	}
	var sums []said
	a.look(func() {
		for _, s := range a.says {
			if s.Sums != "" {
				sums = append(sums, said{Sums: s.Sums, From: s.From, To: s.To})
			}
		}
	})
	if !slices.Equal(sums, []said{{Sums: "begins"}, {Sums: "done", From: 150000, To: 9000}}) {
		t.Errorf("%+v", sums)
	}
	a.ended(a.job(2, map[string]any{"fresh": false, "sum": true}))
	if !strings.Contains(a.read("args2"), "--autocompact\n100k\n") {
		t.Error(a.read("args2"))
	}
	a.ended(a.job(3, map[string]any{"fresh": false}))
	if strings.Contains(a.read("args3"), "--autocompact") {
		t.Error("nobody asked for it")
	}
}

func TestAgentCantSumUp(t *testing.T) {
	a := tryAgent(t, "unsummed")
	text, end := a.ended(a.job(1, nil))
	if text != "It is blue." || !end.Done {
		t.Fatalf("%q %+v", text, end)
	}
	a.look(func() {
		if !slices.ContainsFunc(a.says, func(s said) bool { return s.Sums == "failed" }) {
			t.Errorf("%+v", a.says)
		}
	})
}
