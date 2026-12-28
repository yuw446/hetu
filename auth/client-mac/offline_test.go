package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// A stand-in for the offline program: it answers each "open", and ends when its input closes.
const fakeHome = `#!/bin/sh
echo start >> "$2/log"
echo "$3" >> "$2/args"
while read x; do case "$x" in *file*) cat "$2/took"; continue;; esac; [ "$x" = open ] && echo "{\"open\":\"$(cat "$2/at")\"}"; done
echo over >> "$2/log"
`

func TestOffline(t *testing.T) {
	dir := t.TempDir()
	node, at := filepath.Join(dir, "node"), "http://127.0.0.1:4000/?k=1"
	put := func(name, text string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	log := func() string { b, _ := os.ReadFile(filepath.Join(dir, "log")); return string(b) }
	put("node", fakeHome)
	put("at", at)
	o := &Offline{node: node, program: node}
	for range 2 {
		if got, err := o.Open(dir); got != at || err != nil {
			t.Fatalf("got %q, %v", got, err)
		}
	}
	if log() != "start\n" {
		t.Errorf("it runs once, for as many windows as you like: %q", log())
	}
	for _, bad := range []string{"https://example.com/", "http://127.0.0.1@example.com:80/", "file:///etc/passwd", "http://127.0.0.1:80.example.com/"} {
		put("at", bad)
		if got, err := o.Open(dir); err == nil {
			t.Errorf("%s isn’t on this computer", got)
		}
	}
	put("at", at)
	if _, err := o.Open(dir); err != nil {
		t.Error("it starts again", err)
	}
	line := filepath.Join(dir, "line.json")
	put("line.json", "{}")
	_ = o.cmd.Process.Kill()
	for range o.out {
	}
	if _, err := os.Stat(line); !os.IsNotExist(err) {
		t.Error("a crash leaves its line behind")
	}
	put("log", "") // the one that crashed never said it was over
	if _, err := o.Open(dir); err != nil {
		t.Error("it starts again after a crash", err)
	}
	put("line.json", "{}")
	o.Stop()
	if _, err := os.Stat(line); !os.IsNotExist(err) {
		t.Error("once it's over, so is its line")
	}
	for end := time.Now().Add(5 * time.Second); strings.Count(log(), "start") != strings.Count(log(), "over"); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("it ends when its input closes: %q", log())
		}
	}
}

func TestABoardFile(t *testing.T) {
	dir := t.TempDir()
	node, at := filepath.Join(dir, "node"), "http://127.0.0.1:4000/open/1"
	put := func(name, text string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	put("node", fakeHome)
	put("at", at)
	o := &Offline{node: node, program: node, args: []string{"--mine"}}
	defer o.Stop()
	for i, x := range []struct{ says, at, err string }{
		{`{"n":1,"open":"` + at + `","more":2}`, at, ""},
		{`{"open":"http://127.0.0.1:1/"}` + "\n" + `{"n":2,"error":"It holds no board."}`, "", "It holds no board."}, // one for a window nobody waits for
		{`{"n":3,"open":"https://example.com/"}`, "", "look for it"},
		{`{"n":4,"open":"` + at + `"}`, at, ""},
	} {
		put("took", x.says+"\n")
		got, err := o.Take(dir, "/a \"b\"\n.json")
		if got != x.at || (err == nil) != (x.err == "") || err != nil && !strings.Contains(err.Error(), x.err) {
			t.Errorf("%d: got %q, %v", i, got, err)
		}
	}
	if got, err := o.Open(dir); got != at || err != nil {
		t.Errorf("opening goes on: %q, %v", got, err)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "args")); !strings.HasPrefix(string(b), "--mine\n") {
		t.Errorf("it’s told which boards: %q", b)
	}
}
