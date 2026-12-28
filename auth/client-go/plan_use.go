package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"
)

// How much of someone's AI subscriptions is used, for “AI plans” in Hetu: every 10 minutes, only once someone switched that on here, and only
// to the main Hetu. Each maker's own program is asked, with the sign-in it has here. The client never sees that sign-in, no question goes to
// an AI, and nothing of the plan is used. Another maker is one more line in planMakers: neither Hetu nor the desk knows any of them by name.

// PlanUse is one subscription, and Limits is nil when its program couldn't say just now.
type PlanUse struct {
	Maker  string      `json:"maker"`
	Name   string      `json:"name"`
	Tier   string      `json:"tier,omitempty"` // what the maker calls the plan: Max, Plus
	Limits []PlanLimit `json:"limits"`
}

// PlanLimit is one of its limits: how much of it is used, 0 to 1, and when it starts again, in Unix seconds, or 0 when that isn't known.
type PlanLimit struct {
	Name   string  `json:"name"`
	Used   float64 `json:"used"`
	Resets int64   `json:"resets,omitempty"`
}

type planMaker struct {
	id, name string
	find     func() string // where its program is, or ""
	// read asks it. errNoPlan: nobody is signed in there with a plan.
	read func(ctx context.Context, path string) (tier string, limits []PlanLimit, err error)
}

var (
	planUseEvery = 10 * time.Minute
	errNoPlan    = errors.New("no plan")
	planMakers   = []planMaker{
		{"claude", "Claude", findClaude, claudePlanUse},
		{"openai", "ChatGPT", findCodex, codexPlanUse},
	}
	readPlans = plansHere // the tests put their own here
)

func plansHere(ctx context.Context) []PlanUse {
	all := []PlanUse{}
	for _, m := range planMakers {
		path := m.find()
		if path == "" {
			continue
		}
		asked, stop := context.WithTimeout(ctx, 30*time.Second)
		tier, limits, err := m.read(asked, path)
		stop()
		if errors.Is(err, errNoPlan) {
			continue
		}
		if err != nil {
			limits = nil
		}
		all = append(all, PlanUse{m.id, m.name, capital(tier), limits})
	}
	return all
}

