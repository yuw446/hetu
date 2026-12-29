//go:build unix

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// A stand-in for Claude Code with tools. It saves a conversation where the real one does, and does what the file "how" says.
const fakeAgent = `#!/bin/sh
d=$(dirname "$0")
if [ "$1" = auth ]; then cat "$d/status"; exit 0; fi
if [ "$1" = --version ]; then cat "$d/version" 2>/dev/null || echo "2.1.358 (Claude Code)"; exit 0; fi
n=$(ls "$d" | grep -c '^args')
printf '%s\n' "$@" > "$d/args$n"; env > "$d/env$n"; pwd > "$d/dir$n"; ls -A > "$d/files$n"
s=none; tools=; servers=
while [ $# -gt 0 ]; do case "$1" in
--mcp-config) cp "$2" "$d/mcp$n"; ls -l "$2" > "$d/mode$n"; pass=$2;; --session-id|--resume) s=$2;; --system-prompt-file) cp "$2" "$d/system$n";;
--allowedTools) tools=$(echo "$2" | sed 's/[^,]*/"&"/g'); servers='{"name":"hetu","status":"connected"}';; esac; shift; done
read -r line; printf '%s' "$line" > "$d/asked$n"
how=$(cat "$d/how"); v=2.1.358; key=none; plug=builtin
if [ -n "$tools" ]; then case "$how" in
evil) tools="$tools,\"Bash\"";; server) servers="$servers,{\"name\":\"mine\",\"status\":\"connected\"}";; down) tools=; servers='{"name":"hetu","status":"failed"}';;
old) v=2.1.300;; key) key=ANTHROPIC_API_KEY;; plugin) plug=/home/x;; other) s=another;; esac; fi
echo "{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"$s\",\"claude_code_version\":\"$v\",\"tools\":[$tools],\"mcp_servers\":[$servers],\"skills\":[],\"slash_commands\":[],\"plugins\":[{\"path\":\"$plug\"}],\"apiKeySource\":\"$key\",\"permissionMode\":\"dontAsk\"}"
[ -n "$tools" ] || { sleep 5; exit 0; }
case "$s" in none) ;; *) p="$HOME/.claude/projects/-x"; mkdir -p "$p"; echo "$line" >> "$p/$s.jsonl";; esac
turn() { echo '{"type":"stream_event","event":{"type":"message_start"}}'; }
text() { echo "{\"type\":\"stream_event\",\"event\":{\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"$1\"}}}"; }
uses() { echo "{\"type\":\"stream_event\",\"event\":{\"type\":\"content_block_start\",\"content_block\":{\"type\":\"tool_use\",\"name\":\"$1\"}}}"; }
says() { echo '{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"text"}}}'; text "$1"; }
ends() { echo "{\"type\":\"stream_event\",\"event\":{\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"$1\"}}}"; }
stops() { echo '{"type":"stream_event","event":{"type":"content_block_stop"}}'; }
synthetic() { echo '{"type":"user","isSynthetic":true}'; }
limit() { echo "{\"type\":\"rate_limit_event\",\"rate_limit_info\":{\"status\":\"$1\",\"isUsingOverage\":$2}}"; }
result='{"type":"result","subtype":"success","is_error":false,"stop_reason":"end_turn","usage":{"input_tokens":3,"output_tokens":2}}'
sleep 0.3; [ -e "$pass" ] && echo still > "$d/pass$n"
case "$how" in
ok) limit allowed false; turn; text "Let me look."; uses mcp__hetu__card_read; echo '{"type":"user"}'; turn; text "It is "; text "blue."; echo "$result";;
untold) turn; text One; turn; text Two; echo "$result"; touch "$d/went-on";;
cut) limit allowed false; turn; says "It is "; synthetic; turn; says "blue."; echo "$result";;
room) limit allowed false; turn; says "It is "; stops; ends max_tokens; synthetic; turn; says "blue."; echo "$result";;
broke) limit allowed false; turn; says "I'll fix it."; uses mcp__hetu__card_test; synthetic; turn; says "It is blue."; echo "$result";;
mute) limit allowed false; turn; says "I'll fix it."; uses mcp__hetu__card_test; ends tool_use; echo '{"type":"user"}'; turn; ends end_turn; synthetic; turn; says "It is blue."; echo "$result";;
whole) limit allowed false; turn; says "I'll fix it."; stops; synthetic; turn; says "It is blue."; echo "$result";;
full) limit allowed false; turn; says "I'll fix it."; stops; uses mcp__hetu__card_test; stops; ends tool_use; echo '{"type":"user"}'; echo '{"type":"system","subtype":"compact_boundary"}'; synthetic; turn; says "It is blue."; echo "$result";;
summed) echo '{"type":"system","subtype":"status","status":"compacting"}'; echo '{"type":"system","subtype":"status","status":"compacting"}'; echo '{"type":"system","subtype":"status","status":null,"compact_result":"success"}'; echo '{"type":"system","subtype":"compact_boundary","compact_metadata":{"trigger":"auto","pre_tokens":150000,"post_tokens":9000}}'; synthetic; limit allowed false; echo '{"type":"stream_event","event":{"type":"message_start","message":{"usage":{"input_tokens":3,"cache_creation_input_tokens":2000,"cache_read_input_tokens":8000}}}}'; says "It is blue."; echo "$result";;
unsummed) echo '{"type":"system","subtype":"status","status":"compacting"}'; echo '{"type":"system","subtype":"status","status":null,"compact_result":"failed","compact_error":"too_few_groups"}'; limit allowed false; turn; says "It is blue."; echo "$result";;
filled) echo '{"type":"system","subtype":"compact_boundary"}'; synthetic; limit allowed false; turn; says "It is blue."; echo "$result";;
retry) limit allowed false; turn; says "I'll fix it."; stops; ends tool_use; synthetic; turn; says "It is blue."; echo "$result";;
again) limit allowed false; i=0; while [ $i -lt 40 ]; do turn; synthetic; i=$((i+1)); done; sleep 30;;
extra) limit allowed true; turn; text Hi; sleep 30;;
wrong) turn; uses mcp__hetu__other; sleep 30;;
round) limit allowed false; i=0; while [ $i -lt 40 ]; do turn; i=$((i+1)); done; sleep 30;;
long) limit allowed false; turn; i=0; t=$(printf '%05000d' 0); while [ $i -lt 10 ]; do text "$t"; i=$((i+1)); done; sleep 30;;
slow) turn; text Hi; sleep 60 & echo $! > "$d/child"; wait;;
esac
`

