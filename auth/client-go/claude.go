package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Claude Code, when it's installed here and signed in with a Claude plan, as one more place with models. The client starts the program as
// Anthropic ships it and never reads its sign-in. It's for text alone: what Hetu sends goes in as text, and everything that would let the
// program read files, run commands or load settings is off, fixed here.
//
// Hetu can't be trusted to say whether a person pressed Run, so the number of answers a day is held here.

const (
	claudePlace = "claude-code"
	claudeName  = "Claude Code"
	usualDaily  = 40
	maxAsked    = 200_000 // characters of one question
)

// claudeModels is all that can be shared. The second is the program's own name for it.
var claudeModels = [][2]string{{"Claude Sonnet", "sonnet"}, {"Claude Opus", "opus"}, {"Claude Haiku", "haiku"}}

// claudeOnly turns everything off but the text. The program updates itself, so what it says about itself is checked at every run too.
var claudeOnly = []string{"-p", "--safe-mode", "--restricted", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--no-chrome",
	"--permission-mode", "dontAsk", "--permission-prompts", "none", "--no-session-persistence",
	"--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"}

// findClaude looks where its installers put it, and then where a terminal would.
func findClaude() string {
	home, _ := os.UserHomeDir()
	name := "claude"
	if runtime.GOOS == "windows" {
		name = "claude.exe"
	}
	places := []string{filepath.Join(home, ".local", "bin", name), filepath.Join(home, ".claude", "local", name), "/opt/homebrew/bin/claude", "/usr/local/bin/claude"}
	if runtime.GOOS == "windows" { // its installer, and WinGet, whose folder an app that was open already doesn't know yet
		places = []string{places[0], filepath.Join(os.Getenv("LOCALAPPDATA"), "Microsoft", "WinGet", "Links", name)}
	}
	for _, at := range places {
		if info, err := os.Stat(at); err == nil && info.Mode().IsRegular() && filepath.IsAbs(at) {
			return at
		}
	}
	at, err := exec.LookPath(name)
	if err != nil || !filepath.IsAbs(at) {
		return ""
	}
	return at
}

// claudeStamp changes when the program does, or this client.
func claudeStamp(path string) string {
	real, err := filepath.EvalSymlinks(path)
	if err != nil {
		return ""
	}
	info, err := os.Stat(real)
	if err != nil {
		return ""
	}
	return fmt.Sprintf("%s %d %d %s", real, info.Size(), info.ModTime().UnixNano(), strings.TrimSpace(version))
}

// claudeCommand has an environment of its own: a key or another address in this one would send the text elsewhere, or bill it elsewhere.
func claudeCommand(ctx context.Context, path string, args ...string) *exec.Cmd {
	c := exec.CommandContext(ctx, path, args...)
	c.Env = append(bareEnv(path), "DISABLE_AUTOUPDATER=1")
	alone(c)
	c.WaitDelay = 3 * time.Second
	return c
}

var signed struct {
	sync.Mutex
	stamp string
	at    time.Time
	in    bool
}

// planSignedIn: whether the program is signed in with a Claude plan, and not with a key. It's asked once a minute at most.
func planSignedIn(ctx context.Context, path string) bool {
	signed.Lock()
	defer signed.Unlock()
	stamp := claudeStamp(path)
	if signed.stamp == stamp && time.Since(signed.at) < time.Minute {
		return signed.in
	}
	asked, stop := context.WithTimeout(ctx, 10*time.Second)
	defer stop()
	var is struct {
		LoggedIn   bool
		AuthMethod string
	}
	b, err := claudeCommand(asked, path, "auth", "status", "--json").Output()
	if ctx.Err() != nil { // whoever asked has gone, so this says nothing about the plan
		return false
	}
	signed.in = err == nil && json.Unmarshal(b, &is) == nil && is.LoggedIn && is.AuthMethod == "claude.ai"
	signed.stamp, signed.at = stamp, time.Now()
	return signed.in
}

