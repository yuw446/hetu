package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Claude Code that works on one card, or looks at one board, for a person's own Hetu. Unlike the models in claude.go it has tools: a few of
// Hetu's own, for that one job, and none of this computer's. It can't read a file, run a command or open an address here.
//
// Hetu can't be trusted to keep it to that. So how the program is started, the address its tools are at, their names, and how often, how long
// and how many at once are all fixed here, and what the program says it has is checked before anything else is taken from it.

const (
	kindAgent = "agent"

	// What was tried with everything off. An older one may read settings or files that this one doesn't.
	oldestClaude = "2.1.358"

	keepChats   = 30 * 24 * time.Hour
	maxHowTo    = 8_000 // characters
	maxFromCard = 100_000
	maxReply    = 40_000  // of one answer
	maxReplies  = 200_000 // and of all that was said on the way to it
	agentServer = "hetu"
)

// agentRule is what one kind of run may do, whatever Hetu says.
type agentRule struct {
	tools  []string
	most   int // at once
	long   time.Duration
	turns  int
	daily  int
	keeps  bool // the conversation is saved, to go on with it
	plural string
}

var agentRules = map[string]agentRule{
	"card": {[]string{"card_read", "card_suggest", "card_test"}, 2, 10 * time.Minute, 30, 100, true, "chats"},
	"look": {[]string{"xray_board", "xray_card", "xray_parts", "xray_show"}, 1, 3 * time.Minute, 15, 40, false, "looks"},
}

// These are shorter in a test.
var (
	agentLook  = 20 * time.Second // how often to ask Hetu whether it still waits for the answer
	agentTick  = time.Second
	agentAlone = time.Minute // without Hetu for this long, it's stopped
)

// Agent is what someone at this computer allowed.
type Agent struct {
	Models []string `json:"models,omitempty"` // by their ids
	Chats  *int     `json:"chats,omitempty"`  // answers a day in cards' chats; nil is the usual number
	Looks  *int     `json:"looks,omitempty"`  // and about a board

	Account *Account `json:"account,omitempty"` // the only one that answers for Work: work.go
}

type agentModel struct{ ID, Name, Model string }

var agentModels = []agentModel{{"claude-sonnet", "Claude Sonnet", "sonnet"}, {"claude-opus", "Claude Opus", "opus"}, {"claude-haiku", "Claude Haiku", "haiku"}}

// agentOf is the model Hetu names, if it's switched on here.
func (s Settings) agentOf(id string) (agentModel, bool) {
	i := slices.IndexFunc(agentModels, func(m agentModel) bool { return m.ID == id })
	if i < 0 || s.Token == "" || s.Agent == nil || !slices.Contains(s.May, kindAgent) || !slices.Contains(s.Agent.Models, id) {
		return agentModel{}, false
	}
	return agentModels[i], true
}

func (s Settings) agents() bool {
	return slices.ContainsFunc(agentModels, func(m agentModel) bool { _, on := s.agentOf(m.ID); return on })
}

func (s Settings) agentDaily(kind string) int {
	n := (*int)(nil)
	if s.Agent != nil {
		if n = s.Agent.Chats; kind == "look" {
			n = s.Agent.Looks
		}
	}
	return orUsual(n, agentRules[kind].daily)
}

func (p *Plan) agent(kind string) *int {
	if kind == "look" {
		return &p.Looks
	}
	return &p.Chats
}

// What it lacks, in one word for Hetu. A person has to do something about each of these, so no message is started until then.
const (
	needsProgram = "missing"
	needsSignIn  = "signin"
	needsNewer   = "old"
	needsDay     = "limit" // the day's answers, or the plan's
)

var checked struct {
	sync.Mutex
	stamp, version string
	at             time.Time
}

// versionOf asks the program for its number, once for each program. One that gave none is asked again after a minute, as every offer waits for this.
func versionOf(ctx context.Context, path string) string {
	checked.Lock()
	defer checked.Unlock()
	stamp := claudeStamp(path)
	if checked.stamp == stamp && (checked.version != "" || time.Since(checked.at) < time.Minute) {
		return checked.version
	}
	asked, stop := context.WithTimeout(ctx, 10*time.Second)
	defer stop()
	b, err := claudeCommand(asked, path, "--version").Output()
	if ctx.Err() != nil { // whoever asked has gone, so this says nothing about the program
		return ""
	}
	first := ""
	if err == nil {
		first, _, _ = strings.Cut(strings.TrimSpace(string(b)), " ")
	}
	checked.stamp, checked.version, checked.at = stamp, first, time.Now()
	return first
}

// agentNeeds is why Claude Code can't answer here, or "". A number that can't be read isn't one of the reasons: it's looked at again when it starts.
func agentNeeds(ctx context.Context, path string) string {
	switch {
	case path == "":
		return needsProgram
	case later(oldestClaude, versionOf(ctx, path)):
		return needsNewer
	case !planSignedIn(ctx, path):
		return needsSignIn
	}
	return ""
}