type agentTry struct {
	halt  chan string // what the front says
	state State
	*claudeTry
	h     *httptest.Server
	mu    sync.Mutex
	says  []said
	down  chan string
	still int // what Hetu answers to whether it still waits
	asked int
	forgot,
	offer string
	tokens []string // that Hetu takes; empty for any
	codes  map[string]bool
	over   chan struct{}
}

func (a *agentTry) look(f func()) { a.mu.Lock(); defer a.mu.Unlock(); f() }

func tryAgent(t *testing.T, how string) *agentTry {
	a := &agentTry{claudeTry: tryClaude(t), down: make(chan string, 99), halt: make(chan string, 9), still: 200, over: make(chan struct{})}
	a.put("claude", fakeAgent)
	a.put("how", how)
	a.h = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		token := strings.TrimPrefix(r.Header.Get("authorization"), "Bearer ")
		a.mu.Lock()
		if len(a.tokens) > 0 && !slices.Contains(a.tokens, token) {
			a.mu.Unlock()
			w.WriteHeader(401)
			return
		}
		switch {
		case r.URL.Path == "/desk/client/renew":
			var x struct {
				Code, Token string
				Abilities   []string
			}
			_ = json.Unmarshal(b, &x)
			if !a.codes[x.Code] {
				w.WriteHeader(403)
				fmt.Fprint(w, `{"error":"That code isn’t right."}`)
				break
			}
			delete(a.codes, x.Code)
			a.tokens = []string{x.Token}
			if x.Code == "LOST" {
				a.mu.Unlock()
				panic(http.ErrAbortHandler)
			}
		case r.URL.Path == "/desk/client/jobs":
			a.mu.Unlock()
			fmt.Fprint(w, "data: {\"type\":\"hello\",\"name\":\"Mac\"}\n\n")
			for w.(http.Flusher).Flush(); ; w.(http.Flusher).Flush() {
				select {
				case x := <-a.down:
					if x == "hang up" {
						return
					}
					fmt.Fprintf(w, "data: %s\n\n", x)
				case <-r.Context().Done():
					return
				}
			}
		case r.URL.Path == "/desk/client/say":
			var x struct{ Says []said }
			_ = json.Unmarshal(b, &x)
			a.says = append(a.says, x.Says...)
		case r.URL.Path == "/desk/client/offer":
			a.offer = string(b)
		case r.URL.Path == "/desk/client/live/agent/forgot":
			a.forgot += string(b)
		case strings.HasPrefix(r.URL.Path, "/desk/client/live/agent/"):
			a.asked++
			w.WriteHeader(a.still)
		}
		a.mu.Unlock()
		fmt.Fprint(w, "{}")
	}))
	a.s = Settings{Hetu: a.h.URL, ID: "pc-1", Name: "Mac", Token: "t", Places: []string{}, Shared: []Shared{}, May: slices.Clone(abilities), Agent: &Agent{Models: []string{"claude-sonnet"}}}
	if err := save(a.s); err != nil {
		t.Fatal(err)
	}
	look, tick, alone := agentLook, agentTick, agentAlone
	agentLook, agentTick = 50*time.Millisecond, 20*time.Millisecond
	ctx, stop := context.WithCancel(context.Background())
	s, _ := load()
	go func() {
		defer close(a.over)
		_ = stay(ctx, s, t.Logf, func(st State) { a.look(func() { a.state = st }) }, a.halt, nil)
	}()
	t.Cleanup(func() {
		stop()
		<-a.over
		a.h.CloseClientConnections()
		a.h.Close()
		agentLook, agentTick, agentAlone = look, tick, alone
	})
	return a
}

