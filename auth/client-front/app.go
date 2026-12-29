package front

import (
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"time"
)

// UI is what a system draws and opens. All but Main run on its main goroutine, and a window that waits for someone lets the work given to Main
// go on meanwhile.
type UI interface {
	Main(func())    // runs it there, soon
	Draw(p Drawn)   // the icon, the menu and, if it's open, the Settings window
	Settings()      // opens that window, or brings it to the front
	Said(do string) // to the window: what was pressed there is over

	Tell(title, words string)
	// Sure asks for a yes. No is the first button, and what Return and Escape press.
	Sure(title, words, no, yes string) bool
	// Ask gives what was typed, or nothing.
	Ask(title, words, example, yes string) string
	// Choose puts a question from Hetu, in front of everything. Return says no, and a yes can't be pressed for a second.
	// It gives the answer's place, 0 for no, or -1 when Unask took the question back.
	Choose(q Ask) int
	// Busy: a question or a note is open.
	Busy() bool
	Unask()

	// Notify shows a notification. A press on it is for FromNews. A question's takes the place of the one before it, and Unnotify takes that away.
	Notify(asks bool, title, words, link string)
	Unnotify()
	MayNotify() // has the system ask whether this app may show any, if it asks at all

	Pick(title, kind string) string // a file whose name ends like that, or nothing
	Open(what string) error         // a web page, a folder, or a text file
	AtLogin() bool
	SetAtLogin(on bool) error
	Quit()
}

// Drawn is what there is to see.
type Drawn struct {
	Lit  bool   // connected
	Tip  string // the first line of the menu
	Menu []Item
	Page Page
}

// App is what the menu and the window do. Its fields are for the main goroutine alone.
type App struct {
	Service *Service
	UI      UI
	System  System
	// Own does what only one system has, such as the Mac's update, and says whether it took the press. It calls Said when that's over.
	Own      func(do string) bool
	Boards   Boards // nil: this app can’t open boards without an account
	Updating bool   // a newer app is on its way

	page     Page
	lead     *Lead
	showed   int       // the last time Hetu had the window opened
	calm     time.Time // when presses count again
	asked    int       // the last question put to whoever is here
	waits    int       // the number of a question that comes once another is closed
	asking   bool
	quitting bool
	offered  bool // to keep the computer awake: awake.go
	told     int  // the number of the last news
}

const hetuAt = "https://hetu.faye.run"

// Draw shows how things are, and puts a question that is new.
func (a *App) Draw() {
	now, list, running := a.Service.Look()
	if a.asking && now.Ask != a.asked { // nobody waits for the answer any more
		a.UI.Unask()
	}
	if now.Ask != 0 && now.Ask != a.asked {
		n := now.Ask
		a.UI.Main(func() { a.question(n) })
	}
	if n := now.Show; n != 0 && n != a.showed {
		a.UI.Main(func() { a.aside(n) })
	}
	a.showed = now.Show
	a.asked = now.Ask // a service that was started again counts from 1 again
	a.tellNews(now)
	a.System.Login = a.UI.AtLogin()
	page := Window(now, list, running, a.System)
	page.lead(a.lead)
	if page.N = a.page.N; !reflect.DeepEqual(page, a.page) {
		page.N++
		a.page = page
	}
	_, tip := status(now, list, running)
	a.UI.Draw(Drawn{Lit: list.Paired && now.State == "connected" || alone(now) && !left(now, list), Tip: tip, Menu: Menu(now, list, running, a.Updating, a.System), Page: a.page})
}

func (a *App) question(n int) {
	now, _, _ := a.Service.Look()
	if now.Ask != n {
		return
	}
	if a.UI.Busy() { // one at a time. This one's turn is when that is closed: Calm
		a.waits = n
		return
	}
	a.asking = true
	got := a.UI.Choose(Question(now, a.System))
	a.asking = false
	if got < 0 || got >= len(answers) {
		return
	}
	a.Service.Press(fmt.Sprintf("%s %d", answers[got], n))
	if got > 0 && now.Scene != nil { // a yes by mistake can be taken back in the same place
		if a.UI.Choose(Begun()) == 1 {
			a.press("press render", -1)
		}
	}
}

// calmFor is how long the window takes no press after something came up or went away: a click meant for that may be on its way.
var calmFor = 600 * time.Millisecond

// Calm is for the UI to call when the window came to the front, or a dialog closed.
func (a *App) Calm() {
	a.calm = time.Now().Add(calmFor)
	if n := a.waits; n != 0 && !a.UI.Busy() {
		a.waits = 0
		a.UI.Main(func() { a.question(n) })
	}
}

// FromPage takes a press in the Settings window. Only what its last drawing shows counts. value is -1 for all but a number.
func (a *App) FromPage(n int, do string, value int) {
	if time.Now().Before(a.calm) {
		a.UI.Said(do)
		return
	}
	a.FromMenu(n, do, value)
}

