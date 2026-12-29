//go:build !windows

package main

import (
	"slices"
	"strings"
	"testing"
)

const signedAs = `{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty","email":"%","orgId":"org-%","orgName":"% Ltd"}`

func statusOf(who string) string { return strings.ReplaceAll(signedAs, "%", who) }

// inWork makes the computer of this try one that is paired with Work, with the account "work" chosen.
func inWork(t *testing.T, a *agentTry) {
	t.Helper()
	a.put("status", statusOf("work"))
	s, err := load()
	if err != nil {
		t.Fatal(err)
	}
	s.Work = true
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	if s, err = load(); err != nil {
		t.Fatal(err)
	}
	now, err := accountNow(t.Context(), findClaude())
	if err != nil {
		t.Fatal(err)
	}
	if err := setAgent(t.Context(), s, []string{"account", now.mark()}); err != nil {
		t.Fatal(err)
	}
}

// Another account is found at the run itself, though the one that was signed in a moment ago was right, and nothing is started for it.
func TestWorkAnswersWithItsAccountOnly(t *testing.T) {
	a := tryAgent(t, "ok")
	inWork(t, a)
	if text, end := a.ended(a.job(1, nil)); text != "It is blue." || !end.Done {
		t.Fatalf("%q %+v", text, end)
	}
	n := len(a.read("asked1"))
	for i, x := range []string{statusOf("home"), strings.Replace(statusOf("work"), "org-work", "org-home", 1), strings.Replace(statusOf("work"), `"orgId":"org-work",`, "", 1),
		strings.Replace(statusOf("work"), "firstParty", "bedrock", 1), strings.Replace(statusOf("work"), "claude.ai", "apiKeyHelper", 1), "no"} {
		a.put("status", x)
		if text, end := a.ended(a.job(2+i, map[string]any{"fresh": false})); text != "" || end.Done {
			t.Errorf("%s: %q %+v", x, text, end)
		}
	}
	if a.read("args2") != "" || n == 0 {
		t.Error("the program was started with another account")
	}
	a.until("Hetu hears why", func() bool { return strings.Contains(a.offer, `"needs":"`) })
	a.look(func() {
		if all := a.offer; strings.Contains(all, "org-") || strings.Contains(all, "Ltd") {
			t.Error("Hetu heard which account: " + all)
		}
		for _, s := range a.says {
			if strings.Contains(s.Error, "org-") || strings.Contains(s.Error, "Ltd") {
				t.Error(s.Error)
			}
		}
	})
	a.put("status", statusOf("work"))
	if text, _ := a.ended(a.job(20, map[string]any{"fresh": false})); text != "It is blue." {
		t.Error("the right one again: " + text)
	}
}

func TestWorkHasNothingElse(t *testing.T) {
	a := tryAgent(t, "ok")
	inWork(t, a)
	s, _ := load()
	s.May, s.Browser = slices.Clone(abilities), true
	s.Shared = []Shared{{}}
	if err := put(s); err != nil {
		t.Fatal(err)
	}
	s, _ = load()
	if !slices.Equal(s.May, []string{kindAgent}) || s.Browser || len(s.Shared) > 0 || s.Agent == nil || s.Agent.Account == nil {
		t.Fatalf("%+v", s)
	}
	if len(s.lacks()) > 0 {
		t.Error(s.lacks())
	}
	if err := pair(t.Context(), s, []string{"ABCD-EFGH", "--at", "https://other.example"}); err == nil || !strings.Contains(err.Error(), "nothing else beside it") {
		t.Error(err)
	}
}

func TestWorkAccountIsChosenHere(t *testing.T) {
	a := tryAgent(t, "ok")
	inWork(t, a)
	a.ended(a.job(1, nil))
	if !a.saved(chatA) {
		t.Fatal("no conversation to begin with")
	}
	s, _ := load()
	old := s.Agent.Account.mark()
	a.put("status", statusOf("new"))
	if err := setAgent(t.Context(), s, []string{"account", old}); err == nil {
		t.Error("a yes for another account counted")
	}
	now, _ := accountNow(t.Context(), findClaude())
	if err := setAgent(t.Context(), s, []string{"account", now.mark()}); err != nil {
		t.Fatal(err)
	}
	if a.saved(chatA) {
		t.Error("a conversation went over to another account")
	}
	// Paired with Personal later, neither the account nor what was switched on stays.
	s, _ = load()
	s.Work = false
	if g := s.agentAnew(); g.Account != nil || len(g.Models) > 0 {
		t.Errorf("%+v", g)
	}
	if err := setAgent(t.Context(), s, []string{"account"}); err == nil {
		t.Error("Personal was asked for an account")
	}
}