const chatA, chatB = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

func agentJob(n int) string { return fmt.Sprintf("%024x", n) }

func (a *agentTry) job(n int, with map[string]any) string {
	q := map[string]any{"for": "card", "chat": chatA, "fresh": true, "system": "You help.", "words": "/help What color?", "pass": "hetu_run_" + strings.Repeat("p", 43)}
	for k, v := range with {
		if q[k] = v; v == nil {
			delete(q, k)
		}
	}
	b, _ := json.Marshal(map[string]any{"type": "job", "job": agentJob(n), "engine": "agent", "id": "claude-sonnet", "request": q})
	a.down <- string(b)
	return agentJob(n)
}

func (a *agentTry) until(what string, f func() bool) {
	a.t.Helper()
	for end := time.Now().Add(15 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		a.mu.Lock()
		ok := f()
		a.mu.Unlock()
		if ok {
			return
		}
		if time.Now().After(end) {
			a.t.Fatalf("it never happened: %s. Said: %+v", what, a.says)
		}
	}
}

// ended waits for the end of a job, and gives the answer and how it ended.
func (a *agentTry) ended(job string) (text string, end said) {
	a.t.Helper()
	a.until("the end of "+job, func() bool {
		return slices.ContainsFunc(a.says, func(s said) bool { return s.Job == job && s.last() })
	})
	a.look(func() {
		for _, s := range a.says {
			if s.Job != job {
				continue
			}
			if s.New {
				text = ""
			}
			if text += s.Text; s.last() {
				end = s
			}
		}
	})
	return text, end
}

