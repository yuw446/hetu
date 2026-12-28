//go:build unix

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// A stand-in for Claude Code. It notes how it was started and what it was asked, and answers as the file "how" says.
const fakeClaude = `#!/bin/sh
d=$(dirname "$0")
if [ "$1" = auth ]; then cat "$d/status"; exit 0; fi
n=$(ls "$d" | grep -c '^asked')
printf '%s\n' "$@" > "$d/args$n"; env > "$d/env$n"; pwd > "$d/dir$n"; ls -A > "$d/files$n"
while [ $# -gt 0 ]; do [ "$1" = --system-prompt-file ] && cp "$2" "$d/system$n"; shift; done
read -r line; printf '%s' "$line" > "$d/asked$n"
init='{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"apiKeySource":"none","permissionMode":"dontAsk"}'
text() { echo '{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"text"}}}'; echo '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}}'; }
result='{"type":"result","subtype":"success","is_error":false,"result":"Hello","stop_reason":"end_turn","usage":{"input_tokens":3,"cache_read_input_tokens":4,"output_tokens":2}}'
case "$(cat "$d/how")" in
ok) echo '{"type":"system","subtype":"ui_invalidate"}'; echo "$init"; text; echo '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed"}}'; echo "$result";;
extra) echo "$init"; text; echo '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","isUsingOverage":true}}'; echo "$result";;
limit) echo "$init"; echo '{"type":"rate_limit_event","rate_limit_info":{"status":"rejected"}}'; sleep 30;;
tools) echo '{"type":"system","subtype":"init","tools":["Bash"],"mcp_servers":[],"apiKeySource":"none","permissionMode":"dontAsk"}'; text; sleep 30;;
key) echo '{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"apiKeySource":"ANTHROPIC_API_KEY","permissionMode":"dontAsk"}'; text; sleep 30;;
silent) text; echo "$result";;
less) echo '{"type":"system","subtype":"init","apiKeySource":"none","permissionMode":"dontAsk"}'; text;;
uses) echo "$init"; echo '{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"tool_use"}}}'; sleep 30;;
cut) echo "$init"; text; echo '{"type":"user","isSynthetic":true}'; touch "$d/went-on"; sleep 30;;
slow) echo "$init"; sleep 60 & echo $! > "$d/child"; wait;;
esac
`

type claudeTry struct {
	t   *testing.T
	dir string
	s   Settings
}

func tryClaude(t *testing.T) *claudeTry {
	dir := t.TempDir()
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	t.Setenv("HOME", filepath.Join(dir, "nobody"))
	t.Setenv("PATH", dir+":/usr/bin:/bin")
	t.Setenv("ANTHROPIC_API_KEY", "sk-secret")
	t.Setenv("CLAUDE_CODE_USE_BEDROCK", "1")
	c := &claudeTry{t: t, dir: dir}
	c.put("claude", fakeClaude)
	c.put("status", `{"loggedIn":true,"authMethod":"claude.ai"}`)
	c.put("how", "ok")
	if at := findClaude(); at != filepath.Join(dir, "claude") {
		t.Skip("there is a real one here: " + at)
	}
	return c
}

func (c *claudeTry) put(name, text string) {
	c.t.Helper()
	if err := os.WriteFile(filepath.Join(c.dir, name), []byte(text), 0o700); err != nil {
		c.t.Fatal(err)
	}
}
func (c *claudeTry) read(name string) string {
	b, _ := os.ReadFile(filepath.Join(c.dir, name))
	return string(b)
}
func (c *claudeTry) ask(text string) (string, Done, error) {
	request, _ := json.Marshal(map[string]any{"system": "Be brief.", "messages": []any{map[string]any{"role": "user", "content": text}}})
	said := ""
	done, err := runClaude(context.Background(), c.s, "Claude Sonnet", request, func(t string) { said += t })
	return said, done, err
}

