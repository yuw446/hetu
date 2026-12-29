package front

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"
)

// The words of the app's own windows. The service says only what is asked and what is under way.

// clean is a text from elsewhere without characters that turn or hide the words around them.
func clean(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.In(r, unicode.Cf, unicode.Zl, unicode.Zp) {
			return ' '
		}
		return r
	}, s)
}

// name is a name from elsewhere, fit to stand in a sentence. A long one loses its middle, never its end: that's where a file says what it is.
func name(s string) string {
	if r := []rune(clean(s)); len(r) > 160 {
		return string(r[:100]) + " … " + string(r[len(r)-50:])
	}
	return clean(s)
}

// gives is the question before a row that lets Hetu do more here, or nothing. Rows with a question of their own (began) aren't in it, nor is a
// model that runs on this computer: it gives words back and nothing else.
func gives(do string, value int, l List, sys System) (title, words string) {
	if value >= 0 {
		if was, unit := limit(do, l); value > was {
			return "Raise this limit?", fmt.Sprintf("From %d to %d %s.", was, value, unit)
		}
		return "", ""
	}
	what, with := split(do)
	switch {
	case do == "browser on":
		return "Let Browser cards open a browser here?", "Hetu can then ask to open one on " + sys.Here + ". You’re asked each time, unless you allow it until midnight."
	case do == "travel on":
		return "Get " + sys.Here + " ready to travel?", travelWords(l, sys)
	case do == "cards on":
		return "Draw heavy cards here for another screen?", "Hetu can then ask to draw one of your cards on " + sys.Here + " and send its picture straight to your iPad or another screen on the same network. The card’s code runs here in a sealed browser. You’re asked each time, unless you allow it until midnight."
	case do == "browser reads on":
		return "Let your AI read a page here?", "An AI you connected to Hetu can then read what a Browser card shows, words and picture, also what only you can see there. It can’t press or type anything.\n\nIt reads a page only once you let it on the card, for that one site and an hour at most, and never while a password field is on the page."
	case do == "google on":
		return "Ask Google through this computer?", "What your boards ask Google then goes out from " + sys.Here + ", with the key you saved in Hetu. It starts once you allow this computer’s code in Hetu’s Settings."
	case do == "figures on":
		return "Show how this computer is doing in Hetu?", "Every 5 minutes, your Hetu hears how busy its processor is, and how full its memory and disk are."
	case do == "plans on":
		return "Show your AI plans in Hetu?", "Every 10 minutes, your Hetu hears how much of your plans is used and when their limits start again. Claude Code and Codex on " + sys.Here + " say it, if they’re signed in. Asking uses nothing of a plan.\n\nThe AIs you connected to Hetu can read it too. Your sign-in and what you wrote stay here."
	case do == "hand on":
		return "Let your AI have files on " + sys.Here + "?", "An AI you connected to Hetu can then have files from your cards and notes put in the folder “Hetu files” here, once you let it in Hetu’s Settings. They’re deleted after a day, and Hetu Client never opens them.\n\nA file can hold words that try to mislead an AI. So let only an AI read them that asks you before it acts."
	case do == "lend on":
		return "Lend pictures to friends?", "The people you choose in Hetu’s Settings can then have pictures made on " + sys.Here + ", with their words and the pictures they add.\n\nThose and what’s made stay in a folder here for 7 days, where you can look. Nothing checks them first, so choose adults you trust. They can tell when your computer is on or busy."
	case do == "render send on":
		return "Let pictures of renders go to your Hetu?", "The AI that asked for a render can then put its finished pictures into your notes in Hetu. You’re still asked about each render, and a render you allowed before this sends nothing."
	case what == "opens" && strings.HasSuffix(with, " on"):
		id, _ := split(with)
		for _, p := range l.Opens {
			if p.ID == id {
				id = p.Name
			}
		}
		return "Let File cards open files in " + name(id) + "?", "You’re asked for each file."
	case what == "share" && slices.ContainsFunc(l.Models, func(m Model) bool { return m.Model == with && m.Place == claudeCode }):
		return "Let your boards use “" + name(with) + "”?", "They ask it through Claude Code on " + sys.Here + ", and it counts against your Claude plan. The most a day stands under it."
	case what == "share" && slices.ContainsFunc(l.Models, func(m Model) bool { return m.Model == with && m.Away }):
		return "Let your boards use “" + name(with) + "”?", "It runs in the cloud, so what your boards ask it leaves this computer."
	case what == "other":
		host, more := split(with)
		if verb, model := split(more); verb == "share" {
			return "Let " + name(host) + " use “" + name(model) + "”?", "Anyone who can use AI cards there can use it, up to its limit a day."
		} else if verb == "on" {
			return "Let " + name(host) + " use this computer again?", "It gets the models you ticked for it."
		}
	case what == "tools" && strings.HasSuffix(with, " on") && strings.HasPrefix(with, "use "):
		return "Let your AI ask for " + toolName(l, with) + "?", "You’re asked each time it’s used."
	case what == "tools" && strings.HasSuffix(with, " on") && strings.HasPrefix(with, "free "):
		return "Let " + toolName(l, with) + " through without asking?", "Your AI can then use it whenever it likes, and you aren’t asked."
	case what == "lights" && strings.HasPrefix(with, "lamp ") && strings.HasSuffix(with, " on") && l.Lights != nil && len(l.Lights.Cards) > 0:
		for _, lamp := range l.Lights.Lamps {
			if "lamp "+lamp.ID+" on" == with {
				return "Let cards change “" + name(lamp.Name) + "” too?", fmt.Sprintf("Cards that may change your lamps now: %d. They get this one as well, without asking again.", len(l.Lights.Cards))
			}
		}
		return "", ""
	case do == "tools on", do == "lights on", do == "strip on", do == "press ask" && l.Paired:
		return "", "" // it was stopped or held here, and what it may do stays as it was
	}
	return "", ""
}