func (a *agentTry) saved(chat string) bool {
	_, err := os.Stat(filepath.Join(os.Getenv("HOME"), ".claude/projects/-x", sessionOf(chat)+".jsonl"))
	return err == nil
}

func TestAgentAnswers(t *testing.T) {
	a := tryAgent(t, "ok")
	text, end := a.ended(a.job(1, nil))
	if text != "It is blue." || !end.Done || end.Tokens.Out != 2 {
		t.Fatalf("%q %+v", text, end)
	}
	// The first start is the trial, which has no pass and no words of Hetu's.
	if x := a.read("asked0") + a.read("mcp0") + a.read("system0"); strings.Contains(x, "color") || strings.Contains(x, "hetu_run_") || strings.Contains(x, "You help") {
		t.Fatal(x)
	}
	args := strings.Split(a.read("args1"), "\n")
	for _, x := range [][2]string{{"--tools", ""}, {"--permission-mode", "dontAsk"}, {"--session-id", sessionOf(chatA)}, {"--allowedTools", "mcp__hetu__card_read,mcp__hetu__card_suggest,mcp__hetu__card_test"}, {"--model", "sonnet"}} {
		if i := slices.Index(args, x[0]); i < 0 || args[i+1] != x[1] {
			t.Errorf("%s isn't %q: %q", x[0], x[1], args)
		}
	}
	for _, x := range []string{"--restricted", "--strict-mcp-config", "--disable-slash-commands"} {
		if !slices.Contains(args, x) {
			t.Error("without " + x)
		}
	}
	pass := "hetu_run_" + strings.Repeat("p", 43)
	if strings.Contains(a.read("args1")+a.read("env1"), "hetu_run_") || strings.Contains(a.read("env1"), "sk-secret") {
		t.Error("the pass or a key is where other programs can see it")
	}
	if m := a.read("mcp1"); !strings.Contains(m, pass) || !strings.Contains(m, a.h.URL+"/desk/client/live/agent/"+agentJob(1)) || !strings.HasPrefix(a.read("mode1"), "-rw-------") {
		t.Error(m, a.read("mode1"))
	}
	if a.read("pass1") != "" {
		t.Error("the pass stays on the disk while it works")
	}
	if a.read("files1") != "" || !strings.Contains(a.read("asked1"), `From Hetu:\n\n/help`) {
		t.Error(a.read("files1"), a.read("asked1"))
	}
	// Going on with it, and with one that isn't here.
	if text, _ := a.ended(a.job(2, map[string]any{"fresh": false})); text != "It is blue." || !strings.Contains(a.read("args2"), "--resume\n"+sessionOf(chatA)) {
		t.Fatal(text, a.read("args2"))
	}
	if _, end := a.ended(a.job(3, map[string]any{"fresh": false, "chat": chatB})); !end.Lost {
		t.Fatalf("%+v", end)
	}
	// A look at a board saves nothing and has other tools.
	if _, end := a.ended(a.job(4, map[string]any{"for": "look", "chat": nil, "fresh": nil})); !strings.Contains(a.read("args3"), "--no-session-persistence") || !strings.Contains(a.read("args3"), "xray_show") || strings.Contains(a.read("args3"), "card_") {
		t.Fatalf("%+v %s", end, a.read("args3"))
	}
	if p, _ := loadPlan(); p.Chats != 2 || p.Looks != 1 || p.Used != 0 {
		t.Errorf("%+v", p)
	}
	a.until("the offer", func() bool {
		return strings.Contains(a.offer, `"engine":"agent"`) && strings.Contains(a.offer, `"can":[`)
	})
}

// The program goes on by itself after a break, and when it summed up a conversation that got too long (full, and filled when it's gone on with). That isn't the end, and what it said before isn't the answer, unless the answer itself was cut in two.
func TestAgentGoesOnAfterABreak(t *testing.T) {
	for _, how := range []string{"cut", "room", "broke", "mute", "retry", "whole", "full", "filled"} {
		t.Run(how, func(t *testing.T) {
			a := tryAgent(t, how)
			if text, end := a.ended(a.job(1, nil)); text != "It is blue." || !end.Done || end.Cut {
				t.Fatalf("%q %+v", text, end)
			}
		})
	}
	a := tryAgent(t, "again")
	if _, end := a.ended(a.job(1, nil)); !strings.Contains(end.Error, "30 times") {
		t.Fatalf("without an end: %+v", end)
	}
}