func TestClaudeAnswers(t *testing.T) {
	c := tryClaude(t)
	said, done, err := c.ask("/help me")
	if err != nil || said != "Hello" || done.Tokens != (Tokens{7, 2}) || done.Cut {
		t.Fatalf("%q %v %v", said, done, err)
	}
	// Tried first with nothing of the person's in it.
	if first := c.read("asked0") + c.read("system0"); first == "" || strings.Contains(first, "help") || strings.Contains(first, "brief") {
		t.Errorf("the first try has a line of its own: %s", first)
	}
	if !strings.Contains(c.read("asked1"), `"text":"The question:\n\n/help me"`) || c.read("system1") != "Be brief.\n" {
		t.Errorf("it's asked as text, with a line in front: %s, %s", c.read("asked1"), c.read("system1"))
	}
	if env := c.read("env1"); strings.Contains(env, "ANTHROPIC") || strings.Contains(env, "CLAUDE") || !strings.Contains(env, "HOME=") {
		t.Errorf("no key and no other address goes along: %s", env)
	}
	args := c.read("args1")
	for _, want := range []string{"--tools\n\n", "--safe-mode\n", "--restricted\n", "--strict-mcp-config\n", "--no-session-persistence\n", "--model\nsonnet\n"} {
		if !strings.Contains(args, want) {
			t.Errorf("%q is missing", want)
		}
	}
	if strings.Contains(args, "help me") || strings.Contains(args, "Be brief") {
		t.Error("others on this computer could read what is in the arguments")
	}
	dir := strings.TrimSpace(c.read("dir1"))
	if _, err := os.Stat(dir); c.read("files1") != "" || dir == strings.TrimSpace(c.read("dir0")) || !os.IsNotExist(err) {
		t.Errorf("an empty folder for each run, gone after it: %s", dir)
	}
	if _, _, err := c.ask("Again"); err != nil || c.read("asked3") != "" {
		t.Errorf("the same program isn't tried first again: %v", err)
	}
}

func TestClaudeStopsWhenItIsntBare(t *testing.T) {
	c := tryClaude(t)
	for _, how := range []string{"tools", "key", "silent", "less"} {
		c.put("how", how)
		said, _, err := c.ask("Private")
		if said != "" || !errors.Is(err, errNotBare) {
			t.Errorf("%s: %q %v", how, said, err)
		}
	}
	all := ""
	for i := range 9 {
		all += c.read("asked" + strconv.Itoa(i))
	}
	if strings.Contains(all, "Private") {
		t.Error("a program that fails the first try never gets the question")
	}
	c.put("how", "ok")
	if _, _, err := c.ask("Hi"); err != nil {
		t.Fatal(err)
	}
	for _, how := range []string{"tools", "uses"} { // it was fine before, and isn't now
		c.put("how", how)
		start := time.Now()
		if said, _, err := c.ask("Hi"); said != "" || !errors.Is(err, errNotBare) || time.Since(start) > 10*time.Second {
			t.Errorf("%s: %q %v", how, said, err)
		}
	}
	c.put("how", "cut")
	if said, done, err := c.ask("Hi"); said != "Hello" || !done.Cut || err != nil {
		t.Errorf("an answer that was cut off isn't asked for again: %q %v %v", said, done, err)
	}
}

func TestClaudeSignIn(t *testing.T) {
	for _, status := range []string{`{"loggedIn":false,"authMethod":"none"}`, `{"loggedIn":true,"authMethod":"api_key"}`, `no`} {
		c := tryClaude(t)
		c.put("status", status)
		if _, _, err := c.ask("Hi"); err == nil || !strings.Contains(err.Error(), "signed in") || c.read("asked0") != "" {
			t.Errorf("%s: %v", status, err)
		}
		if _, up := claudeHere(context.Background()); up {
			t.Errorf("%s: it isn't listed", status)
		}
	}
}