func claudeHere(ctx context.Context) ([]Model, bool) {
	path := findClaude()
	if path == "" || !planSignedIn(ctx, path) {
		return nil, false
	}
	all := []Model{}
	for _, m := range claudeModels {
		all = append(all, Model{Place: claudePlace, Name: m[0], Sees: true, Away: true})
	}
	return all, true
}

// ---------- the plan's own limit ----------

// Plan is what was used today. It's kept beside the settings, so starting again doesn't begin the day again.
type Plan struct {
	Day            string `json:"day"`
	Used           int    `json:"used"`
	Full           bool   `json:"full,omitempty"`           // the plan itself said no more today
	Pictures       int    `json:"pictures,omitempty"`       // made here today, by Draw Things
	Lent           int    `json:"lent,omitempty"`           // made here today for friends: lent.go
	Tools          int    `json:"tools,omitempty"`          // uses of MCP tools here today
	Renders        int    `json:"renders,omitempty"`        // with Blender here today
	RenderAsks     int    `json:"renderAsks,omitempty"`     // and questions about them
	RenderPictures int    `json:"renderPictures,omitempty"` // of renders, sent to Hetu today
	Stills         int    `json:"stills,omitempty"`         // pictures of cards' files, rendered with Blender
	GooglePictures int    `json:"googlePictures,omitempty"` // asked of Google from here today
	GoogleTexts    int    `json:"googleTexts,omitempty"`
	GoogleClips    int    `json:"googleClips,omitempty"`
	Chats          int    `json:"chats,omitempty"` // answers of Claude Code in cards’ chats: agent.go
	Looks          int    `json:"looks,omitempty"` // and about a board
	Shown          int    `json:"shown,omitempty"` // how often Hetu had Settings opened here: day.go
	Shut           int    `json:"shut,omitempty"`  // and it was closed with the number as it was
	ShownAt        int64  `json:"shownAt,omitempty"`
	Checked        string `json:"checked,omitempty"` // the program that was tried and had everything off
	CheckedAgent   string `json:"checkedAgent,omitempty"`
}

var planning sync.Mutex

func planFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "plan.json"), err
}

func loadPlan() (Plan, error) {
	today := time.Now().Format(time.DateOnly)
	p := Plan{Day: today}
	file, err := planFile()
	if err != nil {
		return p, err
	}
	b, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return p, nil
	}
	if err == nil {
		err = json.Unmarshal(b, &p)
	}
	if p.Day != today {
		p = Plan{Day: today, Checked: p.Checked, CheckedAgent: p.CheckedAgent}
	}
	return p, err
}

func changePlan(f func(*Plan) error) error {
	planning.Lock()
	defer planning.Unlock()
	p, err := loadPlan()
	if err != nil {
		return err
	}
	if err := f(&p); err != nil {
		return err
	}
	file, err := planFile()
	if err != nil {
		return err
	}
	b, err := json.Marshal(p)
	if err != nil {
		return err
	}
	return write(file, b)
}

func (s Settings) daily() int {
	if s.Daily == nil {
		return usualDaily
	}
	return *s.Daily
}

// count takes one answer from today's, before it starts. One that fails counts too.
func countPlan(s Settings) error {
	return changePlan(func(p *Plan) error {
		if p.Full {
			return Trouble{"Your Claude plan reached its limit, so this computer leaves it alone until tomorrow.", true}
		}
		if p.Used >= s.daily() {
			return Trouble{fmt.Sprintf("Today’s limit of %d %s from your Claude plan is reached. You can change it in the Hetu client on that computer.", s.daily(), plural(s.daily(), "answer")), true}
		}
		p.Used++
		return nil
	})
}

// ---------- a question ----------

type claudePart struct {
	Type   string         `json:"type"`
	Text   string         `json:"text,omitempty"`
	Source *claudePicture `json:"source,omitempty"`
}
type claudePicture struct {
	Type string `json:"type"`
	Kind string `json:"media_type"`
	Data string `json:"data"`
}

