// The Hetu client: a service that lets your Hetu boards use what is on this computer, and only what you switch on here. This is the
// background part. It has no window: a front, such as the Mac app in ../client-mac, runs it and shows what it says.
//
// It uses Go's own library and nothing else. What it must do, and must never do, is in ../client/CONTRACT.md.
package main

import (
	"bufio"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"os/signal"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

//go:embed VERSION
var version string

// me is what to write in front of a command, wherever this program is.
func me() string {
	at, err := os.Executable()
	if err != nil {
		at = os.Args[0]
	}
	if runtime.GOOS == "windows" {
		return `& "` + at + `"` // PowerShell
	}
	return `"` + at + `"`
}

func help() string {
	return "Hetu client " + version + `

  pair <code>         join your Hetu, with the code from its Settings
  pair <code> --at <address>   join another one. It gets only the models you pick for it
  models              the AI models on this computer, and which ones are shared
  share <model>       let your boards use a model. With no name: the only one there is
  unshare <model>     stop that
  place <address>     also look for models at this address, such as http://127.0.0.1:8080
  keep on|off         keep a model loaded for an hour after use (Ollama)
  daily <number>      the most answers a day from your Claude plan, through Claude Code
  pictures <number>   the most pictures a day, with Draw Things or the graphics card
  draw <model>        the model that joins pictures, if Draw Things' protocol is gRPC
  quick on|off        answer without thinking first: faster, weaker on hard questions (Ollama)
  boards on|off       keep copies here of the boards you choose in Hetu, to open them offline
  figures on|off      tell Hetu every 5 minutes how busy its processor is, and how full its memory and disk are
  plans on|off        tell Hetu every 10 minutes how much of your Claude and ChatGPT plans is used, from Claude Code and Codex here
  awake on|off        keep this computer from going to sleep by itself while the client runs and it’s plugged in (Mac and Windows)
  news <kind> on|off  show a notification in the app: yes (something needs yours), done (something long is over) or answer
  travel on|off       get ready to open Browser cards here from afar, with your passkey. "travel end" ends the days that are on
  files on|off        keep copies here of the large files in your notes. "files on 50" is at most 50 GB
  hand on|off         let the AI you connected to Hetu have files from your cards put here for a day (Mac and Windows). "hand clear" deletes them
  lend on|off         make pictures here for friends you choose in Hetu (Windows). "lend 30" is the most a day, "lend clear" deletes what’s kept
  open <program> on|off   let File cards open files in blender, preview, prusaslicer, orcaslicer or bambustudio
  strip               let Real light cards play on an LED strip with WLED: "strip" alone says how
  lights              let Lights cards change your Hue lamps: "lights" alone says how
  tools               let the AI you connected to Hetu use tools of MCP servers here: "tools" alone lists them
  render              let that AI ask for renders with Blender here (Windows): "render" alone says how
  google on|off       let your boards ask Google from here, with the key saved in Hetu (Mac)
  agent               let Claude Code here answer in your cards’ chats: "agent" alone says how
  renew <code>        let this computer do what this version can, with a code from Hetu’s Settings
  mine                boards that live on this computer without an account: "mine" alone says which models they may use
  start               connect and answer, until you press Ctrl+C
  forget              leave Hetu, and forget everything this client remembers
  other               the other Hetus, and what each may use: "other <address> share <model>"
  forget <address>    leave one Hetu, if this computer is paired with more

Write ` + me() + ` in front of each.`
}

// aside prints on its own, so that a window that is frozen, as Windows does while text in it is selected, holds up nothing else. What doesn't fit
// in its line by then is left out. flush waits a moment for the rest.
func aside(print func(string)) (say func(string), flush func()) {
	line, done := make(chan string, 200), make(chan struct{})
	go func() {
		defer close(done)
		for text := range line {
			print(text)
		}
	}()
	var mu sync.Mutex
	over := false
	return func(text string) {
			mu.Lock()
			defer mu.Unlock()
			if over {
				return
			}
			select {
			case line <- text:
			default:
			}
		}, func() {
			mu.Lock()
			if !over {
				over = true
				close(line)
			}
			mu.Unlock()
			select {
			case <-done:
			case <-time.After(2 * time.Second):
			}
		}
}

func show(format string, a ...any) { fmt.Println(plain(fmt.Sprintf(format, a...))) }

// front is the app around the service, in the build that has one (app_windows.go). It's what runs when nothing is typed after the name.
var front func() error

func main() {
	if front != nil && (len(os.Args) == 1 || strings.HasPrefix(os.Args[1], "--app")) {
		if front() != nil {
			os.Exit(1)
		}
		return
	}
	if err := command(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, plain(err.Error()))
		os.Exit(1)
	}
}