// FromMenu takes a press in the menu that stands for that page where it can't be shown. Nobody hits a line there by a click meant for something else, so
// it needn't wait.
func (a *App) FromMenu(n int, do string, value int) {
	if n != a.page.N || a.UI.Busy() || !a.page.May(do, value) {
		a.UI.Said(do)
		return
	}
	_, list, _ := a.Service.Look()
	if title, words := gives(do, value, list, a.System); title != "" && !a.UI.Sure(title, words, "Cancel", "Allow") {
		a.UI.Said(do)
		return
	}
	a.press(do, value)
}

// Do is a press in the menu.
func (a *App) Do(do string) { a.press(do, -1) }

// run does something slow away from the main goroutine, and shows what went wrong.
func (a *App) run(do string, f func() error) {
	_, was, _ := a.Service.Look()
	go func() {
		err := f()
		a.Service.Refresh()
		a.UI.Main(func() {
			a.UI.Said(do)
			if err != nil {
				a.UI.Tell("That didn’t work", err.Error())
			} else if !works(was) {
				a.offerAwake()
			}
		})
	}()
}

// Run is run, for what Own does.
func (a *App) Run(do string, f func() error) { a.run(do, f) }

// claude switches Claude Code on or off. Only here can what went wrong hold a line to type, and it's this app's own: other commands can pass on a
// server's words, which must never get the button that copies them.
func (a *App) claude(do, with string) {
	_, was, _ := a.Service.Look()
	go func() {
		err := a.Service.Do(append([]string{"agent"}, strings.Fields(with)...)...)
		a.Service.Refresh()
		a.UI.Main(func() {
			a.UI.Said(do)
			if err == nil {
				if !works(was) {
					a.offerAwake()
				}
				return
			}
			a.stuck(err)
		})
	}()
}

// stuck says what went wrong with Claude Code, with a button that copies the line to type, if there's one.
func (a *App) stuck(err error) {
	line, into := toType(err.Error()), "Copy for Terminal"
	if forPowerShell(line) {
		into = "Copy for PowerShell"
	}
	if to, ok := a.UI.(interface{ Copy(string) }); !ok || line == "" {
		a.UI.Tell("That didn’t work", err.Error())
	} else if a.UI.Sure("That didn’t work", err.Error(), "Close", into) {
		to.Copy(line)
	}
}

func (a *App) say(do string, words ...string) {
	a.run(do, func() error { return a.Service.Do(words...) })
}

func (a *App) open(at string) {
	if err := a.UI.Open(at); err != nil {
		a.UI.Tell("That didn’t work", err.Error())
	}
}

func (a *App) press(do string, value int) {
	if !a.began(do, value) { // nothing runs for it that says so when it's over
		a.UI.Said(do)
	}
}