// agentHelp says it at this computer, with what to type.
func agentHelp(needs, path string) string { return agentHelpOn(runtime.GOOS, needs, path) }

func agentHelpOn(system, needs, path string) string {
	if system == "windows" {
		return agentHelpWindows(needs, path)
	}
	if home, err := os.UserHomeDir(); err == nil && strings.HasPrefix(path, home+string(filepath.Separator)) {
		path = "~" + strings.TrimPrefix(path, home)
	}
	switch needs {
	case needsProgram:
		return "Claude Code isn’t installed here. The Claude app doesn’t count: this needs the program for the terminal. Open a terminal and run:\n\ncurl -fsSL https://claude.ai/install.sh | bash\n\nThen sign in:\n\n~/.local/bin/claude auth login"
	case needsNewer:
		return "Claude Code is too old for this: it has to be " + oldestClaude + " or newer. Open a terminal and run:\n\n" + path + " update"
	}
	return "Claude Code is installed, but not signed in with a Claude plan. Open a terminal and run:\n\n" + path + " auth login"
}

// agentHelpWindows has lines for PowerShell. One with a path begins with “&”, or PowerShell only repeats it.
func agentHelpWindows(needs, path string) string {
	usual := `$env:USERPROFILE\.local\bin\claude.exe`
	at := usual
	if home, err := os.UserHomeDir(); err == nil && path != "" && !strings.EqualFold(path, filepath.Join(home, ".local", "bin", "claude.exe")) {
		at = path
	}
	switch needs {
	case needsProgram:
		return "Claude Code isn’t installed here. The Claude app doesn’t count: this needs the program for the terminal. Open PowerShell and run:\n\nirm https://claude.ai/install.ps1 | iex\n\nThen sign in:\n\n& \"" + usual + "\" auth login"
	case needsNewer:
		return "Claude Code is too old for this: it has to be " + oldestClaude + " or newer. Open PowerShell and run:\n\n& \"" + at + "\" update"
	}
	return "Claude Code is installed, but not signed in with a Claude plan. Open PowerShell and run:\n\n& \"" + at + "\" auth login"
}

// agentTrouble says it in the chat, for a message that was on its way already.
var agentTrouble = map[string]Trouble{
	needsProgram: {"Claude Code isn’t installed on that computer any more.", true},
	needsNewer:   {"Claude Code on that computer is too old for this. Update it there: open a terminal and run “claude update”.", true},
	needsAccount: {"Claude Code on that computer isn’t signed in with the account you chose for Work. Sign in with that one, or choose the other in the Hetu app’s Settings there, under AI.", true},
	needsSignIn:  {"Claude Code isn’t signed in with a Claude plan on that computer. Open it there and sign in.", true},
}

func offersOfAgent(ctx context.Context, s Settings, opens bool) (offers []Offer) {
	if !s.agents() {
		return nil
	}
	needs := s.needs(ctx, findClaude())
	p, err := loadPlan()
	if needs == "" && (err != nil || p.Full || p.Chats >= s.agentDaily("card") && p.Looks >= s.agentDaily("look")) {
		needs = needsDay
	}
	day := (*Day)(nil)
	if err == nil {
		day = dayOf(s, p, opens)
	}
	for _, m := range agentModels {
		if _, on := s.agentOf(m.ID); on {
			offers = append(offers, Offer{Engine: kindAgent, ID: m.ID, Name: m.Name, On: needs == "", Needs: needs, Away: true, Plan: true, Day: day, Alone: true})
		}
	}
	return offers
}

// ---------- a job ----------

type agentAsk struct {
	For    string `json:"for"`
	Chat   string `json:"chat"`
	Fresh  bool   `json:"fresh"`
	Sum    bool   `json:"sum"` // sum the conversation up first, if it's long enough
	System string `json:"system"`
	Words  string `json:"words"`
	Pass   string `json:"pass"`
}

var (
	aChat = regexp.MustCompile(`^[0-9a-f]{32}$`)
	aPass = regexp.MustCompile(`^hetu_run_[A-Za-z0-9_-]{43}$`)
	aJob  = regexp.MustCompile(`^[0-9a-f]{24}$`)
)

func agentAskOf(j *job) (q agentAsk, rule agentRule, err error) {
	bad := Trouble{"Hetu asked for something the client on that computer doesn’t know. It may need updating.", true}
	if json.Unmarshal(j.request, &q) != nil || !aJob.MatchString(j.id) || !aPass.MatchString(q.Pass) {
		return q, rule, bad
	}
	rule, ok := agentRules[q.For]
	if !ok || rule.keeps != aChat.MatchString(q.Chat) || !rule.keeps && q.Chat != "" || strings.TrimSpace(q.Words) == "" {
		return q, rule, bad
	}
	if utf8.RuneCountInString(q.System) > maxHowTo || utf8.RuneCountInString(q.Words) > maxFromCard {
		return q, rule, Trouble{"That’s more than that computer sends to your Claude plan at once.", true}
	}
	return q, rule, nil
}