func command(args []string) error {
	if len(args) > 0 && args[0] == tiedWord { // it needs no settings, and is given nothing to find them by
		return tied(args[1:])
	}
	s, err := load()
	name := "help"
	if s.Token != "" {
		name = "start"
	}
	if len(args) > 0 {
		name, args = args[0], args[1:]
	}
	if err != nil && name != "forget" && name != "help" {
		return err
	}
	ctx := context.Background()
	switch name {
	case "pair":
		return pair(ctx, s, args)
	case "models":
		if slices.Contains(args, "--json") {
			return modelsForFront(ctx, s)
		}
		showModels(ctx, s)
	case "share":
		return share(ctx, s, args)
	case "unshare":
		return unshare(s, args)
	case "place":
		return addPlace(ctx, s, args)
	case "start":
		return start(ctx, s, slices.Contains(args, "--front"), slices.Contains(args, "--take"), slices.Contains(args, "--alone"))
	case "keep", "quick":
		return turn(s, name, args)
	case "daily":
		return setDaily(s, args)
	case "pictures":
		return setPictures(s, args)
	case "draw":
		return setBrush(ctx, s, args)
	case "boards":
		return keepsBoards(s, args)
	case "figures":
		return sendsFigures(s, args)
	case "plans":
		return sendsPlans(s, args)
	case "awake":
		return setAwake(s, args)
	case "news":
		return setNews(s, args)
	case "files":
		return setCopies(s, args)
	case "hand":
		return setHand(s, args)
	case "lend":
		return setLend(s, args)
	case "update":
		return update(ctx, s, args)
	case "browser":
		return letBrowser(s, args)
	case "travel":
		return setTravel(s, args)
	case "cards":
		return letCards(s, args)
	case "open":
		return letOpen(s, args)
	case "tools":
		return setTools(ctx, s, args)
	case "render":
		return setRender(ctx, s, args)
	case "agent":
		return setAgent(ctx, s, args)
	case "renew":
		return renew(ctx, s, args)
	case "google":
		return setGoogle(s, args)
	case "strip":
		return setStrip(ctx, s, args)
	case "lights":
		return setLights(ctx, s, args)
	case "mine":
		return setOwn(ctx, s, args)
	case "other":
		return setOther(ctx, s, args)
	case "forget":
		if len(args) > 0 {
			if err != nil {
				return err
			}
			return forgetOne(s, args)
		}
		return forget(s, false)
	case "help", "-h", "--help":
		show("%s", help())
	default:
		return fmt.Errorf("There’s no command called %s.\n\n%s", name, help())
	}
	return nil
}

var homeName = regexp.MustCompile(`(?i)\.(local|lan|home)$`)