// began: whether something goes on that ends with Said.
func (a *App) began(do string, value int) bool {
	now, list, _ := a.Service.Look()
	what, with := split(do)
	number := strconv.Itoa(value)
	if a.Own != nil && a.Own(do) {
		return true
	}
	switch what {
	case "pair", "repair":
		return a.pair(do, what == "repair")
	case "renew":
		code := a.UI.Ask("Let Hetu do more on "+a.System.Here, "In Hetu, open Settings and press Let it… beside this computer. Type the code it shows, which works once, for ten minutes.\n\nWhat you chose here stays as it is, and what’s new stays off until you switch it on.", "ABCD-EFGH", "Allow")
		if code == "" {
			return false
		}
		a.say(do, "renew", strings.TrimSpace(code))
	case "another":
		return a.another(do)
	case "other":
		host, what := split(with)
		o, ok := theOther(list, host)
		if !ok {
			return false
		}
		verb, model := split(what)
		words := []string{"other", o.Address, verb}
		if model != "" {
			words = append(words, model)
		}
		a.say(do, words...)
	case "otherdaily":
		o, ok := theOther(list, with)
		if !ok {
			return false
		}
		a.say(do, "other", o.Address, "daily", number)
	case "leave":
		o, ok := theOther(list, with)
		if !ok || !a.UI.Sure("Remove "+o.Host+"?", "It can’t use the models on "+a.System.Here+" any more. Your main Hetu stays as it is.\n\nThen remove this computer in its Settings too, so the old pass stops working.", "Cancel", "Remove") {
			return false
		}
		a.say(do, "forget", o.Address)
	case "start":
		if a.Updating { // the new version may be starting its own
			return false
		}
		if now.State != "replaced" {
			a.Service.Start()
		} else if a.UI.Sure("Use this one instead?", "The Hetu client runs in another window on this computer. It stops there, and so does what it’s doing: a render ends too.", "Cancel", "Use This One") {
			a.Service.Take()
		}
		return false
	case "pause":
		if words := Leaving(now, a.System); words != "" && !a.UI.Sure("Pause anyway?", words+"\n\nThat stops when Hetu Client pauses.", "Go On", "Pause") {
			return false
		}
		a.Service.Stop()
		if now.Travel != "" { // whoever pauses it wants nothing opened here
			a.say(do, "travel", "end")
			return true
		}
		return false
	case "press":
		return a.stop(do, with, list)
	case "share", "unshare", "draw", "keep", "quick", "cards", "figures", "plans", "awake", "google", "boards", "hand", "lend":
		a.say(do, what, with)
	case "travel":
		a.travel(do, with, list)
	case "browser":
		a.say(do, append([]string{what}, strings.Fields(with)...)...)
	case "news":
		if strings.HasSuffix(with, " on") {
			a.UI.MayNotify()
		}
		a.say(do, append([]string{what}, strings.Fields(with)...)...)
	case "daily", "pictures":
		a.say(do, what, number)
	case "lendday":
		a.say(do, "lend", number)
	case "lentfolder":
		if list.Lend != nil && filepath.IsAbs(list.Lend.Folder) {
			a.open(list.Lend.Folder)
		}
		return false
	case "lentclear":
		if !a.UI.Sure("Delete what your friends wrote and got?", "Their words, the pictures they added and the ones made here go from "+a.System.Here+". What they have in Hetu stays.", "Cancel", "Delete") {
			return false
		}
		a.say(do, "lend", "clear")
	case "agentday":
		a.say(do, "agent", with, number)
	case "googleday":
		a.say(do, "google", with, number)
	case "account":
		return a.account(do, nil)
	case "agent":
		if list.Work && list.Agent != nil {
			return a.workAgent(do, with, list)
		}
		if on, _ := split(with); on == "on" && list.Agent != nil && !slices.ContainsFunc(list.Agent.Models, func(m Program) bool { return m.On }) &&
			!a.UI.Sure("Let Claude Code answer in your cards’ chats?", "What you write in a card’s chat then starts Claude Code here. It gets that one card’s tools in Hetu, and none of your files. A routine that you turn on in Hetu starts it by itself, at the times you set there. All of it counts against your Claude plan.\n\nThe conversations stay on "+a.System.Here+" as plain text, so any program that runs as you can read them. They’re deleted 30 days after the last message, when you delete the chat, and when you switch this off.", "Cancel", "Allow") {
			return false
		}
		a.claude(do, with)
	case "copies":
		if with == "off" {
			a.say(do, "files", "off")
			return true
		}
		n := a.UI.Ask("Keep copies of large files on "+a.System.Here, "Copies of the large files in your notes, up to this many GB. Then let this computer have them in Hetu’s Settings, under Storage.\n\nThey’re plain files, so whoever can use this computer can open them. A file you delete in Hetu stays here. Switching this off later deletes nothing.", "20", "Keep Copies")
		if n == "" {
			return false
		}
		a.say(do, "files", "on", n)
	case "place":
		at := a.UI.Ask("Look for models at another address", "For a program that speaks the OpenAI chat format, such as llama.cpp or a router. If it’s on another computer, what you send its models leaves this one.", "http://127.0.0.1:8080", "Look")
		if at == "" {
			return false
		}
		a.say(do, "place", at)
	case "opens":
		a.say(do, append([]string{"open"}, strings.Fields(with)...)...)
	case "render":
		a.say(do, append([]string{"render"}, strings.Fields(with)...)...)
	case "lights", "strip", "tools":
		words := append([]string{what}, strings.Fields(with)...)
		if value >= 0 {
			words = append(words, number)
		}
		a.say(do, words...)
	case "bridge":
		return a.bridge(do)
	case "wled":
		at := a.UI.Ask("Connect an LED strip", "Type the address of WLED on your home network. WLED shows it under Info.\n\nThis changes WLED’s settings for light from outside: it goes to the main segment, at full brightness and without a second gamma. That segment gets the strip’s whole length. Colors and effects stay.\n\nThen set the strip’s length in this window. No card can use the strip yet: a Real light card asks first."+a.System.Nearby, "192.168.1.30", "Connect")
		if at == "" {
			return false
		}
		a.say(do, "strip", "add", at)
	case "unstrip":
		if !a.UI.Sure("Forget the LED strip?", "Cards can’t play on it any more, and the list of cards you allowed goes too.\n\nWLED keeps its settings for light from outside. You can change them under Sync Interfaces in WLED.", "Cancel", "Forget") {
			return false
		}
		a.say(do, "strip", "forget")
	case "unbridge":
		if !a.UI.Sure("Forget the Hue Bridge?", "Cards can’t change your lamps any more, and the list of cards you allowed goes too.\n\nThen remove “hetu#home” from the connected apps in the Hue app, so its key stops working.", "Cancel", "Forget") {
			return false
		}
		a.say(do, "lights", "forget")
	case "scene":
		return a.scene(do, with)
	case "rendered":
		if list.Render != nil && filepath.IsAbs(list.Render.Pictures) {
			a.open(list.Render.Pictures)
		}
		return false
	case "handed":
		if list.Hands != nil && filepath.IsAbs(list.Hands.Folder) {
			a.open(list.Hands.Folder)
		}
		return false
	case "tooladd":
		return a.addTools(do)
	case "toolset":
		t, f, ok := toolField(list, with)
		if !ok {
			return false
		}
		v := a.UI.Ask("Set “"+f.Name+"” for "+t.Name, "It could name code, a file or an address, so your AI can’t choose it and never hears of it. The tool always gets what you type here.", f.Fixed, "Set")
		if v == "" {
			return false
		}
		a.say(do, "tools", "set", t.ID, f.Name, v)
	case "untool":
		if !a.UI.Sure("Remove this MCP server?", "Your AI can’t use its tools any more. The program itself stays on "+a.System.Here+".", "Cancel", "Remove") {
			return false
		}
		a.say(do, "tools", "remove", with)
	case "toollog":
		if list.Tools != nil && filepath.IsAbs(list.Tools.Log) {
			a.open(list.Tools.Log)
		}
		return false
	case "files":
		if filepath.IsAbs(list.Files) {
			a.open(list.Files)
		}
		return false
	case "mine":
		return a.mine(do, with, list)
	case "open":
		if hereOnly(now, list) && a.Boards != nil {
			return a.mine(do, "open", list)
		}
		at := list.Hetu
		if !strings.HasPrefix(at, "https://") && !strings.HasPrefix(at, "http://") {
			at = hetuAt
		}
		a.open(at)
		return false
	case "settings":
		a.UI.Settings()
		a.UI.Main(a.offerAwake)
		return false
	case "login":
		if err := a.UI.SetAtLogin(!a.UI.AtLogin()); err != nil {
			a.UI.Tell("That didn’t work", err.Error())
		}
		a.Draw()
		return false
	case "quit":
		a.quit(now)
		return false
	default:
		return false
	}
	return true
}