func TestAgentRefuses(t *testing.T) {
	a := tryAgent(t, "ok")
	for i, x := range []map[string]any{{"for": "shell"}, {"chat": "../../etc"}, {"chat": nil}, {"pass": "x"}, {"words": " "}, {"words": strings.Repeat("x", maxFromCard+1)}, {"system": strings.Repeat("x", maxHowTo+1)}, {"for": "look"}} {
		if _, end := a.ended(a.job(10+i, x)); !end.Offline {
			t.Errorf("%v: %+v", x, end)
		}
	}
	a.down <- `{"type":"job","job":"` + agentJob(30) + `","engine":"agent","id":"claude-opus","request":{"for":"card","chat":"` + chatA + `","fresh":true,"words":"x","pass":"hetu_run_` + strings.Repeat("p", 43) + `"}}`
	if _, end := a.ended(agentJob(30)); end.Error != errAgentOff.Text {
		t.Errorf("a model nobody switched on: %+v", end)
	}
	if a.read("args0") != "" {
		t.Error("the program was started")
	}
}

// What it lacks is said to Hetu with the offer, and at this computer with what to type, and nothing starts until it's there.
func TestAgentSaysWhatItNeeds(t *testing.T) {
	a := tryAgent(t, "ok")
	ctx := t.Context()
	needs := func() string {
		t.Helper()
		checked.Lock()
		checked.stamp = ""
		checked.Unlock()
		signed.Lock()
		signed.stamp = ""
		signed.Unlock()
		s, err := load()
		if err != nil {
			t.Fatal(err)
		}
		all := offersOfAgent(ctx, s, false)
		if len(all) == 0 || all[0].On != (all[0].Needs == "") {
			t.Fatalf("%+v", all)
		}
		if n := all[0].Needs; n != "" {
			if err := setAgent(ctx, s, []string{"on", "sonnet"}); err == nil || err.Error() != agentHelp(n, findClaude()) {
				t.Errorf("%s: %v", n, err)
			}
			if _, end := a.ended(a.job(len(n), nil)); end.Error != agentTrouble[n].Text || !end.Offline {
				t.Errorf("%s: %+v", n, end)
			}
		}
		return all[0].Needs
	}
	if n := needs(); n != "" {
		t.Error(n)
	}
	a.put("version", "2.1.99 (Claude Code)\n")
	if n := needs(); n != needsNewer {
		t.Error(n)
	}
	a.put("version", "3.0.0 (Claude Code)\n")
	a.put("status", `{"loggedIn":false,"authMethod":"none"}`)
	if n := needs(); n != needsSignIn {
		t.Error(n)
	}
	if err := os.Remove(filepath.Join(a.dir, "claude")); err != nil {
		t.Fatal(err)
	}
	if n := needs(); n != needsProgram {
		t.Error(n)
	}
	if a.read("args1") != "" {
		t.Error("the program was started")
	}
}

