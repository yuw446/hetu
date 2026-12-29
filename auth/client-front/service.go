// Package front is what the apps with an icon share: the Mac's (../client-mac) and Windows' (win). It runs the service in ../client-go as a
// program of its own and talks to it over its input and output, so nothing listens on the computer. It decides what the menu and the Settings
// window hold; the apps only draw that and pass on what was pressed. It's tested on any system: go test .
package front

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"time"
)

// State is a line the service writes for each change: see State in ../client-go/line.go.
type State struct {
	State, Name, Model, Newer string
	Ready                     bool // the newer version can be put in place from here

	Line    int    // answers that are under way or wait their turn
	Back    int    // parts of files that Hetu is getting from here
	Hand    int    // files for an AI that are on their way here
	Live    int    // browsers that are open
	Host    string // whose page it shows
	Draws   bool   // the question is whether to draw a card here for another screen
	Drawn   string // the card that is drawn here now
	Ask     int    // the number of a question: may Hetu open a browser here?
	Allowed bool   // it opens without one, until midnight
	Held    bool   // it asked too often, and may not until someone here lets it

	By, Link string // who asks that question, as Hetu calls it, and the address of its card there

	File, Size, In string // the question is whether to open this file, of this size, in this program
	Still          bool   // or to render one picture of it with that program
	Card, Lamps    string // the question is whether this card may change these lamps
	Lights         string // the card that changes them now
	Strip          string // the card that plays on the LED strip now
	Files          []Opened
	Unsent         int    // files that ended with a save Hetu doesn't have
	Last           string // what opened without a question

	For    string  // the other Hetu that Model answers, if it isn't the main one
	Others []Other // the lines to Hetus beside the main one

	Tool, From string   // the question is whether this tool of this MCP server may be used
	Given      []string // with this, a line for each field. Nothing is cut off, and odd characters are written out
	Using      string   // the one in use now
	Used       string   // the last one that was used without a question

	Show int // Hetu asks to open Settings at the number of answers in chats: which time this is

	Agents int // answers Claude Code is working on, in cards’ chats and about boards

	Scene     *Asked // the question is whether to render this
	Rendering string // what Blender renders now, and how far it is: "Valley, 12 of 40 frames"

	Lent string // whom a picture is made for now, as they're called here

	Google string // what Google is asked for now: "a picture"
	Agreed bool   // Hetu has a yes for this computer’s code

	Travel string // the last day of travel mode, while it's on: 2027-01-04

	News []News // the last things to show a notification for
}

// Asked is a render that Hetu asks for: frames First to Last of a scene, for so many hours at most.
type Asked struct {
	Name                           string
	First, Last, Wide, High, Hours int
	Sends                          bool // and its pictures may go to Hetu
}

// Other is the line to a Hetu beside the main one.
type Other struct{ Host, State string }

// Hetu is one beside the main one. It gets the models ticked for it, which run on this computer, and nothing else.
type Hetu struct {
	Host, Address string
	On            bool
	Gone          bool // it removed this computer
	Used, Daily   int  // answers today, and the most
	Models        []struct {
		Model string
		On    bool
	}
}

// Opened is a file from a File card that is open in a program here.
type Opened struct {
	Job, Name, In string
	Saves         int
	Note          string // what went wrong with the last save
}

// Lights is the Hue Bridge this computer is connected to, and what cards may do with its lamps.
type Lights struct {
	Bridge string // its ID, to compare
	Lamps  []Program
	Most   int // percent
	Night  bool
	Off    bool // stopped here, until someone lets cards use them again
	Cards  []Program
}

// Strip is the LED strip with WLED this computer may play light on.
type Strip struct {
	Name         string
	Blocks, Most int  // Most in percent
	Off          bool // stopped here, until someone lets cards use it again
	Cards        []Program
}