func pair(ctx context.Context, s Settings, args []string) error {
	at := "https://hetu.faye.run"
	if i := slices.Index(args, "--at"); i >= 0 {
		at = strings.Join(args[i+1:min(i+2, len(args))], "")
		args = slices.Delete(slices.Clone(args), i, min(i+2, len(args)))
	}
	hetu, err := hetuAddress(at)
	if err != nil {
		return err
	}
	if len(args) == 0 {
		return errors.New("Give the code too. Hetu’s Settings shows one when you press Add a computer.")
	}
	others, err := loadMore()
	if err != nil {
		return err
	}
	more, may := s.Token != "", abilities
	if more {
		if s.Work {
			return errors.New("This computer is paired with Work, and with nothing else beside it. To use it for something else, run \"forget\" first.")
		}
		if sameHetu(s.Hetu, hetu) || pairedToo(others, hetu) {
			return fmt.Errorf("This computer is already paired with %s. To pair it again, run \"forget %s\" first.", host(hetu), strings.TrimPrefix(hetu, "https://"))
		}
		if len(others) >= maxMore && whichOther(others, hetu) < 0 {
			return fmt.Errorf("This computer has %d other Hetus already. \"forget\" with the address of one leaves it.", maxMore)
		}
		may = []string{"model"}
	}
	name, _ := os.Hostname()
	system := map[string]string{"darwin": "macOS", "windows": "Windows", "linux": "Linux"}[runtime.GOOS]
	if system == "" {
		system = runtime.GOOS
	}
	body, err := json.Marshal(map[string]any{"contract": 1, "code": args[0], "name": homeName.ReplaceAllString(name, ""),
		"system": system + " (" + runtime.GOARCH + ")", "version": version, "abilities": may, "work": true}) // it covers pictures too, which need a switch of their own here
	if err != nil {
		return err
	}
	var r struct {
		ID, Name, Token, Error string
		Work                   bool
	}
	status, err := post(ctx, hetu+"/desk/client/pair", "", body, &r)
	if err != nil {
		return fmt.Errorf("Hetu can’t be reached at %s: %w", host(hetu), errors.Unwrap(err))
	}
	if status != 200 || r.Token == "" {
		if r.Error == "" {
			r.Error = fmt.Sprintf("Hetu couldn’t pair this computer (error %d).", status)
		}
		return errors.New(oneLine(r.Error, 200)) // one line, so a server’s words can’t look like a line this client asks to type
	}
	if more && r.Work {
		return errors.New("Work can’t be added beside another Hetu on one computer yet. Remove this computer again in Work’s Settings.")
	}
	if more {
		if err := alterMore(func(all []Another) ([]Another, error) {
			all = slices.DeleteFunc(all, func(m Another) bool { return m.Gone && sameHetu(m.Hetu, hetu) })
			if whichOther(all, hetu) >= 0 || len(all) >= maxMore {
				return nil, errors.New("Another Hetu was added meanwhile. Try again.")
			}
			return append(all, Another{Hetu: hetu, ID: r.ID, Name: r.Name, Token: r.Token, Shared: []Shared{}, Daily: moreDaily}), nil
		}); err != nil {
			return err
		}
		show("Paired with %s too, as %s. It gets nothing yet. To let it use a model that runs on this computer:\n  %s other %s share <model>\n%s goes first when both ask. If this computer is ever lost, remove it in the Settings of both.", hetu, r.Name, me(), host(hetu), host(s.Hetu))
		return nil
	}
	s.Hetu, s.ID, s.Name, s.Token, s.May, s.Work = hetu, r.ID, r.Name, r.Token, may, r.Work
	s.Agent = s.agentAnew()
	s.Lend = nil // lent again only by a new yes
	if err := save(s); err != nil {
		return err
	}
	if whichOther(others, hetu) >= 0 { // it's the main one now
		if err := leave(hetu); err != nil {
			return err
		}
	}
	if r.Work {
		show("Paired with Work at %s, as %s. Only Claude Code can be switched on here, for your cards’ chats in Work. To choose its account:\n  %s agent account", host(hetu), r.Name, me())
		return nil
	}
	show("Paired with %s as %s. If this computer is ever lost, remove it in Hetu’s Settings: whoever has it could answer your cards, and show you false pages in a Browser card.\n", host(hetu), r.Name)
	showModels(ctx, s)
	return nil
}

func host(address string) string {
	if u, err := url.Parse(address); err == nil {
		return u.Host
	}
	return address
}

// at is one place and what it lists. up: something answers there.
type at struct {
	Place
	models []Model
	up     bool
}

func everywhere(ctx context.Context, s Settings) (all []at) {
	for _, p := range append(placesOf(s), Place{claudeName, claudePlace}, Place{painterName, painterPlace}) {
		all = append(all, at{Place: p})
	}
	var wait sync.WaitGroup
	for i := range all {
		wait.Go(func() { all[i].models, all[i].up = modelsAt(ctx, all[i].URL) })
	}
	wait.Wait()
	return all
}

