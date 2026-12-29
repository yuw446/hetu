package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// The words for PowerShell name the program where its installer puts it, or in quotes where it is.
func TestAgentHelpWindows(t *testing.T) {
	home, _ := os.UserHomeDir()
	usual := filepath.Join(home, ".local", "bin", "claude.exe")
	for _, x := range [][3]string{
		{needsProgram, "", "irm https://claude.ai/install.ps1 | iex\n\nThen sign in:\n\n& \"$env:USERPROFILE\\.local\\bin\\claude.exe\" auth login"},
		{needsSignIn, usual, "& \"$env:USERPROFILE\\.local\\bin\\claude.exe\" auth login"},
		{needsNewer, `C:\Links\claude.exe`, `& "C:\Links\claude.exe" update`},
	} {
		if got := agentHelp(x[0], x[1]); !strings.HasSuffix(got, "\n\n"+x[2]) {
			t.Errorf("%s: %s", x[0], got)
		}
	}
}

// Stopping one ends what it started too, and so does letting go of it.
func TestStartAloneEndsAll(t *testing.T) {
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	c := exec.CommandContext(ctx, filepath.Join(os.Getenv("SystemRoot"), "System32", "cmd.exe"), "/c", "ping -n 60 127.0.0.1")
	alone(c)
	c.WaitDelay = 3 * time.Second
	out, err := c.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	release, err := startAlone(c)
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(500 * time.Millisecond)
	began := time.Now()
	stop()
	_, _ = io.Copy(io.Discard, out) // ends once nobody holds the other end, the one it started included
	_ = c.Wait()
	release()
	if d := time.Since(began); d > 5*time.Second {
		t.Errorf("it took %v", d)
	}
}

// With HETU_TRY_CLAUDE set to a real claude.exe: it starts here with this card's tools alone, from a stand-in for Hetu. It needs no sign-in,
// because it says what it has before it asks Anthropic anything.
func TestRealClaudeOnWindows(t *testing.T) {
	path := os.Getenv("HETU_TRY_CLAUDE")
	if path == "" {
		t.Skip("no claude.exe given")
	}
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	if v := versionOf(t.Context(), path); later(oldestClaude, v) || v == "" {
		t.Fatalf("version %q", v)
	}
	pass, asked := "hetu_run_"+strings.Repeat("a", 43), []string{}
	h := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			ID     json.RawMessage
			Method string
		}
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &q)
		if r.Header.Get("authorization") != "Bearer "+pass {
			w.WriteHeader(401)
			return
		}
		asked = append(asked, q.Method)
		w.Header().Set("content-type", "application/json")
		switch q.Method {
		case "initialize":
			fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s,"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"hetu","version":"1"}}}`, q.ID)
		case "tools/list":
			fmt.Fprintf(w, `{"jsonrpc":"2.0","id":%s,"result":{"tools":[{"name":"card_read","description":"x","inputSchema":{"type":"object"}}]}}`, q.ID)
		default:
			w.WriteHeader(202)
		}
	}))
	defer h.Close()
	run := agentRun{path: path, model: "haiku", at: h.URL, say: func(string, bool) {}, rule: agentRules["card"],
		q: agentAsk{For: "card", Chat: strings.Repeat("ab", 16), Fresh: true, System: "Answer “OK”.\nAlways.", Words: "Say OK.", Pass: pass}}
	if _, err := run.start(t.Context(), true); err != nil {
		t.Errorf("with tools: %v, asked %v", err, asked)
	}
	run.rule, run.q = agentRule{turns: 1}, agentAsk{System: "Answer with OK.", Words: "Say OK."}
	if _, err := run.start(t.Context(), true); err != nil {
		t.Errorf("without: %v", err)
	}
}