// limit is what a number is now, and what it counts.
func limit(do string, l List) (is int, unit string) {
	what, with := split(do)
	switch what {
	case "daily":
		return l.Daily, "answers a day from your Claude plan"
	case "pictures":
		return l.Pictures, "pictures a day"
	case "lendday":
		if l.Lend != nil {
			return l.Lend.Most, "pictures a day, for all friends together"
		}
	case "otherdaily":
		o, _ := theOther(l, with)
		return o.Daily, "answers a day for " + name(with)
	case "agentday":
		if l.Agent != nil {
			return map[string]int{"chats": l.Agent.Chats, "looks": l.Agent.Looks}[with], "answers a day from Claude Code"
		}
	case "googleday":
		if l.Google != nil {
			return map[string]int{"pictures": l.Google.Pictures, "texts": l.Google.Texts, "clips": l.Google.Clips}[with], with + " a day from Google, paid with your key"
		}
	case "lights":
		if l.Lights != nil {
			return l.Lights.Most, "percent, the brightest your lamps may get"
		}
	case "strip":
		if l.Strip != nil && with == "most" {
			return l.Strip.Most, "percent, the brightest the strip may get"
		}
		return mostNumber, "" // its length isn't a limit
	}
	return 0, "a day"
}

// answers are what a question's buttons say to the service, in their order.
var answers = []string{"no", "once", "today"}

func theOther(l List, host string) (h Hetu, ok bool) {
	i := slices.IndexFunc(l.Others, func(o Hetu) bool { return o.Host == host })
	if i < 0 {
		return h, false
	}
	return l.Others[i], true
}

// codeAndAddress reads the line that another Hetu's Settings gives to copy.
func codeAndAddress(line string) (code, at string, err error) {
	words := strings.Fields(line)
	if len(words) != 3 || words[1] != "--at" {
		return "", "", errors.New("Copy the whole line from that Hetu’s Settings: the code, --at and its address.")
	}
	return words[0], words[2], nil
}

// toolField finds the field of a tool that "ID N" names.
func toolField(l List, with string) (tool Tool, f ToolField, ok bool) {
	id, at := split(with)
	n, err := strconv.Atoi(at)
	if l.Tools == nil || err != nil {
		return Tool{}, ToolField{}, false
	}
	for _, s := range l.Tools.Servers {
		for _, t := range s.Tools {
			if t.ID == id && n >= 0 && n < len(t.Set) {
				return t, t.Set[n], true
			}
		}
	}
	return Tool{}, ToolField{}, false
}

// toolName is the tool that "use ID on" names, and whose it is.
func toolName(l List, with string) string {
	words := strings.Fields(with)
	if l.Tools != nil && len(words) > 1 {
		for _, s := range l.Tools.Servers {
			for _, t := range s.Tools {
				if t.ID == words[1] {
					return "“" + name(t.Name) + "” of “" + name(s.Name) + "”"
				}
			}
		}
	}
	return "this tool"
}

// Older says whether version a came before b. Their numbers are compared as numbers.
func Older(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := range max(len(x), len(y)) {
		var m, n int
		if i < len(x) {
			m, _ = strconv.Atoi(x[i])
		}
		if i < len(y) {
			n, _ = strconv.Atoi(y[i])
		}
		if m != n {
			return m < n
		}
	}
	return false
}

// parts splits a command as a shell would, without running one.
func parts(command string) (all []string, err error) {
	var word strings.Builder
	in, open, skip := false, rune(0), false
	for _, r := range command {
		switch {
		case skip:
			word.WriteRune(r)
			skip = false
		case r == '\\' && open != '\'':
			in, skip = true, true
		case open != 0:
			if r == open {
				open = 0
			} else {
				word.WriteRune(r)
			}
		case r == '"' || r == '\'':
			in, open = true, r
		case unicode.IsSpace(r):
			if in {
				all = append(all, word.String())
				word.Reset()
			}
			in = false
		default:
			in = true
			word.WriteRune(r)
		}
	}
	if open != 0 || skip {
		return nil, errors.New("A quote in that command isn’t closed.")
	}
	if in {
		all = append(all, word.String())
	}
	return all, nil
}

func split(do string) (what, with string) {
	what, with, _ = strings.Cut(do, " ")
	return what, with
}

// typed is all that can be copied for a terminal: the lines of ../client-go/agent.go's agentHelp. No spaces in the path, as they would let in another command.
// On Windows the path is in quotes, where a “$” or a “`” would still be read as more than a name, so only the one variable stands there.
var typed = regexp.MustCompile(`^(curl -fsSL https://claude\.ai/install\.sh \| bash|~?(/[A-Za-z0-9._-]+)*/claude (update|auth login)|irm https://claude\.ai/install\.ps1 \| iex|& "(\$env:USERPROFILE|[A-Za-z]:)(\\[A-Za-z0-9._ -]+)*\\claude\.exe" (update|auth login))$`)

// toType is what a message says to type in Terminal or PowerShell, as one line, or "". Such a line stands in a paragraph of its own.
func toType(words string) string {
	all := []string{}
	for _, p := range strings.Split(words, "\n\n") {
		if typed.MatchString(p) {
			all = append(all, p)
		}
	}
	if forPowerShell(strings.Join(all, "")) {
		return strings.Join(all, "; ") // the PowerShell that comes with Windows doesn't know "&&"
	}
	return strings.Join(all, " && ")
}

func forPowerShell(line string) bool {
	return strings.HasPrefix(line, "irm ") || strings.HasPrefix(line, "& ")
}