// agents is what runs now.
type agents struct {
	mu    sync.Mutex
	at    map[string]int  // by kind
	freed chan struct{}   // closed when one ends
	chats map[string]bool // whose conversation is in use
	stops map[*job]context.CancelCauseFunc
}

// begin waits for a turn: so many at once, and one at a time for each conversation.
func (a *agents) begin(ctx context.Context, j *job, q agentAsk, rule agentRule, stop context.CancelCauseFunc) (end func(), err error) {
	late := time.NewTimer(maxQueued)
	defer late.Stop()
	for {
		a.mu.Lock()
		if a.at == nil {
			a.at, a.chats, a.stops, a.freed = map[string]int{}, map[string]bool{}, map[*job]context.CancelCauseFunc{}, make(chan struct{})
		}
		if a.at[q.For] < rule.most && !a.chats[q.Chat] {
			a.at[q.For]++
			if q.Chat != "" {
				a.chats[q.Chat] = true
			}
			a.stops[j] = stop
			a.mu.Unlock()
			return func() {
				a.mu.Lock()
				defer a.mu.Unlock()
				a.at[q.For]--
				delete(a.chats, q.Chat)
				delete(a.stops, j)
				close(a.freed)
				a.freed = make(chan struct{})
			}, nil
		}
		freed := a.freed
		a.mu.Unlock()
		select {
		case <-freed:
		case <-late.C:
			return nil, Trouble{"Claude Code on that computer is busy with other cards.", true}
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

// halt stops those that which names, or all.
func (a *agents) halt(why error, which func(*job) bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for j, stop := range a.stops {
		if which == nil || which(j) {
			stop(why)
		}
	}
}

func (c *client) showAgents() {
	c.agents.mu.Lock()
	n := c.agents.at["card"] + c.agents.at["look"]
	c.agents.mu.Unlock()
	c.change(func(s *State) { s.Agents = n })
}

// takeAgent is take, for these. They have a line of their own, beside the models here.
func (c *client) takeAgent(j *job) {
	c.mu.Lock()
	if c.jobs[j.id] != nil {
		c.mu.Unlock()
		return
	}
	full := len(c.jobs) >= maxJobs
	j.ctx, j.stop = context.WithCancelCause(c.ctx)
	ctx, enough := context.WithCancelCause(j.ctx)
	c.jobs[j.id] = j
	c.mu.Unlock()
	if full {
		enough(nil)
		c.say(j, said{Error: fmt.Sprintf("This computer has %d things to do already.", maxJobs), Offline: true})
		return
	}
	c.say(j, said{Took: true})
	c.busy.Go(func() {
		defer enough(nil)
		done, err := c.doAgent(ctx, enough, j)
		if j.ctx.Err() != nil { // stopped from Hetu, or it doesn't know the job
			return
		}
		var why Trouble
		if ctx.Err() != nil && errors.As(context.Cause(ctx), &why) {
			err = why
		}
		if err == nil {
			c.say(j, done)
			return
		}
		if !errors.As(err, &why) {
			c.log("Something went wrong with Claude Code: %v", err)
			why = Trouble{"Something went wrong in the Hetu client.", false}
		}
		c.say(j, said{Error: why.Text, Offline: why.Offline, Needs: needsOf(err)})
	})
}

var errAgentOff = Trouble{"Claude Code for cards’ chats is off on that computer.", true}

func (c *client) doAgent(ctx context.Context, enough context.CancelCauseFunc, j *job) (said, error) {
	none := said{}
	q, rule, err := agentAskOf(j)
	if err != nil {
		return none, err
	}
	end, err := c.agents.begin(ctx, j, q, rule, enough)
	if err != nil {
		return none, err
	}
	c.showAgents()
	defer func() { end(); c.showAgents() }()

	s, err := load()
	if err != nil {
		return none, Trouble{"The Hetu client on that computer can’t read its settings.", true}
	}
	model, on := s.agentOf(j.what)
	if !on {
		return none, errAgentOff
	}
	path := findClaude()
	if needs := s.needs(ctx, path); needs != "" {
		go c.offer(false) // so that Hetu says what to do about it, and waits
		return none, agentTrouble[needs]
	}
	if rule.keeps {
		if q.Fresh {
			if err := dropChats(q.Chat); err != nil {
				return none, err
			}
		} else if !chatHere(q.Chat) {
			return said{Lost: true}, nil
		}
	}
	// It may have waited here, or this computer slept, while Hetu gave it up or gave it to a new try.
	if err := c.stillMine(ctx, j); err != nil {
		if errors.Is(err, errOver) {
			c.drop(j.id)
			return none, err
		}
		return none, Trouble{"Hetu couldn’t be reached to begin.", true}
	}
	if err := changePlan(func(p *Plan) error {
		n := p.agent(q.For)
		switch most := s.agentDaily(q.For); {
		case p.Full:
			return overForToday{Trouble{"Your Claude plan reached its limit, so this computer leaves it alone until tomorrow.", true}}
		case *n >= most:
			return overForToday{Trouble{fmt.Sprintf("Today’s limit of %d %s with Claude Code is reached. You can change it in the Hetu client on that computer.", most, plural(most, "answer")), true}}
		}
		*n++
		return nil
	}); err != nil {
		go c.offer(false) // Hetu didn't know how the day stands
		return none, err
	}
	go c.offer(false) // which says how many are left

	ctx, stop := context.WithTimeoutCause(ctx, rule.long, Trouble{"It took too long, so that computer stopped it.", false})
	defer stop()
	run := agentRun{c: c, s: s, path: path, model: model.Model, rule: rule, q: q, sums: &agentSums{say: func(s said) { c.say(j, s) }}, at: c.to.Hetu + "/desk/client/live/agent/" + j.id, say: func(text string, fresh bool) {
		for r := []rune(text); len(r) > 0 && ctx.Err() == nil; r = r[min(len(r), maxPiece):] {
			c.say(j, said{Text: string(r[:min(len(r), maxPiece)]), New: fresh})
			fresh = false
		}
	}}
	if err := run.tried(ctx); err != nil {
		return none, err
	}
	if rule.keeps {
		if err := noteChat(q.Chat); err != nil { // before there is anything to delete
			return none, err
		}
	}
	over := make(chan struct{})
	var watching sync.WaitGroup
	watching.Go(func() { c.watchAgent(j, enough, over) })
	done, err := run.start(ctx, false)
	close(over)
	watching.Wait()
	if now, e := load(); rule.keeps && e == nil && !now.agents() { // switched off meanwhile, when what there was is deleted
		err = errors.Join(err, dropChats(q.Chat))
	}
	last := said{Done: true, Tokens: &done.Tokens, Cut: done.Cut}
	if rule.keeps {
		last.Held = run.sums.held
	}
	return last, err
}

var errOver = errors.New("Hetu doesn't wait for this any more")

// stillMine asks Hetu whether this very try is still the one it waits for.
func (c *client) stillMine(ctx context.Context, j *job) error {
	ctx, stop := context.WithTimeout(ctx, 15*time.Second)
	defer stop()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, c.to.Hetu+"/desk/client/live/agent/"+j.id, nil)
	if err != nil {
		return err
	}
	r.Header.Set("authorization", "Bearer "+c.to.Token)
	a, err := hetuWeb.Do(r)
	if err != nil {
		return err
	}
	defer a.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(a.Body, 1<<16))
	switch {
	case a.StatusCode == http.StatusOK:
		return nil
	case a.StatusCode == http.StatusUnauthorized:
		c.end(errRemoved)
		return errOver
	case a.StatusCode == http.StatusNotFound:
		return errOver
	}
	return fmt.Errorf("Hetu answered %d", a.StatusCode)
}

// watchAgent stops a run that Hetu gave up, and one that can't reach Hetu. It asks at once when this computer wakes: the clock on the wall went
// on while it slept, and the ticks didn't.
func (c *client) watchAgent(j *job, stop context.CancelCauseFunc, over <-chan struct{}) {
	wall := func() time.Time { return time.Now().Round(0) }
	good, asked, was := wall(), wall(), wall()
	for {
		select {
		case <-over:
			return
		case <-time.After(agentTick):
		}
		now := wall()
		woke := now.Sub(was) > agentTick+5*time.Second || now.Before(was)
		if was = now; !woke && now.Sub(asked) < agentLook {
			continue
		}
		err := c.stillMine(c.ctx, j)
		if asked = wall(); err == nil {
			good = asked
			continue
		}
		if errors.Is(err, errOver) {
			c.drop(j.id)
			return
		}
		if gone := asked.Sub(good); gone >= agentAlone || gone < 0 {
			stop(Trouble{"That computer couldn’t reach Hetu, so it stopped.", false})
			return
		}
		if woke {
			asked = time.Time{} // the network takes a moment after sleep: again at the next tick
		}
	}
}

// ---------- the program ----------

// agentOnly is claudeOnly for one with tools. "--safe-mode" would drop the server they come from, so its part is done by the others.
var agentOnly = []string{"-p", "--restricted", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--no-chrome",
	"--permission-mode", "dontAsk", "--permission-prompts", "none",
	"--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"}

var errMoreTools = Trouble{"Claude Code on that computer didn’t start with only this card’s tools, so it was stopped. The Hetu client there may need updating.", false}

type agentRun struct {
	c           *client
	s           Settings
	path, model string
	rule        agentRule
	q           agentAsk
	at          string
	say         func(text string, fresh bool)
	sums        *agentSums
}

// tried starts a version of the program that's new here once, with a fixed line and no pass: what it says about itself comes only after a question.
func (r agentRun) tried(ctx context.Context) error {
	stamp := claudeStamp(r.path)
	p, err := loadPlan()
	if err != nil || stamp != "" && p.CheckedAgent == stamp {
		return err
	}
	ctx, stop := context.WithTimeout(ctx, time.Minute)
	defer stop()
	r.sums = &agentSums{}
	r.model, r.rule, r.q = "haiku", agentRule{turns: 1}, agentAsk{System: "Answer with OK.", Words: "Say OK."}
	if _, err := r.start(ctx, true); err != nil {
		return err
	}
	return changePlan(func(p *Plan) error { p.CheckedAgent = stamp; return nil })
}

// agentLine is what is read of a line the program writes.
type agentLine struct {
	Type, Subtype  string
	Session        string `json:"session_id"`
	Version        string `json:"claude_code_version"`
	Tools          *[]string
	Servers        *[]struct{ Name, Status string } `json:"mcp_servers"`
	Skills         []json.RawMessage
	Commands       []json.RawMessage `json:"slash_commands"`
	Plugins        []struct{ Path string }
	KeySource      string `json:"apiKeySource"`
	PermissionMode string
	Synthetic      bool `json:"isSynthetic"`
	agentSummed
	Event struct {
		Type    string
		Message struct{ Usage agentTokens }
		Block   struct{ Type, Name string } `json:"content_block"`
		Delta   struct {
			Type, Text string
			Stop       string `json:"stop_reason"`
		}
	}
	Limit struct {
		Status string
		Extra  bool `json:"isUsingOverage"`
	} `json:"rate_limit_info"`
	IsError bool `json:"is_error"`
	Result  string
	Stop    string `json:"stop_reason"`
	Usage   agentTokens
}

func (r agentRun) names() (all []string) {
	for _, t := range r.rule.tools {
		all = append(all, "mcp__"+agentServer+"__"+t)
	}
	return all
}

// ours looks at what the program says it has: these tools at most, from this one server, and nothing of the person's own.
func (r agentRun) ours(d agentLine) error {
	if v := numbers(d.Version); v == nil || later(oldestClaude, d.Version) {
		return agentTrouble[needsNewer]
	}
	if d.Tools == nil || d.Servers == nil || d.KeySource != "none" || d.PermissionMode != "dontAsk" || len(d.Skills) > 0 || len(d.Commands) > 0 {
		return errMoreTools
	}
	for _, p := range d.Plugins {
		if p.Path != "builtin" {
			return errMoreTools
		}
	}
	names := r.names()
	for _, t := range *d.Tools {
		if !slices.Contains(names, t) {
			return errMoreTools
		}
	}
	if len(names) == 0 {
		if len(*d.Servers) > 0 {
			return errMoreTools
		}
		return nil
	}
	if len(*d.Servers) != 1 || (*d.Servers)[0].Name != agentServer {
		return errMoreTools
	}
	if (*d.Servers)[0].Status != "connected" || len(*d.Tools) == 0 {
		return Trouble{"Claude Code couldn’t reach this card’s tools in Hetu.", false}
	}
	if r.rule.keeps && d.Session != sessionOf(r.q.Chat) {
		return errMoreTools
	}
	return nil
}

func (r agentRun) start(ctx context.Context, only bool) (done Done, err error) {
	work, err := emptyDir()
	if err != nil {
		return done, err
	}
	dir, err := os.MkdirTemp("", "hetu-") // for this run, and only readable by this person
	if err != nil {
		return done, err
	}
	defer os.RemoveAll(dir)
	system, tools := filepath.Join(dir, "system.txt"), filepath.Join(dir, "tools.json")
	servers := map[string]any{}
	if names := r.names(); len(names) > 0 {
		servers[agentServer] = map[string]any{"type": "http", "url": r.at, "headers": map[string]string{"Authorization": "Bearer " + r.q.Pass}}
	}
	from, err := json.Marshal(map[string]any{"mcpServers": servers})
	if err != nil {
		return done, err
	}
	words := r.q.System
	if strings.TrimSpace(words) == "" {
		words = "Answer the message."
	}
	if err := errors.Join(os.WriteFile(system, []byte(words), 0o600), os.WriteFile(tools, from, 0o600)); err != nil {
		return done, err
	}
	// Always with a line in front: text that begins with "/" would be a command to the program, which "--disable-slash-commands" doesn't end.
	question, err := json.Marshal(map[string]any{"type": "user", "message": map[string]any{"role": "user", "content": []claudePart{{Type: "text", Text: "From Hetu:\n\n" + r.q.Words}}}})
	if err != nil {
		return done, err
	}
	args := append(slices.Clone(agentOnly), "--mcp-config", tools, "--system-prompt-file", system, "--model", r.model)
	if names := r.names(); len(names) > 0 {
		args = append(args, "--allowedTools", strings.Join(names, ","))
	}
	switch {
	case !r.rule.keeps:
		args = append(args, "--no-session-persistence")
	case r.q.Fresh:
		args = append(args, "--session-id", sessionOf(r.q.Chat))
	default:
		args = append(args, "--resume", sessionOf(r.q.Chat))
		if r.q.Sum {
			args = append(args, "--autocompact", sumsFrom)
		}
	}
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	c := claudeCommand(ctx, r.path, args...)
	c.Dir = work
	c.Stdin = strings.NewReader(string(question) + "\n")
	out, err := c.StdoutPipe()
	if err != nil {
		return done, err
	}
	if err := r.s.rightAccount(ctx, r.path); err != nil {
		if r.c != nil {
			go r.c.offer(false)
		}
		return done, err
	}
	release, err := startAlone(c)
	if err != nil {
		return done, Trouble{"Claude Code didn’t start on that computer.", true}
	}
	defer func() { stop(); _, _ = io.Copy(io.Discard, out); _ = c.Wait(); release() }()

	ours, limits, over, fresh := false, false, false, false
	turns, size, all := 0, 0, 0
	inText, open, ending, joins := false, false, "", false // whether the last thing it wrote was text, and is still open, how that message ended, and whether the next goes on in the middle of it
	lines := bufio.NewScanner(out)
	lines.Buffer(nil, maxLine)
	for lines.Scan() {
		var d agentLine
		if json.Unmarshal(lines.Bytes(), &d) != nil {
			continue
		}
		if d.Type == "system" && d.Subtype == "init" {
			_ = os.Remove(tools) // it has read the pass
			if err := r.ours(d); err != nil {
				return done, err
			}
			if ours = true; only {
				return done, nil
			}
			continue
		}
		if !ours {
			if d.Type == "result" && d.IsError {
				return done, Trouble{"Claude Code couldn’t begin on that computer.", false}
			}
			if d.Type != "system" {
				return done, errMoreTools
			}
			continue
		}
		switch d.Type {
		case "system":
			r.sums.hear(d)
		case "stream_event":
			switch d.Event.Type {
			case "message_start":
				r.sums.takes(d.Event.Message.Usage)
				if turns++; turns > r.rule.turns {
					return done, Trouble{fmt.Sprintf("It went back and forth %d times without an end, so that computer stopped it.", r.rule.turns), false}
				}
				if turns > 1 && !limits { // each turn uses the plan, and whether that costs extra has to be known by now
					return done, Trouble{"Claude Code didn’t say how much of your plan is left, so that computer stopped before using more of it.", false}
				}
				if ending = ""; !joins {
					fresh, size = true, 0
				}
				inText, open, joins = false, false, false
			case "message_delta":
				ending = d.Event.Delta.Stop
			case "content_block_start":
				inText = d.Event.Block.Type == "text"
				open = inText
				if t := d.Event.Block.Type; t != "text" && t != "thinking" && t != "redacted_thinking" && !(t == "tool_use" && slices.Contains(r.names(), d.Event.Block.Name)) {
					return done, errMoreTools
				}
			case "content_block_stop":
				open = false
			case "content_block_delta":
				if d.Event.Delta.Type != "text_delta" || d.Event.Delta.Text == "" {
					continue
				}
				n := utf8.RuneCountInString(d.Event.Delta.Text)
				if size, all = size+n, all+n; size > maxReply || all > maxReplies {
					return done, Trouble{"The answer got too long, so that computer stopped it.", false}
				}
				r.say(d.Event.Delta.Text, fresh)
				fresh = false
			}
		case "rate_limit_event":
			if limits = d.Limit.Status != ""; d.Limit.Status == "rejected" || d.Limit.Extra {
				// Extra usage costs money beyond the plan, and the next turn would go on with it.
				if err := changePlan(func(p *Plan) error { p.Full = true; return nil }); err != nil {
					return done, err
				}
				go r.c.offer(false)
				return done, Trouble{"Your Claude plan reached its limit, so this computer leaves it alone until tomorrow.", false}
			}
		case "user":
			// The program goes on by itself when it summed up a conversation that got too long, when an answer broke off, when a call of a tool couldn't be
			// read, or when a message had no words. That's a part of the same run, and its turns, its time and the plan are counted as before. Ended here,
			// the last words on the way would stand as the answer, and a long conversation would end so each time it's gone on with.
			if d.Synthetic {
				joins = open || inText && ending == "max_tokens"
			}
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

// emptyDir is where the program runs, always the same, because it looks for a saved conversation by its folder. Nothing may be in it.
func emptyDir() (string, error) {
	d, err := settingsDir()
	if err != nil {
		return "", err
	}
	d = filepath.Join(d, "agent", "empty")
	if err := os.MkdirAll(d, 0o700); err != nil {
		return "", err
	}
	in, err := os.ReadDir(d)
	if err == nil && len(in) > 0 {
		return "", Trouble{"The folder that has to be empty for Claude Code on that computer has something in it: " + d, true}
	}
	return d, err
}

// ---------- saved conversations ----------

// The program saves a conversation as plain text in its own folder. Which ones are this client's is noted beside the settings, so they can be deleted.

// sessionOf is the program's name for a conversation. No other session of this person has it.
func sessionOf(chat string) string {
	b := sha256.Sum256([]byte("hetu chat v1\n" + chat))
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func chatFiles(chat string) ([]string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	in, id, all := filepath.Join(home, ".claude"), sessionOf(chat), []string{}
	for _, at := range []string{filepath.Join(in, "projects", "*", id+"*"), filepath.Join(in, "*", id+"*")} { // the second for what it may note beside it
		found, err := filepath.Glob(at)
		if err != nil {
			return nil, err
		}
		all = append(all, found...)
	}
	return all, nil
}

func chatHere(chat string) bool {
	files, err := chatFiles(chat)
	return err == nil && slices.ContainsFunc(files, func(f string) bool { return strings.HasSuffix(f, ".jsonl") })
}

var chatting sync.Mutex

func chatsFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "agent", "chats.json"), err
}

// chatsNoted is each conversation, and when it was last used.
func chatsNoted() (map[string]int64, error) {
	all := map[string]int64{}
	file, err := chatsFile()
	if err != nil {
		return nil, err
	}
	b, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return all, nil
	}
	if err == nil {
		err = json.Unmarshal(b, &all)
	}
	return all, err
}

func alterChats(f func(map[string]int64) error) error {
	chatting.Lock()
	defer chatting.Unlock()
	return locked(func() error { // the commands change it too
		all, err := chatsNoted()
		if err != nil {
			return err
		}
		if err := f(all); err != nil {
			return err
		}
		file, err := chatsFile()
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
			return err
		}
		b, err := json.Marshal(all)
		if err != nil {
			return err
		}
		return write(file, b)
	})
}

func noteChat(chat string) error {
	return alterChats(func(all map[string]int64) error { all[chat] = time.Now().Unix(); return nil })
}

func deleteChat(chat string) error {
	files, err := chatFiles(chat)
	for _, f := range files {
		err = errors.Join(err, os.RemoveAll(f))
	}
	return err
}

// dropChats deletes these conversations. One that isn't here is gone already.
func dropChats(chats ...string) error {
	return alterChats(func(all map[string]int64) error {
		for _, chat := range chats {
			if err := deleteChat(chat); err != nil {
				return err
			}
			delete(all, chat)
		}
		return nil
	})
}

// dropOldChats deletes those not used for a month, and all of them once nobody has this on.
func dropOldChats(every bool) error {
	file, err := chatsFile()
	if err != nil {
		return err
	}
	if _, err := os.Stat(file); errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return alterChats(func(all map[string]int64) error {
		for chat, last := range all {
			if !every && time.Since(time.Unix(last, 0)) < keepChats {
				continue
			}
			if err := deleteChat(chat); err != nil {
				return err
			}
			delete(all, chat)
		}
		return nil
	})
}

func forgetChats() error { return dropOldChats(true) }

// keepChatsShort does that at the start and every hour.
func (c *client) keepChatsShort() {
	for c.ctx.Err() == nil {
		if s, err := load(); err == nil {
			if err := dropOldChats(!s.agents()); err != nil {
				c.log("Old chats can’t be deleted: %v", err)
			}
		}
		c.rest(time.Hour)
	}
}

// forgetThese deletes conversations that Hetu doesn't want any more, and tells it. Until it hears that, it asks again.
func (c *client) forgetThese(chats []string) {
	chats = slices.DeleteFunc(chats, func(x string) bool { return !aChat.MatchString(x) })
	if len(chats) == 0 {
		return
	}
	c.agents.halt(Trouble{"This chat was deleted.", false}, func(j *job) bool {
		q, _, err := agentAskOf(j)
		return err == nil && slices.Contains(chats, q.Chat)
	})
	for until := time.Now().Add(20 * time.Second); c.agents.uses(chats); c.rest(50 * time.Millisecond) {
		if time.Now().After(until) || c.ctx.Err() != nil {
			return // it's asked again at the next hello
		}
	}
	if err := dropChats(chats...); err != nil {
		c.log("A chat can’t be deleted: %v", err)
		return
	}
	body, _ := json.Marshal(map[string]any{"chats": chats})
	_, _ = post(c.ctx, c.to.Hetu+"/desk/client/live/agent/forgot", c.to.Token, body, &struct{}{})
}

func (a *agents) uses(chats []string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return slices.ContainsFunc(chats, func(x string) bool { return a.chats[x] })
}

// endAgents stops what isn't allowed any more, after someone changed the settings.
func (c *client) endAgents() {
	s, err := load()
	c.agents.halt(errAgentOff, func(j *job) bool { _, on := s.agentOf(j.what); return err != nil || !on })
}

// ---------- the command ----------

// setAgent: agent on|off <model>, agent off, agent chats|looks <number>, or agent alone, which says how it is.
func setAgent(ctx context.Context, s Settings, args []string) error {
	if s.Token == "" {
		return errors.New("Pair this computer first.")
	}
	if !slices.Contains(s.May, kindAgent) {
		return fmt.Errorf("Hetu has to allow this computer that first. In its Settings, press Let it… beside this computer, and then run:\n  %s renew <code>", me())
	}
	if len(args) > 0 && args[0] == "account" {
		return setAccount(ctx, s, args[1:])
	}
	a := Agent{}
	if s.Agent != nil {
		a = *s.Agent
	}
	a.Models = slices.Clone(a.Models)
	what, rest := strings.Join(args[:min(1, len(args))], ""), strings.ToLower(strings.Join(args[min(1, len(args)):], " "))
	which := slices.IndexFunc(agentModels, func(m agentModel) bool { return rest == m.ID || rest == m.Model || rest == strings.ToLower(m.Name) })
	switch what {
	case "":
		return sayAgent(s)
	case "on":
		if which < 0 {
			return errors.New("Say which one: agent on sonnet, agent on opus or agent on haiku.")
		}
		path := findClaude()
		if needs := agentNeeds(ctx, path); needs != "" {
			return errors.New(agentHelp(needs, path))
		}
		if s.rightAccount(ctx, path) != nil {
			return errors.New("Say first which Claude account is the one for Work: agent account")
		}
		if id := agentModels[which].ID; !slices.Contains(a.Models, id) {
			a.Models = append(a.Models, id)
		}
	case "off":
		if rest != "" && which < 0 {
			return errors.New("Say agent off, or agent off with sonnet, opus or haiku.")
		}
		a.Models = slices.DeleteFunc(a.Models, func(id string) bool { return rest == "" || id == agentModels[which].ID })
	case "chats", "looks":
		n, err := strconv.Atoi(rest)
		if err != nil || n < 0 || n > 500 {
			return errors.New("Give a number of answers a day, from 0 to 500.")
		}
		if what == "chats" {
			a.Chats = &n
		} else {
			a.Looks = &n
		}
	default:
		return errors.New("Say agent on or agent off with sonnet, opus or haiku, or agent chats or agent looks with a number.")
	}
	s.Agent = &a
	if err := save(s); err != nil {
		return err
	}
	if len(a.Models) == 0 {
		if err := forgetChats(); err != nil {
			return err
		}
	}
	return sayAgent(s)
}

func sayAgent(s Settings) error {
	names := []string{}
	for _, m := range agentModels {
		if _, on := s.agentOf(m.ID); on {
			names = append(names, m.Name)
		}
	}
	if len(names) == 0 {
		show("Claude Code doesn’t answer your cards’ chats. To let it:\n  %s agent on sonnet", me())
		return nil
	}
	show("Claude Code may answer in your cards’ chats with %s, %d answers a day at most, and about a board %d a day. They count against your Claude plan.", strings.Join(names, ", "), s.agentDaily("card"), s.agentDaily("look"))
	show("It gets only that card’s tools in Hetu, and none of your files. A routine that you turn on in Hetu starts it by itself at the times you set there, for your boards’ tabs, and counts as an answer in a chat. The conversations are kept here as plain text, in .claude in your home folder, for 30 days after the last message or until you delete the chat or switch this off.")
	return nil
}

// agentForFront is what a front shows of it. Where the program is missing it's shown too, and a press says how to get it.
func (s Settings) agentForFront(p Plan) any {
	type row struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		On   bool   `json:"on"`
	}
	rows := []row{}
	for _, m := range agentModels {
		_, on := s.agentOf(m.ID)
		rows = append(rows, row{m.ID, m.Name, on})
	}
	who := ""
	if s.Work && s.Agent != nil && s.Agent.Account != nil {
		who = s.Agent.Account.said()
	}
	return map[string]any{"account": who, "models": rows, "chats": s.agentDaily("card"), "looks": s.agentDaily("look"), "usedChats": p.Chats, "usedLooks": p.Looks}
}
