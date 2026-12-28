//go:build unix

package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// Both print what the real ones did or say they do: Claude Code 2.1.358 (the form in its Agent SDK 0.3.358) and Codex 0.180.0. The numbers are made up.
const usageClaude = `#!/bin/sh
d=$(dirname "$0")
if [ "$1" = auth ]; then cat "$d/status"; exit 0; fi
printf '%s\n' "$@" > "$d/args"; env > "$d/env"; ls -A > "$d/files"
read -r line; printf '%s' "$line" > "$d/asked"
echo '{"type":"system","subtype":"ui_invalidate"}'
cat "$d/says"
exec sleep 30
`
const usageCodex = `#!/bin/sh
d=$(dirname "$0")
printf '%s\n' "$@" > "$d/codex-args"; env > "$d/codex-env"
read -r a; echo '{"id":1,"result":{"userAgent":"hetu"}}'
read -r b; echo '{"method":"configWarning","params":{"summary":"x"}}'
read -r c; printf '%s\n' "$a" "$b" "$c" > "$d/codex-asked"
cat "$d/codex-says"
exec sleep 30
`
const claudeSays = `{"type":"control_response","response":{"subtype":"success","request_id":"hetu","response":{"session":{"total_cost_usd":0},"subscription_type":"max","rate_limits_available":true,"rate_limits":{"five_hour":{"utilization":62,"utilization_precise":61.6,"resets_at":"2026-12-28T21:00:00.123456+00:00"},"seven_day":{"utilization":100,"utilization_precise":99.9,"resets_at":"2027-01-01T05:00:00Z"},"seven_day_opus":null,"seven_day_sonnet":{"utilization":null,"resets_at":null},"model_scoped":[{"display_name":"Fable","utilization":8,"resets_at":null}],"extra_usage":{"is_enabled":false}},"behaviors":null}}}
`
const codexSays = `{"id":2,"result":{"rateLimits":{"limitId":"codex","limitName":null,"primary":{"usedPercent":42,"windowDurationMins":300,"resetsAt":1798482980},"secondary":{"usedPercent":7,"windowDurationMins":10080,"resetsAt":1798572380},"planType":"plus"},"rateLimitsByLimitId":{"codex":{"limitId":"codex","primary":{"usedPercent":42,"windowDurationMins":300,"resetsAt":1798482980}},"spark":{"limitId":"spark","limitName":"Spark","primary":{"usedPercent":120,"windowDurationMins":1440,"resetsAt":null}}}}}
`

func tryPlans(t *testing.T) *claudeTry {
	c := tryClaude(t)
	c.put("claude", usageClaude)
	c.put("codex", usageCodex)
	c.put("says", claudeSays)
	c.put("codex-says", codexSays)
	if at := findCodex(); at != filepath.Join(c.dir, "codex") {
		t.Skip("there is a real one here: " + at)
	}
	return c
}

func TestPlansAreRead(t *testing.T) {
	c := tryPlans(t)
	began := time.Now()
	got, _ := json.Marshal(plansHere(context.Background()))
	want := `[{"maker":"claude","name":"Claude","tier":"Max","limits":[{"name":"5 hours","used":0.616,"resets":1798491600},{"name":"Week","used":1,"resets":1798779600},{"name":"Week, Fable","used":0.08}]},` +
		`{"maker":"openai","name":"ChatGPT","tier":"Plus","limits":[{"name":"5 hours","used":0.42,"resets":1798482980},{"name":"Week","used":0.07,"resets":1798572380},{"name":"1 day, Spark","used":1}]}]`
	if string(got) != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
	if time.Since(began) > 10*time.Second {
		t.Error("it waited for the programs to end by themselves")
	}
	// Nothing that could become a question, and nothing of this computer's environment.
	if asked := c.read("asked"); !strings.Contains(asked, `"get_usage"`) || strings.Contains(asked, `"user"`) {
		t.Error("Claude Code was told", asked)
	}
	if asked := c.read("codex-asked"); strings.Contains(asked, "thread") || strings.Contains(asked, "turn") || !strings.Contains(asked, "account/rateLimits/read") {
		t.Error("Codex was told", asked)
	}
	if c.read("codex-args") != "app-server\n" || !strings.Contains(c.read("args"), "--restricted") || c.read("files") != "" {
		t.Error("started otherwise", c.read("codex-args"), c.read("args"), c.read("files"))
	}
	for _, env := range []string{"env", "codex-env"} {
		if strings.Contains(c.read(env), "sk-secret") {
			t.Error(env, "has a key in it")
		}
	}
}