func (s Settings) shares(m Model) bool {
	return slices.ContainsFunc(s.Shared, func(x Shared) bool { return x.Place == m.Place && x.Model == m.Name })
}

func showModels(ctx context.Context, s Settings) {
	up, shared, all := false, false, []Model{}
	for _, p := range everywhere(ctx, s) {
		if !p.up {
			continue
		}
		up = true
		if p.URL == claudePlace {
			show("%s (your Claude plan, %d answers a day at most)", p.Name, s.daily())
		} else if p.URL == painterPlace {
			show("%s (%s, %d pictures a day at most)", p.Name, painterVersion, s.pictures())
		} else {
			show("%s (%s)", p.Name, p.URL)
		}
		if len(p.models) == 0 && p.Name == "Ollama" {
			show("  no models yet. To get one, for a computer with 16 GB of memory or more:\n    ollama pull gemma4:e4b\n  With less:\n    ollama pull gemma4:e2b")
		} else if len(p.models) == 0 {
			show("  no models yet")
		}
		for _, m := range p.models {
			mark, more := "[      ]", ""
			if s.shares(m) {
				mark, shared = "[shared]", true
			}
			if m.Makes {
				more = ", makes pictures"
			} else if m.Sees {
				more += ", takes pictures"
			}
			if m.Away {
				more += ", runs on that service’s servers and not on this computer"
			}
			show("  %s %s%s", mark, m.Name, more)
		}
		all = append(all, p.models...)
	}
	switch {
	case !up:
		show("No program for AI models is running here. Open Ollama, LM Studio (with its local server on) or Draw Things (with its API Server on), then try again.")
	case len(all) > 0 && !shared:
		which := ""
		if len(all) > 1 || all[0].Makes || all[0].Place == claudePlace { // these are never shared without their name
			which = " " + all[max(0, slices.IndexFunc(all, func(m Model) bool { return !m.Away }))].Name
		}
		show("\nNothing is shared yet. To share one, and then start:\n  %s share%s\n  %s start", me(), which, me())
	}
}

// keepsBoards turns the copies on or off. Off takes away the ones that are here.
func keepsBoards(s Settings, args []string) error {
	if len(args) != 1 || args[0] != "on" && args[0] != "off" {
		return errors.New("Say boards on, or boards off.")
	}
	s.Boards = args[0] == "on"
	if err := save(s); err != nil {
		return err
	}
	if s.Boards {
		show("The boards you choose in Hetu are kept on this computer too, with what is on them.")
		return nil
	}
	show("No boards are kept on this computer.")
	return forgetBoards()
}

// browses: whether this client could open a browser here, if it was switched on.
func browses(s Settings) bool {
	s.Browser = true
	engine := liveEngines["browser"]
	return engine != nil && offered(context.Background(), engine, s, "browser")
}

// letBrowser turns the browser for Browser cards on or off.
func letBrowser(s Settings, args []string) error {
	if len(args) == 2 && args[0] == "reads" {
		return letReads(s, args[1])
	}
	if len(args) != 1 || args[0] != "on" && args[0] != "off" {
		return errors.New("Say browser on, or browser off.")
	}
	if s.Browser = args[0] == "on"; s.Browser && !browses(s) {
		return errors.New("There’s no browser on this computer that Hetu can use. Install Chrome, then try again.")
	}
	if err := save(s); err != nil {
		return err
	}
	if s.Browser {
		show("Browser cards can open a browser on this computer. It asks here first.")
	} else {
		show("Browser cards can’t open a browser on this computer.")
	}
	return nil
}