func (a *App) quit(now State) {
	if a.quitting {
		return
	}
	a.quitting = true
	defer func() { a.quitting = false }()
	if words := Leaving(now, a.System); words != "" && !a.UI.Sure("Quit anyway?", words+"\n\nThat stops when Hetu Client quits.", "Cancel", "Quit") {
		return
	}
	a.UI.Quit()
}

// stop passes on a press that ends something. The lights and the tools are also switched off in the settings, so the window shows it.
func (a *App) stop(do, what string, l List) bool {
	a.Service.Press(what)
	switch what {
	case "lights":
		a.run(do, func() error {
			var lamps, strip error
			if l.Lights != nil {
				lamps = a.Service.Do("lights", "off")
			}
			if l.Strip != nil {
				strip = a.Service.Do("strip", "off")
			}
			return errors.Join(lamps, strip)
		})
		return true
	case "tools":
		a.say(do, "tools", "off")
		return true
	}
	return false
}

func (a *App) pair(do string, again bool) bool {
	code := a.UI.Ask("Pair with your Hetu", "In Hetu, open Settings and press Add a computer. Type the code it shows, which works once, for ten minutes.\n\nIf this computer is ever lost, remove it there: whoever has it could show you false pages in a Browser card.", "ABCD-EFGH", "Pair")
	if code == "" {
		return false
	}
	_, list, _ := a.Service.Look()
	a.run(do, func() error {
		if again {
			words := []string{"forget"}
			if list.Hetu != "" { // the other Hetus stay
				words = append(words, list.Hetu)
			}
			if err := a.Service.Do(words...); err != nil {
				return err
			}
		}
		err := a.Service.Do(append([]string{"pair"}, strings.Fields(code)...)...)
		if err == nil {
			a.Service.Paired()
			a.Service.Refresh()
		}
		return err
	})
	return true
}

// Begin reads what is set and starts the service, unless nothing was chosen yet or it should stay paused.
func (a *App) Begin(paused bool) {
	go func() {
		list := a.Service.Refresh()
		switch {
		case !list.Paired && !list.Mine.On:
			a.UI.Main(a.UI.Settings) // the first time, there is only to choose how to use it
		case paused:
			a.Service.Stop()
		default:
			a.Service.Start()
		}
	}()
}

// Asleep gives the lamps back before the computer sleeps, when nobody could.
func (a *App) Asleep() { a.Service.Dark(2 * time.Second) }