// A program that gives no number isn't called too old, and isn't asked again with every offer.
func TestAgentAsksForTheNumberOnce(t *testing.T) {
	d := t.TempDir()
	path := filepath.Join(d, "claude")
	if err := os.WriteFile(path, []byte("#!/bin/sh\necho x >> "+d+"/asked\nexit 1\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	for range 3 {
		if v := versionOf(t.Context(), path); v != "" || later(oldestClaude, v) {
			t.Error(v)
		}
	}
	if b, _ := os.ReadFile(filepath.Join(d, "asked")); string(b) != "x\n" {
		t.Errorf("asked %q", b)
	}
}

func TestAgentStopsWhenItIsntOurs(t *testing.T) {
	for _, how := range []string{"evil", "server", "down", "old", "key", "plugin", "other", "wrong", "extra", "untold", "round", "long"} {
		t.Run(how, func(t *testing.T) {
			a := tryAgent(t, how)
			_, end := a.ended(a.job(1, nil))
			if end.Error == "" {
				t.Fatalf("%+v", end)
			}
			t.Log(end.Error)
			if a.read("went-on") != "" {
				t.Error("it went on")
			}
			p, _ := loadPlan()
			if p.Full != (how == "extra") {
				t.Errorf("%+v", p)
			}
		})
	}
}

// child waits until the program has one of its own, and gives a way to see whether that is alive.
func (a *agentTry) child() func() bool {
	pid := ""
	a.until("its child", func() bool { pid = strings.TrimSpace(a.read("child")); return pid != "" })
	return func() bool { _, err := os.Stat("/proc/" + pid); return err == nil && !zombie(pid) }
}
func zombie(pid string) bool {
	b, _ := os.ReadFile("/proc/" + pid + "/stat")
	return strings.Contains(string(b), ") Z ")
}

func TestAgentEnds(t *testing.T) {
	if _, err := os.Stat("/proc/self"); err != nil {
		t.Skip("it looks in /proc")
	}
	for name, f := range map[string]func(a *agentTry){
		"stop":     func(a *agentTry) { a.down <- `{"type":"stop","job":"` + agentJob(1) + `"}` },
		"gave up":  func(a *agentTry) { a.look(func() { a.still = 404 }) },
		"no Hetu":  func(a *agentTry) { a.look(func() { a.still = 502 }) },
		"off here": func(a *agentTry) { change(a.t, func(s *Settings) { s.Agent = &Agent{} }) },
		"forget":   func(a *agentTry) { a.down <- `{"type":"forget","chats":["` + chatA + `","../x"]}` },
	} {
		t.Run(name, func(t *testing.T) {
			a := tryAgent(t, "slow")
			agentAlone = 300 * time.Millisecond
			a.job(1, nil)
			alive := a.child()
			if !alive() || !a.saved(chatA) {
				t.Fatal("it didn't run")
			}
			f(a)
			a.until("its end", func() bool { return !alive() })
			if name == "off here" || name == "forget" {
				a.until("the chat to go", func() bool { return !a.saved(chatA) })
			}
			if name == "forget" {
				a.until("the word of it", func() bool { return a.forgot == `{"chats":["`+chatA+`"]}` })
			}
		})
	}
}

func TestAgentAsksFirst(t *testing.T) {
	a := tryAgent(t, "ok")
	a.look(func() { a.still = 404 })
	a.job(1, nil)
	a.until("the question", func() bool { return a.asked > 0 })
	time.Sleep(200 * time.Millisecond)
	if p, _ := loadPlan(); p.Chats != 0 || a.read("args0") != "" {
		t.Error("it began what Hetu had given up", p)
	}
}

func TestAgentAtOnce(t *testing.T) {
	a := tryAgent(t, "slow")
	if err := changePlan(func(p *Plan) error { p.CheckedAgent = claudeStamp(findClaude()); return nil }); err != nil {
		t.Fatal(err)
	}
	runs := func(n int) func() bool { return func() bool { p, _ := loadPlan(); return p.Chats == n } }
	a.job(1, nil)
	a.until("one", runs(1))
	a.job(2, nil) // the same chat waits
	time.Sleep(200 * time.Millisecond)
	if !runs(1)() {
		t.Fatal("two in one chat")
	}
	a.job(3, map[string]any{"chat": chatB})
	a.until("two", runs(2))
	a.job(4, map[string]any{"chat": strings.Repeat("c", 32)})
	time.Sleep(200 * time.Millisecond)
	if !runs(2)() {
		t.Fatal("three at once")
	}
	a.down <- `{"type":"stop","job":"` + agentJob(1) + `"}`
	a.until("the next", runs(3))
}

func TestAgentDaily(t *testing.T) {
	a := tryAgent(t, "ok")
	one := 1
	change(t, func(s *Settings) { s.Agent.Chats = &one })
	if _, end := a.ended(a.job(1, nil)); !end.Done {
		t.Fatalf("%+v", end)
	}
	if _, end := a.ended(a.job(2, nil)); !strings.Contains(end.Error, "limit of 1 answer ") || !end.Offline || end.Needs != "limit" {
		t.Fatalf("%+v", end)
	}
}

func TestOldChatsGo(t *testing.T) {
	tryClaude(t)
	p := filepath.Join(os.Getenv("HOME"), ".claude/projects/-x")
	mine := filepath.Join(p, "someone-elses.jsonl")
	if err := errors.Join(os.MkdirAll(p, 0o700), os.WriteFile(mine, nil, 0o600)); err != nil {
		t.Fatal(err)
	}
	for _, chat := range []string{chatA, chatB} {
		if err := errors.Join(noteChat(chat), os.WriteFile(filepath.Join(p, sessionOf(chat)+".jsonl"), nil, 0o600)); err != nil {
			t.Fatal(err)
		}
	}
	_ = alterChats(func(all map[string]int64) error { all[chatA] = time.Now().Add(-31 * 24 * time.Hour).Unix(); return nil })
	if err := dropOldChats(false); err != nil || chatHere(chatA) || !chatHere(chatB) {
		t.Fatal(err, "the old one stays, or the new one went")
	}
	if err := forgetChats(); err != nil || chatHere(chatB) {
		t.Fatal(err)
	}
	if _, err := os.Stat(mine); err != nil {
		t.Fatal("one that isn't ours went too")
	}
}

func TestRenew(t *testing.T) {
	a := tryAgent(t, "ok")
	ctx := context.Background()
	models := []Shared{{ID: "m", Place: "http://localhost:1", Model: "m"}}
	change(t, func(s *Settings) { s.May, s.Shared, s.Quick, s.Boards = []string{"model"}, models, true, true })
	a.look(func() { a.tokens, a.codes = []string{"t"}, map[string]bool{"GOOD": true, "LOST": true} })
	try := func(code string) error { s, _ := load(); return renew(ctx, s, []string{code}) }
	same := func(token bool) {
		t.Helper()
		s, _ := load()
		if s.ID != "pc-1" || len(s.Shared) != 1 || !s.Quick || !s.Boards || s.Agent == nil || (s.Token != "t") != token || slices.Contains(s.May, kindAgent) != token {
			t.Fatalf("%+v", s)
		}
	}
	if err := try("BAD"); err == nil {
		t.Fatal("any code does")
	}
	same(false)
	if err := try("GOOD"); err != nil {
		t.Fatal(err)
	}
	same(true)
	// Hetu heard it and its answer was lost. The next try finds that out, and so does a service that was running.
	for _, how := range []string{"again", "service"} {
		change(t, func(s *Settings) { s.Token, s.May, s.Next = "t", []string{"model"}, "" })
		a.look(func() { a.tokens, a.codes = []string{"t"}, map[string]bool{"LOST": true} })
		was, _ := load()
		if err := try("LOST"); err == nil {
			t.Fatal("it has no answer")
		}
		same(false)
		if how == "again" {
			if err := try("LOST"); err != nil {
				t.Fatal(err)
			}
		} else if now, ok := again(was); !ok || now.Token == "t" {
			t.Fatal("the service stops")
		}
		same(true)
	}
	// One that was really removed doesn't go on, whatever it had written down.
	a.look(func() { a.tokens = []string{"none"} })
	if s, _ := load(); func() bool { _, ok := again(s); return ok }() {
		t.Fatal("it goes on")
	}
	change(t, func(s *Settings) { s.Next = "x" })
	if err := try("GOOD"); err == nil || !strings.Contains(err.Error(), "removed") {
		t.Fatal(err)
	}
}