// letReads turns on or off that agents may read a page that their owner lets them on its card.
func letReads(s Settings, on string) error {
	if on != "on" && on != "off" {
		return errors.New("Say browser reads on, or browser reads off.")
	}
	if on == "on" && !slices.Contains(s.May, kindRead) {
		return errors.New("This computer was paired before it could do that. In Hetu’s Settings, press Let it… beside this computer, then type here: hetu-client renew and the code.")
	}
	if on == "on" && !s.Browser {
		return errors.New("Switch the browser on first: hetu-client browser on")
	}
	s.BrowserReads = on == "on"
	if err := save(s); err != nil {
		return err
	}
	if s.BrowserReads {
		show("Your AI can read a page in a Browser card once you let it on that card, for an hour at most.")
	} else {
		show("Your AI can’t read pages in Browser cards.")
	}
	return nil
}

func kindOf(m Model) string {
	if m.Makes {
		return kindPicture
	}
	return ""
}

func setDaily(s Settings, args []string) error {
	n, err := aDay(args, "answers")
	if err != nil {
		return err
	}
	s.Daily = &n
	show("Your boards get %d %s a day from your Claude plan at most.", n, plural(n, "answer"))
	return save(s)
}

func setPictures(s Settings, args []string) error {
	n, err := aDay(args, "pictures")
	if err != nil {
		return err
	}
	s.Pictures = &n
	show("Your boards get %d %s a day made on this computer at most.", n, plural(n, "picture"))
	return save(s)
}

func setBrush(ctx context.Context, s Settings, args []string) error {
	lines, one := "", strings.Join(args, " ")
	for _, p := range everywhere(ctx, s) {
		for _, m := range p.models {
			if m.studio == nil {
				continue
			}
			for _, b := range m.studio.brushes {
				if b.File == one || b.Name == one {
					s.Brush = b.File
					show("Draw Things makes your boards’ pictures with %s.", b.Name)
					return save(s)
				}
				lines += "\n  " + b.Name
			}
		}
	}
	if lines == "" {
		return errors.New("Draw Things joins several pictures only when its API Server is on, with gRPC as its protocol and Enable Model Browser on.")
	}
	return errors.New("Say which one:" + lines)
}

func aDay(args []string, what string) (int, error) {
	n := -1
	if len(args) == 1 {
		n, _ = strconv.Atoi(args[0])
		if args[0] != strconv.Itoa(n) {
			n = -1
		}
	}
	if n < 0 || n > 1000 {
		return 0, fmt.Errorf("Give a number of %s a day, from 0 to 1000.", what)
	}
	return n, nil
}