// Tools is the MCP servers someone added on this computer, and what the AI connected to Hetu may use of them.
type Tools struct {
	Servers []ToolServer
	Off     bool   // stopped here, until someone lets them be used again
	Log     string // where this computer keeps what was used, once there is something
}

type ToolServer struct {
	ID, Name string
	Tools    []Tool
}

type Tool struct {
	ID, Name, Why string // Why: it can't be switched on
	Habit         string // how often it asked, and how fast someone said yes
	On, Free      bool   // Free: it's used without a question
	Always        string // why it asks each time, whatever is chosen
	Set           []ToolField
}

// ToolField is one that Hetu may not fill in. It can be set here.
type ToolField struct{ Name, Fixed string }

// Program is one that may get files, if it's switched on.
type Program struct {
	ID, Name string
	On       bool
}

// Model is one for the list, from "models --json".
type Model struct {
	Place, Model           string
	Sees, Away, Shared, On bool
	Makes                  bool // pictures

	Joins   int     // that many at once
	Brushes []Brush // the models that can
	Brush   string  // the file of the one in use
	Why     string  // it can't be used as it's set
}

// Google is whether Google's AIs may be asked through this computer, how often in a day, and how often they were.
type Google struct {
	On                                 bool
	Code                               string // to compare with the one in Hetu's Settings
	Pictures, Texts, Clips             int
	MadePictures, MadeTexts, MadeClips int
}

// Painter is a model that makes pictures with a PC's graphics card, what to know of it, and why it can't be used here, if it can't.
// When it can, it's among the Models too.
type Painter struct{ Name, About, Why string }

// Brush is a model in Draw Things that joins pictures.
type Brush struct{ Name, File string }

// Agent is which Claude models may answer in cards' chats here, and how often.
type Agent struct {
	Account              string // the one for Work, as it's shown. Empty: none was chosen
	Models               []Program
	Chats, Looks         int // the most a day
	UsedChats, UsedLooks int
}

type List struct {
	Paired      bool
	Work        bool // paired with Work: work.go
	Name, Hetu  string
	Others      []Hetu
	Keep, Quick bool
	Models      []Model

	Daily, Used int // answers a day from the Claude plan: the most, and so far
	Full        bool

	Pictures, Made int // a day, made on this computer: the most, and so far

	Painters []Painter // what makes pictures with the graphics card

	Travel *Travel // Browser cards opened from afar. nil: this version can't

	Cards, Draws, MayDraw bool // whether heavy cards may be drawn here for another screen, whether this computer can, and whether it was paired for it

	Browser, Browses bool // whether Browser cards may open a browser here, and whether this version can

	BrowserReads, MayRead bool // whether agents may read a page there that their owner lets them, and whether this computer was paired for it

	Opens   []Program // the ones on this computer
	MayOpen bool      // whether this computer was paired for it
	Files   string    // where the copies are

	Lights   *Lights
	Strip    *Strip
	MayLight bool // whether this computer was paired for it

	Tools   *Tools
	MayTool bool // whether this computer was paired for it

	Render *Render // Blender renders for the AI. nil: this version can't, or the computer wasn't paired for it

	Agent    *Agent   // Claude Code for cards’ chats. nil: this client can’t do it
	MayAgent bool     // whether Hetu lets this computer do it
	Lacks    []string // what this version could do and this computer wasn’t paired for

	Google *Google // nil: this version can't ask it

	Boards bool   // whether copies of boards are kept here
	Kept   int    // how many
	Unsent int    // how many of them were changed here, with changes that Hetu doesn't have yet
	Home   string // where

	Mine Mine // boards that live here without an account

	Figures bool // whether Hetu is told how this computer is doing
	Plans   bool // and how much of the AI subscriptions signed in here is used

	Awake *Awake // keeping this computer awake: awake.go

	News []string // the kinds of notifications that are on: yes, done, answer

	Copies *struct{ GB int } // of the large files in notes, kept here: at most so many GB. nil: off

	Lend *Lend // pictures for friends. nil: not on this system

	Hands *Hands // files from cards, put here for an AI that asks for them. nil: not on this system
}