func TestClaudeDaily(t *testing.T) {
	c := tryClaude(t)
	two := 2
	c.s.Daily = &two
	for range 2 {
		if _, _, err := c.ask("Hi"); err != nil {
			t.Fatal(err)
		}
	}
	var why Trouble
	if _, _, err := c.ask("Hi"); !errors.As(err, &why) || !why.Offline || !strings.Contains(why.Text, "2 answers") {
		t.Errorf("the day's are used up: %v", err)
	}
	file, _ := planFile()
	if err := write(file, []byte(`{"day":"2020-01-01","used":2,"full":true}`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := c.ask("Hi"); err != nil {
		t.Errorf("a new day: %v", err)
	}
	if err := write(file, []byte(`{`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := c.ask("Hi"); err == nil {
		t.Error("a count that can't be read gives nothing")
	}
}

func TestClaudePlanLimit(t *testing.T) {
	for how, first := range map[string]string{"limit": "", "extra": "Hello"} {
		c := tryClaude(t)
		if _, _, err := c.ask("Hi"); err != nil {
			t.Fatal(err)
		}
		c.put("how", how)
		said, _, err := c.ask("Hi")
		if said != first || (err == nil) != (how == "extra") {
			t.Errorf("%s: %q %v", how, said, err)
		}
		c.put("how", "ok")
		if _, _, err := c.ask("Hi"); err == nil || !strings.Contains(err.Error(), "until tomorrow") {
			t.Errorf("%s: it's left alone for the day: %v", how, err)
		}
	}
}

func TestClaudeStopsWhole(t *testing.T) {
	c := tryClaude(t)
	if _, _, err := c.ask("Hi"); err != nil {
		t.Fatal(err)
	}
	c.put("how", "slow")
	ctx, stop := context.WithCancel(context.Background())
	over := make(chan error)
	go func() {
		_, err := askClaude(ctx, filepath.Join(c.dir, "claude"), "sonnet", "x", []claudePart{{Type: "text", Text: "x"}}, func(string) {}, false)
		over <- err
	}()
	until(t, "it starts something", func() bool { return strings.HasSuffix(c.read("child"), "\n") })
	stop()
	if err := <-over; err == nil {
		t.Error("stopped isn't an answer")
	}
	pid := strings.TrimSpace(c.read("child"))
	until(t, "what it started ends too", func() bool {
		b, err := os.ReadFile("/proc/" + pid + "/stat")
		return err != nil || strings.Contains(string(b), ") Z ")
	})
}

func TestForClaude(t *testing.T) {
	picture := `{"type":"image_url","image_url":{"url":"data:image/png;base64,AAAA"}}`
	for request, good := range map[string]bool{
		`{"messages":[{"role":"user","content":[` + picture + `,{"type":"text","text":"What is it?"}]}]}`:               true,
		`{"messages":[{"role":"user","content":"a"},{"role":"assistant","content":"b"},{"role":"user","content":"c"}]}`: false,
		`{"system":"x","messages":[{"role":"system","content":"y"}]}`:                                                   false,
		`{"messages":[{"role":"user","content":"` + strings.Repeat("x", maxAsked+1) + `"}]}`:                            false,
	} {
		messages, _, err := cleaned([]byte(request))
		if err != nil {
			t.Fatal(err)
		}
		_, parts, err := forClaude(messages)
		if (err == nil) != good {
			t.Errorf("%.80s: %v", request, err)
		}
		if good && (len(parts) != 2 || parts[0].Source.Kind != "image/png" || parts[0].Source.Data != "AAAA" || parts[1].Text != "The question:\n\nWhat is it?\n") {
			t.Errorf("a picture and then the text: %v", parts)
		}
	}
}

// A style's pictures, up to twelve and one more plugged in, all go along in their order.
func TestForClaudeSeveral(t *testing.T) {
	all := []string{}
	for i := range 13 {
		all = append(all, fmt.Sprintf(`{"type":"image_url","image_url":{"url":"data:image/jpeg;base64,AA%02d"}}`, i))
	}
	messages, _, err := cleaned([]byte(`{"messages":[{"role":"user","content":[` + strings.Join(all, ",") + `,{"type":"text","text":"What have they in common?"}]}]}`))
	if err != nil {
		t.Fatal(err)
	}
	_, parts, err := forClaude(messages)
	if err != nil || len(parts) != 14 || parts[13].Type != "text" {
		t.Fatalf("%v %v", parts, err)
	}
	for i, p := range parts[:13] {
		if want := fmt.Sprintf("AA%02d", i); p.Type != "image" || p.Source.Data != want {
			t.Errorf("picture %d: %v, not %s", i, p.Source, want)
		}
	}
}

// A card on Claude, in the offline copy: it's told right away, and none of the day's answers goes.
func TestHomeClaudeAway(t *testing.T) {
	c := tryClaude(t)
	gone, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	was := claudeAt
	claudeAt = gone.Addr().String()
	defer func() { claudeAt = was }()
	if !claudeInReach(t.Context()) {
		t.Error("it's in reach while something listens there")
	}
	gone.Close()
	c.s.Shared = []Shared{{ID: "opus", Place: claudePlace, Model: "Claude Opus"}}
	if err := save(c.s); err != nil {
		t.Fatal(err)
	}
	off := hetu(t)
	line := &client{to: Settings{Hetu: off.URL, Token: "x"}, log: t.Logf, home: true, jobs: map[string]*job{}}
	line.main = line
	line.ctx, line.end = context.WithCancelCause(t.Context())
	defer line.end(nil)
	j := &job{from: line, id: "a", engine: "model", what: "opus", request: json.RawMessage(`{"messages":[{"role":"user","content":"Hi"}]}`)}
	j.ctx, j.stop = context.WithCancelCause(line.ctx)
	line.jobs[j.id] = j
	line.do(j)
	if p, _ := loadPlan(); p.Used != 0 || c.read("asked0") != "" {
		t.Errorf("Claude Code was started: %d", p.Used)
	}
	line.mu.Lock()
	defer line.mu.Unlock()
	if b := fmt.Sprintf("%+v", line.out); len(line.out) != 1 || !line.out[0].what.Offline || !strings.Contains(line.out[0].what.Error, "needs the internet") {
		t.Errorf("the card is told: %s", b)
	}
}
