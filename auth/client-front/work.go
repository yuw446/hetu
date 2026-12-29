package front

import (
	"errors"
	"slices"
	"strings"
)

// A computer that is paired with Work: it has Claude Code for the chats there and nothing else, and one account answers them. The client holds that
// (../client-go/work.go). Here is what the window shows of it, and the question which account is the one for work.

// Account is who Claude Code is signed in as. The mark says yes to exactly that one.
type Account struct {
	Who, Mark string
	Chosen    bool
}

// inWork is the window's groups for such a computer.
func inWork(now State, l List, running bool, sys System) []Group {
	all := general(now, l, running, sys)
	rows := []Row{}
	for _, r := range all[1].Rows {
		if r.Do == "login" || strings.HasPrefix(r.Do, "awake") {
			rows = append(rows, r)
		}
	}
	first := all[0]
	first.Title = "Your Hetu, Work"
	first.Tip = "This computer is paired with Work. Your Personal boards can’t use it, and Work can only use Claude Code here."
	groups := []Group{{"general", "General", "laptop", []Part{first, {Title: all[1].Title, Rows: rows}}}}
	if parts := workChats(l, sys); len(parts) > 0 {
		groups = append(groups, Group{"ai", "AI", "spark", parts})
	}
	return groups
}

func workChats(l List, sys System) []Part {
	if l.Agent == nil || !l.MayAgent {
		return nil
	}
	p := Part{Title: claudePart, Tip: "Through Claude Code on this computer. It counts against the limits of your account for work. The number a day is for " + sys.Here + " alone."}
	who := button("Choose your account for work…", "account", "key")
	who.Note = "Only this account answers in Work. Hetu never hears which one it is"
	if l.Agent.Account != "" {
		who.Title, who.Right = "Account", l.Agent.Account
	}
	rows, on := []Row{}, false
	for _, m := range l.Agent.Models {
		rows, on = append(rows, Row{Kind: "tick", Title: m.Name, Checked: m.On, Do: "agent " + other(m.On) + " " + m.ID}), on || m.On
	}
	r := Row{Kind: "words", Title: chatsRow, Right: chosen(rows), Inside: rows}
	if on {
		r.Inside = append(r.Inside, daily("Answers in chats", "agentday chats", l.Agent.UsedChats, l.Agent.Chats))
	}
	p.Rows = []Row{who, r}
	return []Part{p}
}

// workAgent switches Claude Code on or off for Work. The first time it asks which account is the one for work, and before that it says where the words go.
func (a *App) workAgent(do, with string, list List) bool {
	on, _ := split(with)
	if on == "on" && !slices.ContainsFunc(list.Agent.Models, func(m Program) bool { return m.On }) &&
		!a.UI.Sure("Let Claude Code answer your chats in Work?", "What you write in a card’s chat in Work then starts Claude Code here, with that one card’s tools and none of your files. It goes to Anthropic under your employer’s agreement, and your employer may be able to see it. Ask them if you aren’t sure that’s fine.\n\nThe conversations stay on "+a.System.Here+" as plain text, so any program that runs as you can read them. They’re deleted 30 days after the last message, when you delete the chat, and when you switch this off.", "Cancel", "Allow") {
		return false
	}
	if on != "on" || list.Agent.Account != "" {
		a.claude(do, with)
		return true
	}
	return a.account(do, func() { a.claude(do, with) })
}

// account shows who is signed in now, and keeps that one for Work once whoever sits here says that it's right. then: what goes on after a yes.
func (a *App) account(do string, then func()) bool {
	go func() {
		var now Account
		err := a.Service.Get(&now, "agent", "account", "--json")
		if err == nil && (now.Who == "" || now.Mark == "") {
			err = errors.New("Claude Code didn’t say who is signed in.")
		}
		a.UI.Main(func() {
			switch {
			case err != nil:
				a.UI.Said(do)
				a.stuck(err)
			case now.Chosen:
				a.UI.Said(do)
				if then == nil {
					a.UI.Tell("This is your account for work", now.Who+"\n\nTo use another one, sign in with it in Claude Code on "+a.System.Here+", and press this again.")
				} else {
					then()
				}
			case !a.UI.Sure("Is this your account for work?", now.Who+"\n\nOnly this account answers in Work from now on. If Claude Code here is signed in with another one, it answers nothing in Work.\n\nIf this isn’t the right one, press Cancel and sign in with the other in Claude Code first.", "Cancel", "Use It for Work"):
				a.UI.Said(do)
			default:
				a.run(do, func() error {
					err := a.Service.Do("agent", "account", now.Mark)
					if err == nil && then != nil {
						a.UI.Main(then)
					}
					return err
				})
			}
		})
	}()
	return true
}