// Lend is whether pictures are made here for friends, how many a day for all of them, and the folder with what they wrote and got.
type Lend struct {
	On               bool
	Why              string // it can't be done now
	Most, Used, Kept int
	Folder           string
}

// Hands is whether files are put here for an AI, the ones that are there now, the newest first, and their folder.
type Hands struct {
	On     bool
	Folder string
	Files  []struct{ Called, Name, Size string }
}

// Render is the scenes someone added here, and why Blender can't render them, if it can't.
type Render struct {
	Why      string
	Pictures string // the folder they go to
	Sends    bool   // they may go to Hetu too, with a yes to each render
	Scenes   []struct {
		Name                    string
		First, Last, Wide, High int
	}
}

const claudeCode = "Claude Code" // the place of the models that use a plan: ../client-go/claude.go

const again = 5 * time.Second // before a service that broke is started again

// Service is the program in the background. Changed is called, on any goroutine, when Now or List has something new.
type Service struct {
	Path    string
	Args    []string // before the service's own
	Changed func()
	Prepare func(*exec.Cmd) // hides its window, on Windows
	Shows   bool            // the app can open its Settings when State.Show asks: Aside

	mu     sync.Mutex
	now    State
	list   List
	wanted bool // should it run?
	take   bool // in place of one that runs elsewhere here
	alone  bool // its Hetu removed this computer, so it runs only for the boards that live here
	run    int  // which start this is, so an old one that ends late changes nothing
	in     io.WriteCloser
}

func (s *Service) command(args ...string) *exec.Cmd {
	c := exec.Command(s.Path, slices.Concat(s.Args, args)...)
	if s.Prepare != nil {
		s.Prepare(c)
	}
	return c
}

func (s *Service) Look() (State, List, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.now, s.list, s.wanted
}

// Start runs the service and keeps it running until Stop. One that was removed or replaced stays stopped.
func (s *Service) Start() { s.start(false) }

// Take is Start in place of a client that runs elsewhere on this computer.
func (s *Service) Take() { s.start(true) }

func (s *Service) start(take bool) {
	s.mu.Lock()
	s.wanted, s.take, s.alone = true, take, false
	s.run++
	run := s.run
	s.now = State{State: "connecting", Name: s.now.Name}
	s.mu.Unlock()
	s.Changed()
	go func() {
		for s.once(run) {
			time.Sleep(again)
		}
	}()
}

func (s *Service) current(run int) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.wanted && s.run == run
}

// longest is the longest line the service may say: a question holds a tool's values whole.
const longest = 4 << 20

// once runs the service until it ends. It says whether to run it again.
func (s *Service) once(run int) bool {
	words := []string{"start", "--front"}
	s.mu.Lock()
	if s.take {
		words = append(words, "--take")
		s.take = false // once
	}
	if s.alone {
		words = append(words, "--alone")
	}
	s.mu.Unlock()
	c := s.command(words...)
	in, err := c.StdinPipe()
	if err != nil {
		return s.current(run)
	}
	out, err := c.StdoutPipe()
	if err != nil {
		return s.current(run)
	}
	s.mu.Lock()
	if !s.wanted || s.run != run {
		s.mu.Unlock()
		return false
	}
	err = c.Start()
	if err == nil {
		s.in = in
		if s.Shows {
			_, _ = io.WriteString(in, "shows\n")
		}
	}
	s.mu.Unlock()
	if err != nil {
		s.put(run, State{State: "broken"})
		return s.current(run)
	}
	last := State{}
	lines := bufio.NewScanner(out)
	lines.Buffer(nil, longest)
	for lines.Scan() {
		var st State
		if json.Unmarshal(lines.Bytes(), &st) == nil && st.State != "" {
			last = st
			s.put(run, st)
		}
	}
	if lines.Err() != nil { // it can't be heard any more, so it has to end: then it's started again
		_ = in.Close()
		_ = out.Close()
		defer time.AfterFunc(10*time.Second, func() { _ = c.Process.Kill() }).Stop()
	}
	_ = c.Wait()
	if last.State == "removed" || last.State == "replaced" {
		s.mu.Lock()
		if s.run == run && last.State == "removed" && s.list.Mine.On && !s.alone {
			s.alone = true
			s.mu.Unlock()
			return s.current(run)
		}
		if s.run == run {
			s.wanted = false
		}
		s.mu.Unlock()
		s.Changed()
		return false
	}
	s.put(run, State{State: "broken", Name: last.Name})
	return s.current(run)
}