// modelsForFront is what a front needs for its list, as JSON. It holds no token.
func modelsForFront(ctx context.Context, s Settings) error {
	type row struct {
		Place  string `json:"place"`
		Model  string `json:"model"`
		Sees   bool   `json:"sees"`
		Away   bool   `json:"away"`
		Shared bool   `json:"shared"`
		On     bool   `json:"on"`
		Makes  bool   `json:"makes"`

		Joins   int     `json:"joins,omitempty"` // several pictures at once
		Brushes []Brush `json:"brushes,omitempty"`
		Brush   string  `json:"brush,omitempty"` // the file of the one in use
		Why     string  `json:"why,omitempty"`   // it can't be used as it's set
	}
	rows, listed := []row{}, map[Shared]bool{}
	there := everywhere(ctx, s)
	for _, p := range there {
		for _, m := range p.models {
			r := row{Place: p.Name, Model: plain(m.Name), Sees: m.Sees, Away: m.Away, Shared: s.shares(m), On: true, Makes: m.Makes}
			if in := m.studio; in != nil {
				b, _ := in.brush(s.Brush)
				r.Joins, r.Brushes, r.Brush, r.Why, r.On = b.how.joins, in.brushes, b.File, in.why, in.why == ""
			}
			if m.Place == painterPlace {
				r.Joins = mostJoined
			}
			rows = append(rows, r)
			listed[Shared{Place: m.Place, Model: m.Name}] = true
		}
	}
	for _, x := range s.Shared { // shared, but its program isn't running
		if !listed[Shared{Place: x.Place, Model: x.Model}] {
			rows = append(rows, row{Place: "not running", Model: plain(x.Model), Sees: x.Sees, Shared: true, Makes: x.Kind == kindPicture})
		}
	}
	_ = sweepLent(false)  // the app asks for this also while the service rests
	plan, _ := loadPlan() // one that can't be read gives no answers, and says so then
	home, err := homeDir()
	if err != nil {
		return err
	}
	type opens struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		On   bool   `json:"on"`
	}
	can := []opens{}
	for _, p := range programs {
		if _, on := s.Open[p.ID]; here.Here(p) {
			can = append(can, opens{p.ID, p.Name, on})
		}
	}
	files, err := openedDir()
	if err != nil {
		return err
	}
	more, err := loadMore()
	if err != nil {
		return err
	}
	own, err := ownForFront(there)
	if err != nil {
		return err
	}
	hands, err := s.handsForFront()
	if err != nil {
		return err
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{"mine": own, "travel": s.travelForFront(), "hands": hands, "lend": s.lendForFront(plan), "paired": s.Token != "", "work": s.Work, "name": plain(s.Name), "hetu": s.Hetu, "others": othersForFront(more, there), "keep": s.Keep, "quick": s.Quick, "browser": s.Browser, "browses": browses(s), "browserReads": s.BrowserReads, "mayRead": slices.Contains(s.May, kindRead), "cards": s.Cards, "draws": drawsHere(), "mayDraw": slices.Contains(s.May, kindDraw), "opens": can, "mayOpen": slices.Contains(s.May, "open"), "lights": s.lightsForFront(), "strip": s.stripForFront(), "mayLight": slices.Contains(s.May, "light"), "render": s.rendersForFront(), "tools": s.toolsForFront(), "mayTool": slices.Contains(s.May, kindTool), "files": files, "boards": s.Boards, "figures": s.Figures, "plans": s.Plans, "awake": s.awakeForFront(), "news": s.News, "copies": s.Copies, "google": s.googleForFront(plan), "agent": s.agentForFront(plan), "mayAgent": slices.Contains(s.May, kindAgent), "lacks": s.lacks(), "kept": keptBoards(), "unsent": unsent(), "home": home, "daily": s.daily(), "used": plan.Used, "full": plan.Full, "pictures": s.pictures(), "made": plan.Pictures, "painters": paintersForFront(), "models": rows})
}

func share(ctx context.Context, s Settings, names []string) error {
	all, here := []Model{}, []Model{}
	for _, p := range everywhere(ctx, s) {
		for _, m := range p.models {
			if (p.URL == claudePlace || m.Makes) && len(names) == 0 {
				continue // never without its name
			}
			if all = append(all, m); !m.Away {
				here = append(here, m)
			}
		}
	}
	if len(names) == 0 {
		// No name: no need for one when there's a single model that stays on this computer.
		if len(all) == 0 {
			showModels(ctx, s)
			return errors.New("There’s no model to share yet.")
		}
		if len(all) > 1 || len(here) == 0 {
			lines := "Say which one:"
			for _, m := range all {
				lines += "\n  " + me() + " share " + m.Name
			}
			return errors.New(lines)
		}
		names = []string{here[0].Name}
	}
	for _, name := range names {
		found, away := "", ""
		for _, m := range all {
			if m.Name != name && m.Name != name+":latest" {
				continue
			}
			if found = m.Name; m.Away {
				away = " It runs on that service’s servers, so what you send it leaves this computer."
				if m.Place == claudePlace {
					away = fmt.Sprintf(" What your boards ask it goes to Anthropic and counts against your Claude plan, %d answers a day at most.", s.daily())
				}
			}
			if m.Place == painterPlace {
				away = fmt.Sprintf(" It makes %d pictures a day at most, on this computer alone.", s.pictures())
			} else if m.Makes {
				away = fmt.Sprintf(" It’s at %s, and makes %d pictures a day at most. If Cloud Compute or another server is on in Draw Things, what your boards ask goes there.", m.Place, s.pictures())
			}
			if !s.shares(m) {
				s.Shared = append(s.Shared, Shared{idFor(m.Name, s.Shared), m.Place, m.Name, m.Sees, kindOf(m)})
			}
		}
		if found == "" {
			return fmt.Errorf("There’s no model called %s here. \"models\" lists them.", name)
		}
		show("%s is shared with your Hetu.%s", found, away)
	}
	return save(s)
}