// forClaude makes one question of a chat: what goes before it, and its parts. A card's has one message from the person.
func forClaude(messages []message) (system string, parts []claudePart, err error) {
	bad := Trouble{"Claude Code on that computer takes one question at a time, and no conversation.", true}
	size, asked := 0, 0
	for _, m := range messages {
		text, plain := m.Content.(string)
		if m.Role == "system" && plain {
			system += text + "\n"
			size += utf8.RuneCountInString(text)
			continue
		}
		if m.Role != "user" || asked > 0 {
			return "", nil, bad
		}
		asked++
		words := text
		if !plain {
			for _, p := range m.Content.([]part) {
				if p.Text != nil {
					words += *p.Text + "\n"
					continue
				}
				kind, data, _ := strings.Cut(strings.TrimPrefix(p.ImageURL.URL, "data:"), ";base64,")
				parts = append(parts, claudePart{Type: "image", Source: &claudePicture{"base64", kind, data}})
			}
		}
		size += utf8.RuneCountInString(words)
		// Always with a line in front: text that begins with "/" would be a command to the program.
		parts = append(parts, claudePart{Type: "text", Text: "The question:\n\n" + words})
	}
	if asked == 0 {
		return "", nil, bad
	}
	if size > maxAsked {
		return "", nil, Trouble{fmt.Sprintf("That’s more than %d characters, the most that computer sends to your Claude plan at once.", maxAsked), true}
	}
	if system == "" {
		system = "Answer the question."
	}
	return system, parts, nil
}

var errNotBare = Trouble{"Claude Code on that computer didn’t start with everything but text turned off, so it was stopped. The Hetu client there may need updating.", false}