// Paired is for after a pairing. A service that ran for the boards here alone goes on with that Hetu by itself, so it isn't started twice.
func (s *Service) Paired() {
	s.mu.Lock()
	goesOn := s.wanted && alone(s.now)
	if s.alone = false; goesOn {
		s.now = State{State: "connecting"}
	}
	s.mu.Unlock()
	if goesOn {
		s.Changed()
	} else {
		s.Start()
	}
}

// Update is the command for a newer version. Without a Hetu, the service asks where every app without one does.
func (s *Service) Update(words ...string) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	words = append([]string{"update"}, words...)
	if alone(s.now) {
		words = append(words, "--alone")
	}
	return words
}

func (s *Service) put(run int, st State) {
	s.mu.Lock()
	ours := s.wanted && s.run == run
	if ours {
		s.now = st
	}
	s.mu.Unlock()
	if ours {
		s.Changed()
	}
}

// Stop ends it: the service stops by itself when its input closes.
func (s *Service) Stop() {
	s.mu.Lock()
	s.wanted = false
	s.run++
	s.now = State{State: "paused", Name: s.now.Name}
	if s.in != nil {
		_ = s.in.Close()
		s.in = nil
	}
	s.mu.Unlock()
	s.Changed()
}

// Press passes on what someone pressed: "stop", "close", "agents", "lights", "tools", "asleep", "awake", "ask", "end" with a file's job, or an answer such as "once 3". See stay in ../client-go/line.go.
func (s *Service) Press(what string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.in != nil {
		_, _ = io.WriteString(s.in, what+"\n")
	}
}

// Dark gives the lamps and the strip back and waits for that, but not for long: it’s about to sleep. No card gets them until "awake".
func (s *Service) Dark(most time.Duration) {
	s.Press("asleep")
	for until := time.Now().Add(most); time.Now().Before(until); time.Sleep(20 * time.Millisecond) {
		if now, _, _ := s.Look(); now.Lights == "" && now.Strip == "" {
			return
		}
	}
}

// Do runs one of the service's commands. An error has its words for the person.
func (s *Service) Do(args ...string) error {
	c := s.command(args...)
	var words strings.Builder
	c.Stderr = &words
	if err := c.Run(); err != nil {
		if text := strings.TrimSpace(words.String()); text != "" {
			return errors.New(text)
		}
		return err
	}
	return nil
}

// Get runs one that answers in JSON.
func (s *Service) Get(into any, args ...string) error {
	c := s.command(args...)
	var words strings.Builder
	c.Stderr = &words
	b, err := c.Output()
	if text := strings.TrimSpace(words.String()); err != nil && text != "" {
		return errors.New(text)
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(b, into)
}

// Refresh reads which models there are and what is shared. What was known stays if that fails.
func (s *Service) Refresh() List {
	l, err := s.Read()
	if err != nil {
		_, l, _ = s.Look()
	}
	return l
}

// Read is Refresh for when only what is true now will do.
func (s *Service) Read() (l List, err error) {
	b, err := s.command("models", "--json").Output()
	if err != nil {
		return l, err
	}
	if err := json.Unmarshal(b, &l); err != nil {
		return List{}, err
	}
	s.mu.Lock()
	s.list = l
	s.mu.Unlock()
	s.Changed()
	return l, nil
}