func capital(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

// lineFrom starts a program, writes these lines to it, and gives the first line it prints that is wanted. Then the program is ended.
func lineFrom(c *exec.Cmd, lines []string, wanted func([]byte) bool) error {
	dir, err := os.MkdirTemp("", "hetu-") // empty, so it finds nothing of anyone's where it starts
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	c.Dir = dir
	in, err := c.StdinPipe()
	if err != nil {
		return err
	}
	out, err := c.StdoutPipe()
	if err != nil {
		return err
	}
	if err := c.Start(); err != nil {
		return err
	}
	defer func() { _ = in.Close(); _ = c.Cancel(); _, _ = io.Copy(io.Discard, out); _ = c.Wait() }()
	if _, err := io.WriteString(in, strings.Join(lines, "\n")+"\n"); err != nil {
		return err
	}
	from := bufio.NewScanner(out)
	from.Buffer(nil, maxLine)
	for from.Scan() {
		if wanted(from.Bytes()) {
			return nil
		}
	}
	return errors.New("it said nothing about its plan")
}

// ---------- Claude, by Claude Code ----------

type claudeWindow struct {
	Name    string   `json:"display_name"`
	Used    *float64 `json:"utilization"` // 0 to 100
	Precise *float64 `json:"utilization_precise"`
	Resets  string   `json:"resets_at"`
}

func (w *claudeWindow) limit(name string) []PlanLimit {
	if w == nil || w.Used == nil {
		return nil
	}
	used := *w.Used
	if w.Precise != nil && used < 100 { // at the limit the precise one can read just under it
		used = *w.Precise
	}
	l := PlanLimit{Name: name, Used: partOf(used)}
	if at, err := time.Parse(time.RFC3339, w.Resets); err == nil {
		l.Resets = at.Unix()
	}
	return []PlanLimit{l}
}

// partOf makes 0 to 1 of a percentage.
func partOf(percent float64) float64 {
	return math.Round(max(0, min(100, percent))*10) / 1000
}

// claudePlanUse asks what its /usage shows. That's a request to the program and not a question to Claude, so none is sent. Anthropic calls its
// form experimental: whatever doesn't fit counts as not known.
func claudePlanUse(ctx context.Context, path string) (string, []PlanLimit, error) {
	if !planSignedIn(ctx, path) {
		return "", nil, errNoPlan
	}
	var a struct {
		Type     string
		Response struct {
			Subtype  string
			Response struct {
				Tier   string `json:"subscription_type"`
				Has    bool   `json:"rate_limits_available"`
				Limits *struct {
					Hours  *claudeWindow  `json:"five_hour"`
					Week   *claudeWindow  `json:"seven_day"`
					Opus   *claudeWindow  `json:"seven_day_opus"`
					Sonnet *claudeWindow  `json:"seven_day_sonnet"`
					Models []claudeWindow `json:"model_scoped"`
				} `json:"rate_limits"`
			}
		}
	}
	bad := false
	err := lineFrom(claudeCommand(ctx, path, claudeOnly...),
		[]string{`{"type":"control_request","request_id":"hetu","request":{"subtype":"get_usage","skip_behaviors":true}}`},
		func(line []byte) bool {
			var is struct{ Type string }
			if json.Unmarshal(line, &is) != nil || is.Type != "control_response" {
				return false
			}
			bad = json.Unmarshal(line, &a) != nil
			return true
		})
	r := a.Response.Response
	switch {
	case err != nil:
		return "", nil, err
	case bad || a.Response.Subtype != "success":
		return "", nil, errors.New("it can’t say")
	case !r.Has || r.Limits == nil:
		return r.Tier, nil, errors.New("not known now")
	}
	all := slices.Concat(r.Limits.Hours.limit("5 hours"), r.Limits.Week.limit("Week"), r.Limits.Opus.limit("Week, Opus"), r.Limits.Sonnet.limit("Week, Sonnet"))
	for _, m := range r.Limits.Models {
		name := "Week, " + m.Name
		if m.Name != "" && !slices.ContainsFunc(all, func(l PlanLimit) bool { return l.Name == name }) {
			all = append(all, m.limit(name)...)
		}
	}
	return anyOf(r.Tier, all)
}

func anyOf(tier string, all []PlanLimit) (string, []PlanLimit, error) {
	if len(all) == 0 {
		return tier, nil, errors.New("not known now")
	}
	return tier, all, nil
}

// ---------- ChatGPT, by Codex ----------

func findCodex() string {
	home, _ := os.UserHomeDir()
	name := "codex"
	if runtime.GOOS == "windows" {
		name = "codex.exe"
	}
	for _, at := range []string{filepath.Join(home, ".local", "bin", name), "/opt/homebrew/bin/codex", "/usr/local/bin/codex"} {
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

type codexWindow struct {
	Used    float64 `json:"usedPercent"`
	Minutes int64   `json:"windowDurationMins"`
	Resets  int64   `json:"resetsAt"`
}
type codexLimits struct {
	ID        string `json:"limitId"`
	Name      string `json:"limitName"`
	Tier      string `json:"planType"`
	Primary   *codexWindow
	Secondary *codexWindow
}

// codexPlanUse asks Codex's app server for the account's limits. No conversation is opened, so no model, tool or MCP server starts.
func codexPlanUse(ctx context.Context, path string) (string, []PlanLimit, error) {
	c := exec.CommandContext(ctx, path, "app-server")
	c.Env = bareEnv(path)
	alone(c)
	c.WaitDelay = 3 * time.Second
	var a struct {
		ID     int
		Error  *struct{ Code int }
		Result struct {
			One codexLimits            `json:"rateLimits"`
			All map[string]codexLimits `json:"rateLimitsByLimitId"`
		}
	}
	bad := false
	err := lineFrom(c, []string{
		`{"id":1,"method":"initialize","params":{"clientInfo":{"name":"hetu","title":"Hetu","version":"1"}}}`,
		`{"method":"initialized"}`,
		`{"id":2,"method":"account/rateLimits/read"}`,
	}, func(line []byte) bool {
		var is struct{ ID any }
		if json.Unmarshal(line, &is) != nil || is.ID != 2.0 {
			return false
		}
		bad = json.Unmarshal(line, &a) != nil
		return true
	})
	switch {
	case err != nil:
		return "", nil, err
	case a.Error != nil && a.Error.Code == -32600: // signed out, or with an API key
		return "", nil, errNoPlan
	case bad || a.Error != nil:
		return "", nil, errors.New("it can’t say")
	}
	one := a.Result.One
	all := one.limits("")
	ids := []string{}
	for id := range a.Result.All {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	for _, id := range ids {
		if l := a.Result.All[id]; id != one.ID && l.Name != "" {
			all = append(all, l.limits(", "+l.Name)...)
		}
	}
	return anyOf(one.Tier, all)
}

func (l codexLimits) limits(of string) (all []PlanLimit) {
	for _, w := range []*codexWindow{l.Primary, l.Secondary} {
		if w != nil {
			all = append(all, PlanLimit{Name: long(w.Minutes) + of, Used: partOf(w.Used), Resets: w.Resets})
		}
	}
	return all
}

// long says how long a limit runs, as a name for it.
func long(minutes int64) string {
	const day = 24 * 60
	switch {
	case minutes <= 0:
		return "Limit"
	case minutes == 7*day:
		return "Week"
	case minutes >= 28*day && minutes <= 31*day:
		return "Month"
	case minutes%day == 0:
		return fmt.Sprintf("%d %s", minutes/day, plural(int(minutes/day), "day"))
	case minutes >= 60:
		return fmt.Sprintf("%d %s", (minutes+30)/60, plural(int((minutes+30)/60), "hour"))
	}
	return fmt.Sprintf("%d minutes", minutes)
}

// ---------- to Hetu ----------

// sendsPlans switches it on or off.
func sendsPlans(s Settings, args []string) error {
	if len(args) != 1 || args[0] != "on" && args[0] != "off" {
		return errors.New("Say plans on, or plans off.")
	}
	s.Plans = args[0] == "on"
	if err := save(s); err != nil {
		return err
	}
	if s.Plans {
		show("Hetu hears every 10 minutes how much of your AI plans is used, from Claude Code and Codex if they’re signed in here. Never your sign-in, and nothing you wrote.")
	} else {
		show("Hetu hears no more about your AI plans from this computer.")
	}
	return nil
}

func (c *client) plansOn() bool {
	s, err := load()
	return err == nil && s.Plans && s.Token == c.to.Token
}

// watchPlans sends them for as long as the main line is there. Once it's switched off, one empty list has Hetu forget what it heard from here.
func (c *client) watchPlans() {
	var last time.Time
	for c.ctx.Err() == nil {
		c.rest(look)
		on := c.plansOn()
		if !on && last.IsZero() {
			continue
		}
		c.mu.Lock()
		up := c.now.State == "connected"
		c.mu.Unlock()
		if !up || lights.asleep.Load() || on && !last.IsZero() && time.Since(last) < planUseEvery {
			continue
		}
		all := []PlanUse{}
		if on {
			last = time.Now()
			if all = readPlans(c.ctx); c.ctx.Err() != nil || !c.plansOn() { // it may have been switched off meanwhile
				continue
			}
		}
		body, _ := json.Marshal(map[string]any{"plans": all})
		// An older Hetu says 404. That only means: not this time.
		status, err := post(c.ctx, c.to.Hetu+"/desk/client/plans", c.to.Token, body, &struct{}{})
		if status == http.StatusUnauthorized {
			c.end(errRemoved)
		}
		if !on && (err == nil || status == http.StatusNotFound) {
			last = time.Time{}
		}
	}
}
