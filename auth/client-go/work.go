package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"
)

// A computer that was paired with Work, and not with Personal, answers with one Claude account only: the one its owner chose at this computer.
// Which one that is stays here. Hetu hears "account", when another one is signed in, and never an address or a name.
//
// Hetu says once, when it pairs, that this is Work. What follows from it is held here: only Claude Code can be switched on.

const needsAccount = "account" // another account is signed in than the chosen one, or none was chosen yet

// Account is who Claude Code is signed in as.
type Account struct {
	Email   string `json:"email"`
	Org     string `json:"org"`               // its id
	OrgName string `json:"orgName,omitempty"` // for showing only
}

func (a Account) same(b Account) bool { return a.whole() && a.Email == b.Email && a.Org == b.Org }
func (a Account) whole() bool         { return a.Email != "" && a.Org != "" }

// mark is short for this account, so that a yes counts for the one that was shown.
func (a Account) mark() string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte("hetu account v1\n"+a.Email+"\n"+a.Org)))[:16]
}

func (a Account) said() string {
	if name := visible(a.OrgName); name != "" {
		return visible(a.Email) + ", at " + short(name)
	}
	return visible(a.Email)
}

var errNoAccount = errors.New("Claude Code doesn’t say which account and organization it’s signed in to, so it can’t be used for Work. Open it here, sign in with your work account, and try again.")

// accountNow asks the program, each time anew, in the folder it runs in and with what a run has around it.
func accountNow(ctx context.Context, path string) (Account, error) {
	work, err := emptyDir()
	if err != nil {
		return Account{}, err
	}
	asked, stop := context.WithTimeout(ctx, 10*time.Second)
	defer stop()
	c := claudeCommand(asked, path, "auth", "status", "--json")
	c.Dir = work
	b, err := c.Output()
	if ctx.Err() != nil {
		return Account{}, ctx.Err()
	}
	var is struct {
		LoggedIn                bool
		AuthMethod, APIProvider string
		Email, OrgID, OrgName   string
	}
	if err != nil || json.Unmarshal(b, &is) != nil || !is.LoggedIn || is.AuthMethod != "claude.ai" || is.APIProvider != "firstParty" {
		return Account{}, errNoAccount
	}
	a := Account{is.Email, is.OrgID, is.OrgName}
	if !a.whole() {
		return a, errNoAccount
	}
	return a, nil
}

// rightAccount is the last thing before a run. Without a yes from it nothing is sent.
func (s Settings) rightAccount(ctx context.Context, path string) error {
	if !s.Work {
		return nil
	}
	if s.Agent != nil && s.Agent.Account != nil {
		if now, err := accountNow(ctx, path); err == nil && s.Agent.Account.same(now) {
			return nil
		}
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return agentTrouble[needsAccount]
}

// needs is agentNeeds, and in Work whether the right account is signed in.
func (s Settings) needs(ctx context.Context, path string) string {
	n := agentNeeds(ctx, path)
	if n == "" && s.rightAccount(ctx, path) != nil {
		return needsAccount
	}
	return n
}

// onlyWork leaves of the settings what a computer paired with Work may have. It's asked at every reading, so nothing else counts there, whoever
// switched it on.
func (s Settings) onlyWork() Settings {
	if !s.Work {
		return s
	}
	may := []string{}
	if slices.Contains(s.May, kindAgent) {
		may = append(may, kindAgent)
	}
	return Settings{Hetu: s.Hetu, ID: s.ID, Name: s.Name, Token: s.Token, Next: s.Next, Work: true, May: may, Agent: s.Agent, Awake: s.Awake,
		Places: s.Places, Shared: []Shared{}, Retired: s.Retired, Retiring: s.Retiring}
}

// agentAnew is what stays of this when a computer is paired again: how many a day, but no account and nothing switched on.
func (s Settings) agentAnew() *Agent {
	if s.Agent == nil || !s.Work && s.Agent.Account == nil {
		return s.Agent
	}
	return &Agent{Chats: s.Agent.Chats, Looks: s.Agent.Looks}
}

// setAccount: "agent account" says who is signed in, "agent account --json" the same for a front, and "agent account <mark>" chooses that one for Work.
func setAccount(ctx context.Context, s Settings, args []string) error {
	if !s.Work {
		return errors.New("This computer isn’t paired with Work, so no account has to be chosen.")
	}
	path := findClaude()
	if needs := agentNeeds(ctx, path); needs != "" {
		return errors.New(agentHelp(needs, path))
	}
	now, err := accountNow(ctx, path)
	if err != nil {
		return err
	}
	chosen := s.Agent != nil && s.Agent.Account != nil && s.Agent.Account.same(now)
	switch {
	case len(args) == 1 && args[0] == "--json":
		b, err := json.Marshal(map[string]any{"who": now.said(), "mark": now.mark(), "chosen": chosen})
		if err == nil {
			fmt.Println(string(b))
		}
		return err
	case len(args) == 0 && chosen:
		show("Work uses this Claude account: %s.", now.said())
		return nil
	case len(args) == 0:
		show("Claude Code is signed in as %s. If that’s your account for work:\n  %s agent account %s\nIf it isn’t, sign in with the other one first.", now.said(), me(), now.mark())
		return nil
	case len(args) != 1 || args[0] != now.mark():
		return errors.New("Another account is signed in than the one that was shown. Look again with: agent account")
	}
	a := Agent{}
	if s.Agent != nil {
		a = *s.Agent
	}
	if a.Account != nil && !a.Account.same(now) { // what was said with the other one doesn't go on with this one
		if err := forgetChats(); err != nil {
			return err
		}
	}
	a.Account = &now
	s.Agent = &a
	if err := save(s); err != nil {
		return err
	}
	show("Work uses this Claude account from now on: %s.", now.said())
	return nil
}