func TestPlansThatArentThere(t *testing.T) {
	c := tryPlans(t)
	for _, x := range []struct{ status, claude, codex, want string }{
		{`{"loggedIn":false}`, claudeSays, `{"id":2,"error":{"code":-32600,"message":"authentication required"}}` + "\n", `[]`},
		{`{"loggedIn":true,"authMethod":"claude.ai"}`, `{"type":"control_response","response":{"subtype":"error","error":"no such request"}}` + "\n", `{"id":2,"error":{"code":-32603,"message":"offline"}}` + "\n",
			`[{"maker":"claude","name":"Claude","limits":null},{"maker":"openai","name":"ChatGPT","limits":null}]`},
		{`{"loggedIn":true,"authMethod":"claude.ai"}`, `{"type":"control_response","response":{"subtype":"success","response":{"rate_limits":"new form"}}}` + "\n", `{"id":2,"result":{"rateLimits":{}}}` + "\n",
			`[{"maker":"claude","name":"Claude","limits":null},{"maker":"openai","name":"ChatGPT","limits":null}]`},
	} {
		c.put("status", x.status)
		c.put("says", x.claude)
		c.put("codex-says", x.codex)
		signed.stamp = ""
		if got, _ := json.Marshal(plansHere(context.Background())); string(got) != x.want {
			t.Errorf("got %s, want %s", got, x.want)
		}
	}
	_ = os.Remove(filepath.Join(c.dir, "claude"))
	_ = os.Remove(filepath.Join(c.dir, "codex"))
	if got := plansHere(context.Background()); len(got) != 0 {
		t.Error("without the programs", got)
	}
}

func TestPlansAreSentOnlyWhileSwitchedOn(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	was, every := readPlans, planUseEvery
	t.Cleanup(func() { readPlans, planUseEvery = was, every })
	planUseEvery = time.Millisecond
	read := make(chan bool, 99)
	readPlans = func(context.Context) []PlanUse {
		read <- true
		return []PlanUse{{"claude", "Claude", "Max", []PlanLimit{{"Week", 0.5, 0}}}}
	}
	got := make(chan string, 99)
	h := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if r.URL.Path != "/desk/client/plans" || r.Header.Get("authorization") != "Bearer t" {
			t.Error(r.URL.Path, r.Header)
		}
		got <- string(b)
		w.WriteHeader(http.StatusNotFound) // an older Hetu: it goes on
	}))
	defer h.Close()
	s := Settings{Hetu: h.URL, Token: "t"}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancelCause(context.Background())
	c := &client{to: s, ctx: ctx, end: stop}
	c.main = c
	c.change(func(s *State) { s.State = "connected" })
	done := make(chan struct{})
	go func() { c.watchPlans(); close(done) }()
	turnTo := func(what string) {
		now, err := load()
		if err == nil {
			err = sendsPlans(now, []string{what})
		}
		if err != nil {
			t.Error(err)
		}
	}
	select {
	case <-read:
		t.Fatal("it asked before anyone switched it on")
	case x := <-got:
		t.Fatal("it sent", x)
	case <-time.After(look + look/2):
	}
	turnTo("on")
	for range 2 {
		select {
		case x := <-got:
			if x != `{"plans":[{"maker":"claude","name":"Claude","tier":"Max","limits":[{"name":"Week","used":0.5}]}]}` {
				t.Error("it sent", x)
			}
		case <-time.After(5 * look):
			t.Fatal("nothing came")
		}
	}
	turnTo("off")
	time.Sleep(4 * look)
	all := []string{}
	for len(got) > 0 {
		all = append(all, <-got)
	}
	if empty := slices.Index(all, `{"plans":[]}`); empty < 0 || empty != len(all)-1 {
		t.Error("after it was switched off, Hetu heard", all)
	}
	stop(errStopped)
	<-done
	if sendsPlans(s, []string{"maybe"}) == nil {
		t.Error("it took maybe")
	}
}