// askClaude answers one question. With only, it stops as soon as the program has said what it has, and that was nothing.
func askClaude(ctx context.Context, path, model, system string, parts []claudePart, say func(string), only bool) (done Done, err error) {
	// A folder of its own, with a name nobody can guess: empty for the program, and what it's told beside that.
	dir, err := os.MkdirTemp("", "hetu-")
	if err != nil {
		return done, err
	}
	defer os.RemoveAll(dir)
	work, file := filepath.Join(dir, "empty"), filepath.Join(dir, "system.txt")
	if err := os.Mkdir(work, 0o700); err != nil {
		return done, err
	}
	if err := os.WriteFile(file, []byte(system), 0o600); err != nil {
		return done, err
	}
	question, err := json.Marshal(map[string]any{"type": "user", "message": map[string]any{"role": "user", "content": parts}})
	if err != nil {
		return done, err
	}
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	c := claudeCommand(ctx, path, append(slices.Clone(claudeOnly), "--system-prompt-file", file, "--model", model)...)
	c.Dir = work
	c.Stdin = strings.NewReader(string(question) + "\n")
	out, err := c.StdoutPipe()
	if err != nil {
		return done, err
	}
	release, err := startAlone(c)
	if err != nil {
		return done, Trouble{"Claude Code didn’t start on that computer.", true}
	}
	defer func() { stop(); _, _ = io.Copy(io.Discard, out); _ = c.Wait(); release() }()

	bare, over, begun := false, false, false
	lines := bufio.NewScanner(out)
	lines.Buffer(nil, maxLine)
	for lines.Scan() {
		var d struct {
			Type, Subtype  string
			Tools          *[]json.RawMessage
			Servers        *[]json.RawMessage `json:"mcp_servers"`
			KeySource      string             `json:"apiKeySource"`
			PermissionMode string
			Event          struct {
				Type  string
				Block struct{ Type string } `json:"content_block"`
				Delta struct{ Type, Text string }
			}
			Limit struct {
				Status string
				Extra  bool `json:"isUsingOverage"`
			} `json:"rate_limit_info"`
			IsError bool `json:"is_error"`
			Result  string
			Stop    string `json:"stop_reason"`
			Usage   struct {
				In    int `json:"input_tokens"`
				Made  int `json:"cache_creation_input_tokens"`
				Read  int `json:"cache_read_input_tokens"`
				Wrote int `json:"output_tokens"`
			}
		}
		if json.Unmarshal(lines.Bytes(), &d) != nil {
			continue
		}
		if d.Type == "system" && d.Subtype == "init" {
			bare = d.Tools != nil && len(*d.Tools) == 0 && d.Servers != nil && len(*d.Servers) == 0 && d.KeySource == "none" && d.PermissionMode == "dontAsk"
			if !bare {
				return done, errNotBare
			}
			if only {
				return done, nil
			}
			continue
		}
		if !bare && d.Type != "system" {
			return done, errNotBare
		}
		switch d.Type {
		case "stream_event":
			if t := d.Event.Block.Type; d.Event.Type == "content_block_start" && t != "text" && t != "thinking" && t != "redacted_thinking" {
				return done, errNotBare // a tool, though it has none
			}
			if d.Event.Type == "content_block_start" && !begun {
				begun = true
				say("") // as in model.go
			}
			if d.Event.Delta.Type == "text_delta" {
				say(d.Event.Delta.Text)
			}
		case "rate_limit_event":
			// Extra usage costs money beyond the plan, which nobody agreed to here.
			if d.Limit.Status == "rejected" || d.Limit.Extra {
				if err := changePlan(func(p *Plan) error { p.Full = true; return nil }); err != nil {
					return done, err
				}
				if d.Limit.Status == "rejected" {
					return done, Trouble{"Your Claude plan reached its limit, so this computer leaves it alone until tomorrow.", false}
				}
			}
		case "user": // the program goes on by itself after an answer that was cut off, which would use the plan several times over
			done.Cut = true
			return done, nil
		case "result":
			over = true
			done.Tokens = Tokens{d.Usage.In + d.Usage.Made + d.Usage.Read, d.Usage.Wrote}
			done.Cut = d.Stop == "max_tokens"
			if d.IsError || d.Subtype != "success" {
				return done, Trouble{"Claude Code couldn’t answer: " + short(d.Result), false}
			}
			if d.Stop == "refusal" {
				return done, Trouble{"Claude didn’t want to answer that.", false}
			}
		}
	}
	if !over {
		return done, Trouble{"Claude Code stopped partway.", false}
	}
	return done, nil
}

// runClaude is one job for a model that was shared from here.
func runClaude(ctx context.Context, s Settings, name string, request json.RawMessage, say func(string)) (done Done, err error) {
	i := slices.IndexFunc(claudeModels, func(m [2]string) bool { return m[0] == name })
	if i < 0 {
		return done, Trouble{"That model isn’t there any more.", true}
	}
	messages, _, err := cleaned(request)
	if err != nil {
		return done, err
	}
	system, parts, err := forClaude(messages)
	if err != nil {
		return done, err
	}
	path := findClaude()
	if path == "" {
		return done, Trouble{"Claude Code isn’t installed on that computer any more.", true}
	}
	if !planSignedIn(ctx, path) {
		return done, Trouble{"Claude Code isn’t signed in with a Claude plan on that computer. Open it there and sign in.", true}
	}
	if err := countPlan(s); err != nil {
		return done, err
	}
	// What the program says about itself comes only after it has the question. So a new one is tried with nothing of anyone's first.
	stamp := claudeStamp(path)
	if p, err := loadPlan(); err != nil {
		return done, err
	} else if stamp == "" || p.Checked != stamp {
		ctx, stop := context.WithTimeout(ctx, time.Minute)
		defer stop()
		if _, err := askClaude(ctx, path, "haiku", "Answer with OK.", []claudePart{{Type: "text", Text: "Say OK."}}, func(string) {}, true); err != nil {
			return done, err
		}
		if err := changePlan(func(p *Plan) error { p.Checked = stamp; return nil }); err != nil {
			return done, err
		}
	}
	return askClaude(ctx, path, claudeModels[i][1], system, parts, say, false)
}
