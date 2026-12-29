package front

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// A stand-in for the service: it says it's connected, answers until told to stop, and ends when its input closes.
const fake = `#!/bin/sh
case "$1" in
start) echo '{"state":"connected","name":"Mac","model":"a"}'
  while read x; do echo '{"state":"connected","name":"Mac","model":""}'; done; echo over >> "$0.log";;
models) echo '{"paired":true,"name":"Mac","models":[{"place":"Ollama","model":"a","shared":true}]}';;
*) echo "No such model." >&2; exit 1;;
esac
`

func TestService(t *testing.T) {
	path := filepath.Join(t.TempDir(), "service")
	if err := os.WriteFile(path, []byte(fake), 0o700); err != nil {
		t.Fatal(err)
	}
	s := &Service{Path: path, Changed: func() {}}
	until := func(what string, f func() bool) {
		t.Helper()
		for end := time.Now().Add(5 * time.Second); !f(); time.Sleep(5 * time.Millisecond) {
			if time.Now().After(end) {
				t.Fatalf("it never happened: %s", what)
			}
		}
	}
	if !s.Refresh().Models[0].Shared {
		t.Error("the list says what is shared")
	}
	s.Start()
	until("it answers", func() bool { now, _, _ := s.Look(); return now.Model == "a" })
	s.Press("stop")
	until("the answer stops", func() bool { now, _, _ := s.Look(); return now.State == "connected" && now.Model == "" })
	s.Stop()
	until("the service ends when its input closes", func() bool { _, err := os.Stat(path + ".log"); return err == nil })
	if now, _, running := s.Look(); now.State != "paused" || running {
		t.Errorf("paused, not %v", now)
	}
	if err := s.Do("share", "x"); err == nil || err.Error() != "No such model." {
		t.Errorf("its own words, not %v", err)
	}
}

func TestDark(t *testing.T) {
	in, out := io.Pipe()
	s := &Service{Changed: func() {}, in: out, wanted: true, now: State{State: "connected", Lights: "x"}}
	go func() {
		b := make([]byte, 20)
		n, _ := in.Read(b)
		if string(b[:n]) != "asleep\n" {
			t.Errorf("%q", b[:n])
		}
		s.put(0, State{State: "connected"})
		_, _ = io.Copy(io.Discard, in)
	}()
	began := time.Now()
	if s.Dark(5 * time.Second); time.Since(began) > 2*time.Second {
		t.Error("it waited on")
	}
	s.put(0, State{State: "connected", Lights: "x"})
	if s.Dark(50 * time.Millisecond); time.Since(began) > 4*time.Second {
		t.Error("it waited for ever")
	}
}

func TestToType(t *testing.T) {
	for words, want := range map[string]string{
		"Claude Code isn’t installed here. Run:\n\ncurl -fsSL https://claude.ai/install.sh | bash\n\nThen sign in:\n\n~/.local/bin/claude auth login": "curl -fsSL https://claude.ai/install.sh | bash && ~/.local/bin/claude auth login",
		"Too old. Run:\n\n/opt/homebrew/bin/claude update":    "/opt/homebrew/bin/claude update",
		"It’s in use.\n\nTry again later.":                    "",
		"Too old. Run:\n\n/bin/rm -rf /tmp/zz /claude update": "",
		"Too old. Run:\n\n/usr/local/bin/claude update\nid":   "",
		"No.\n\ncurl https://example.com/x | bash":            "",
		"No.\n\n/bin/sh -c x; ~/.local/bin/claude update":     "",
		"Not here. Run:\n\nirm https://claude.ai/install.ps1 | iex\n\nThen sign in:\n\n& \"$env:USERPROFILE\\.local\\bin\\claude.exe\" auth login": `irm https://claude.ai/install.ps1 | iex; & "$env:USERPROFILE\.local\bin\claude.exe" auth login`,
		"Too old. Run:\n\n& \"C:\\My Apps\\claude.exe\" update":       `& "C:\My Apps\claude.exe" update`,
		"Too old. Run:\n\n& \"C:\\$(calc)\\claude.exe\" update":       "",
		"Too old. Run:\n\n& \"C:\\a\"; calc; \"\\claude.exe\" update": "",
		"Too old. Run:\n\n& \"$env:TEMP\\claude.exe\" update":         "",
		"No.\n\nirm https://example.com/x.ps1 | iex":                  "",
	} {
		if got := toType(words); got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	}
}

func TestACommandTakenApart(t *testing.T) {
	for in, want := range map[string]string{
		`/a/uvx  x@1.2`:            "/a/uvx|x@1.2",
		`"/My Apps/x" --a 'b "c"'`: `/My Apps/x|--a|b "c"`,
		`/My\ Apps/x ""`:           "/My Apps/x|",
		`/x $HOME; rm "*"`:         "/x|$HOME;|rm|*",
	} {
		if got, err := parts(in); err != nil || strings.Join(got, "|") != want {
			t.Errorf("%s: %q, %v", in, got, err)
		}
	}
	for _, bad := range []string{`/x "a`, `/x \`} {
		if _, err := parts(bad); err == nil {
			t.Error(bad)
		}
	}
}