func unshare(s Settings, names []string) error {
	if len(names) == 0 {
		return errors.New("Say which model.")
	}
	for _, name := range names {
		had := len(s.Shared)
		s.Shared = slices.DeleteFunc(s.Shared, func(x Shared) bool { return x.Model == name || x.Model == name+":latest" })
		if len(s.Shared) == had {
			return fmt.Errorf("%s isn’t shared.", name)
		}
		show("%s isn’t shared any more.", name)
	}
	return save(s)
}

func turn(s Settings, what string, args []string) error {
	if len(args) != 1 || args[0] != "on" && args[0] != "off" {
		return fmt.Errorf("Say %s on, or %s off.", what, what)
	}
	if what == "keep" {
		s.Keep = args[0] == "on"
	} else {
		s.Quick = args[0] == "on"
	}
	show("%s is %s. It counts from the next question.", what, args[0])
	return save(s)
}

func addPlace(ctx context.Context, s Settings, args []string) error {
	u, err := url.Parse(strings.Join(args, " "))
	if err != nil || u.Scheme != "http" && u.Scheme != "https" || u.User != nil || u.Host == "" {
		return errors.New("Give an address, such as http://127.0.0.1:8080")
	}
	place := u.Scheme + "://" + u.Host
	if _, up := modelsAt(ctx, place); !up {
		return fmt.Errorf("Nothing there lists its models at %s/v1/models, and it isn’t Draw Things. Is it running?", place)
	}
	if !slices.ContainsFunc(placesOf(s), func(p Place) bool { return p.URL == place }) {
		s.Places = append(s.Places, place)
		if err := save(s); err != nil {
			return err
		}
	}
	if !thisComputer(u) {
		show("That’s another computer, so what you send its models leaves this one.")
		if u.Scheme == "http" {
			show("It isn’t protected on the way: others on the network could read it.")
		}
		if m, _, up := drawThingsAt(ctx, place); up && m.studio != nil { // see studioWeb
			show("Draw Things can’t prove that it’s that computer: another one on the network could pretend to be it. Do this only on a network you trust.")
		}
	}
	showModels(ctx, s)
	return nil
}

// start connects and answers. For a front it writes its state as JSON, a line for each change, in place of words, and takes the line
// that say what someone pressed: see stay. It ends when the front does, because its input closes then.
// start answers Hetu until it's stopped. take: in place of a client that runs here already.
// start runs the service. alone: without the Hetu this computer is paired with, for the boards that live here (own.go), because that Hetu
// removed it. Without a pairing it's always so, once someone chose to.
func start(ctx context.Context, s Settings, front, take, alone bool) error {
	alone = alone || s.Token == ""
	if own, err := loadOwn(); alone && err != nil {
		return err
	} else if alone && !own.On {
		return errors.New("Pair this computer first. Hetu’s Settings shows the command when you press Add a computer.")
	}
	ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, release, err := onlyOne(ctx, take)
	if front && errors.Is(err, errRunning) {
		return json.NewEncoder(os.Stdout).Encode(State{State: errReplaced.Error(), Name: plain(s.Name)})
	}
	if err != nil {
		return err
	}
	defer release()
	defer keepsAwake(ctx)()
	say, flush := aside(func(text string) { show("%s", text) })
	defer flush()
	log := func(format string, a ...any) { say(time.Now().Format("15:04") + "  " + fmt.Sprintf(format, a...)) }
	var tell func(State)
	halt := make(chan string)
	if front {
		signal.Notify(make(chan os.Signal, 1), syscall.SIGPIPE) // when the front has ended, there may be lamps to put back before this does
		out := json.NewEncoder(os.Stdout)
		log = func(string, ...any) {}
		tell = func(st State) {
			st.Name, st.Model = plain(st.Name), plain(st.Model)
			_ = out.Encode(st)
		}
		go func() {
			for lines := bufio.NewScanner(os.Stdin); lines.Scan(); {
				halt <- lines.Text()
			}
			stop()
		}()
	} else if !alone && len(s.Shared) == 0 && len(s.scenesHere()) == 0 {
		show("Nothing is shared yet, so your boards can’t use anything here. This lists what you could share:\n  %s models", me())
	}
	var write func(string)
	if info, err := os.Stdin.Stat(); !front && err == nil && info.Mode()&fs.ModeCharDevice != 0 { // someone may be at this window
		write = say
		go func() {
			for lines := bufio.NewScanner(os.Stdin); lines.Scan(); {
				halt <- lines.Text()
			}
		}()
	}
	why := errPaired
	if alone {
		if why = stayAlone(ctx, s.Token, log, tell, halt); errors.Is(why, errPaired) {
			if s, err = load(); err != nil {
				return err
			}
		}
	}
	if errors.Is(why, errPaired) {
		why = stay(ctx, s, log, tell, halt, write)
	}
	for errors.Is(why, errRemoved) { // or it goes on with a new token
		now, ok := again(s)
		if !ok {
			break
		}
		s = now
		why = stay(ctx, s, log, tell, halt, write)
	}
	flush()
	if front {
		tell(State{State: why.Error(), Name: s.Name})
	}
	switch {
	case errors.Is(why, errRemoved):
		if err := errors.Join(forgetTravel(), forgetBoards(), forgetOpened(), forgetGoogle(), forgetChats(), dropHands(true), sweepLent(true)); err != nil {
			return err
		}
		return errors.New("This computer was removed in Hetu’s Settings, so the client stopped. To use it again: forget, then pair.")
	case errors.Is(why, errReplaced) && !front:
		show("The client was started again elsewhere on this computer, so this one stopped.")
	}
	return nil
}

func pairedToo(all []Another, at string) bool {
	i := whichOther(all, at)
	return i >= 0 && !all[i].Gone
}

// leave forgets one of the other Hetus.
func leave(at string) error {
	return alterMore(func(all []Another) ([]Another, error) {
		i := whichOther(all, at)
		if i < 0 {
			return nil, fmt.Errorf("This computer isn’t paired with %s.", host(at))
		}
		return slices.Delete(all, i, i+1), nil
	})
}

func forgetOne(s Settings, args []string) error {
	at, err := hetuAddress(strings.Join(args, " "))
	if err != nil {
		return err
	}
	if s.Token != "" && sameHetu(s.Hetu, at) {
		return forget(s, true)
	}
	if err := leave(at); err != nil {
		return err
	}
	show("Left %s. Also remove this computer in its Settings, so its old pass stops working.", host(at))
	return nil
}

// forget leaves the main Hetu, with all that was switched on for it. others: the other Hetus stay paired.
func forget(s Settings, others bool) error {
	file, err := settingsFile()
	if err != nil {
		return err
	}
	if err := errors.Join(forgetTravel(), forgetBoards(), forgetOpened(), forgetLights(), dropWhiteNote(), forgetToolsLog(), forgetScenes(), forgetGoogle(), forgetChats(), dropHands(true), sweepLent(true)); err != nil {
		return err
	}
	more := []Another{}
	if !others {
		more, _ = loadMore() // one that can't be read goes too
		if err := forgetMore(); err != nil {
			return err
		}
	}
	if err := locked(func() error {
		now, err := load()
		if err == nil && (len(now.Retired) > 0 || now.Retiring != nil) { // a stolen key stays refused, whoever this computer is paired with
			return put(Settings{Places: []string{}, Shared: []Shared{}, Retired: now.Retired, Retiring: now.Retiring})
		}
		return os.Remove(file)
	}); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if s.Token == "" && len(more) == 0 {
		show("There was nothing to forget.")
	} else {
		for _, m := range more {
			show("Left %s. Also remove %s in its Settings.", host(m.Hetu), m.Name)
		}
		if s.Token != "" {
			show("Forgotten. Also remove %s in Hetu’s Settings, so its old pass stops working.", s.Name)
			if d, err := copiesDir(s.Hetu); err == nil && copiesTake() > 0 {
				show("The copies of your files are still here. Delete them yourself if you don’t want them:\n  %s", d)
			}
		}
	}
	return nil
}
