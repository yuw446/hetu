package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// Tools of MCP servers on this computer, for the AI that this person connected to their Hetu. mcp.go speaks with the servers.
//
// Hetu may be broken into, so all that counts is decided here: which servers there are, which of their tools are on, what may be put in, and
// whether someone at this computer has to say yes first. Hetu can neither add a server nor suggest one, and gets no command, path or message
// from one. In this first step a tool has to say of itself that it only looks. That's the server's claim: nothing here holds a program back.

// Tools is kept with the settings.
type Tools struct {
	Servers []ToolServer `json:"servers"`
	Off     bool         `json:"off,omitempty"`   // "Stop the Tools" was pressed. Until someone here undoes it, none can be used
	Count   int          `json:"count,omitempty"` // how many servers and tools got an ID. None is given out twice
}

type ToolServer struct {
	ID      string      `json:"id"`
	Name    string      `json:"name"`
	Command []string    `json:"command"`
	Older   bool        `json:"older,omitempty"` // it speaks MCP as it was before July 2026
	Tools   []KnownTool `json:"tools"`
}

// KnownTool is a tool as it was when someone here last looked. A tool that changed gets a new ID, and is off.
type KnownTool struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Title  string  `json:"title"`
	About  string  `json:"about,omitempty"`
	Looks  bool    `json:"looks,omitempty"`
	Fields []Field `json:"fields,omitempty"`
	Odd    string  `json:"odd,omitempty"`
	Ask    string  `json:"ask,omitempty"` // why it asks each time, by its own words
	Sum    string  `json:"sum"`
	On     bool    `json:"on,omitempty"`
	Free   bool    `json:"free,omitempty"` // used without a question
}

const (
	kindTool     = "tool"
	mostServers  = 10
	toolsDaily   = 100
	mostOffered  = 32 << 10 // bytes of all tools that are on: they go to Hetu in one post, with the models
	noFor        = 10 * time.Minute
	mostToolsLog = 1 << 20
)

// why a tool can't be switched on, or "".
func (t KnownTool) why() string {
	if t.Odd != "" {
		return t.Odd
	}
	if !t.Looks {
		return "It doesn’t say that it only looks"
	}
	for _, f := range t.Fields {
		if !f.Need || f.Fixed != nil || f.asked() {
			continue
		}
		if f.Reach {
			return "“" + f.Name + "” could name code, a file or an address. Set it here first"
		}
		return "This client can’t check “" + f.Name + "”"
	}
	return ""
}

// asksAlways: why it can't be let through without a question, or "". Lists of words miss things, so a text that Hetu writes is always
// seen by someone here first. Numbers, choices and what was set here may go through.
func (t KnownTool) asksAlways() string {
	if t.Ask != "" {
		return t.Ask
	}
	if slices.ContainsFunc(t.Fields, func(f Field) bool { return f.Kind == "text" && f.asked() }) {
		return asksText
	}
	return ""
}

// judge looks at the kept tools again with the lists of this version, which may know more words than the one that added them. It only makes
// them stricter, and has only the cut texts: before a use, the whole ones are judged too.
func (s *Settings) judge() {
	s.eachTool(func(t *KnownTool) {
		t.Ask = cmpOr(t.Ask, asksFor(t.Name, t.Title, t.About))
		for i := range t.Fields {
			f := &t.Fields[i]
			f.Reach = f.Reach || f.Kind == "text" && reaches(f.Name, f.About, "")
		}
	})
}

// stricter: whether this version finds more in the server's own words than was kept.
func (t KnownTool) stricter(now found) bool {
	return t.Ask == "" && now.Ask != "" || slices.ContainsFunc(now.Fields, func(f Field) bool {
		return f.Reach && slices.ContainsFunc(t.Fields, func(k Field) bool { return k.Name == f.Name && !k.Reach })
	})
}

// toolsHere: none on a computer that was paired before there were any.
func (s Settings) toolsHere() []ToolServer {
	if s.Tools == nil || !slices.Contains(s.May, kindTool) {
		return nil
	}
	return s.Tools.Servers
}

// tool finds one that may be used now.
func (s Settings) tool(id string) (ToolServer, KnownTool, bool) {
	for _, x := range s.toolsHere() {
		for _, t := range x.Tools {
			if t.ID == id && t.On && !s.Tools.Off && t.why() == "" {
				return x, t, true
			}
		}
	}
	return ToolServer{}, KnownTool{}, false
}

// OfferedField is what Hetu hears of a field.
type OfferedField struct {
	Name    string   `json:"name"`
	Kind    string   `json:"kind"`
	About   string   `json:"about,omitempty"`
	Need    bool     `json:"need,omitempty"`
	Choices []string `json:"choices,omitempty"`
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
	Most    int      `json:"most,omitempty"`
}

func offersOfTools(s Settings) (all []Offer) {
	for _, x := range s.toolsHere() {
		for _, t := range x.Tools {
			if t.On && t.why() == "" {
				all = append(all, offerOf(x, t, !s.Tools.Off))
			}
		}
	}
	return all
}

func offerOf(x ToolServer, t KnownTool, on bool) Offer {
	o := Offer{Engine: kindTool, ID: t.ID, Name: x.Name + ": " + t.Title, On: on, About: t.About, Asks: !t.Free || t.asksAlways() != "", Fields: []OfferedField{}}
	for _, f := range t.Fields {
		if f.asked() {
			o.Fields = append(o.Fields, OfferedField{f.Name, f.Kind, f.About, f.Need, f.Choices, f.Min, f.Max, f.Most})
		}
	}
	return o
}

// ---------- a use ----------

// using is the use under way. There is one at a time.
type using struct {
	tool string
	stop context.CancelCauseFunc
}

var errToolOff = Trouble{"That tool isn’t switched on at that computer.", true}

// takeTool is take, for these: they don't stand in line with the models, because someone may have to answer first.
func (c *client) takeTool(j *job) {
	if len(j.request) > maxDo {
		j.request = nil
	}
	c.mu.Lock()
	if c.jobs[j.id] != nil {
		c.mu.Unlock()
		return
	}
	busy := c.using != nil
	j.ctx, j.stop = context.WithCancelCause(c.ctx)
	ctx, stop := context.WithCancelCause(j.ctx)
	if c.jobs[j.id] = j; !busy {
		c.using = &using{j.what, stop}
	}
	c.mu.Unlock()
	if busy {
		stop(nil)
		c.say(j, said{Error: "Another tool is in use at that computer just now. Wait for its answer first.", Offline: true})
		return
	}
	c.say(j, said{Took: true})
	c.busy.Go(func() {
		defer stop(nil)
		c.doTool(ctx, j)
	})
}

func (c *client) doTool(ctx context.Context, j *job) {
	n := toolNote{At: time.Now().UTC().Format(time.RFC3339), ID: j.what}
	text, more, err := c.useTool(ctx, j, &n)
	n.Ended = "done"
	var why Trouble
	switch {
	case j.ctx.Err() != nil:
		n.Ended = "taken back"
	case ctx.Err() != nil && errors.As(context.Cause(ctx), &why), errors.As(err, &why):
		n.Ended, err = why.Text, why
	case err != nil:
		c.log("Something went wrong: %v", err)
		why = Trouble{"The program with that tool stopped or didn’t start.", false}
		n.Ended, err = why.Text, why
	}
	noteTool(n)
	c.change(func(s *State) { // which holds c.mu
		c.using, s.Using = nil, ""
	})
	if j.ctx.Err() != nil { // Hetu waits for nothing more
		return
	}
	if err != nil {
		c.say(j, said{Error: why.Text, Offline: why.Offline})
		return
	}
	for r := []rune(text); len(r) > 0; r = r[min(len(r), maxPiece):] {
		c.say(j, said{Text: string(r[:min(len(r), maxPiece)])})
	}
	c.say(j, said{Done: true, Tokens: &Tokens{}, Cut: more})
}

func (c *client) useTool(ctx context.Context, j *job, n *toolNote) (text string, more bool, err error) {
	s, err := load()
	if err != nil {
		return "", false, err
	}
	x, t, ok := s.tool(j.what)
	if !ok {
		return "", false, errToolOff
	}
	n.Server, n.Tool, n.Sum = x.Name, t.Name, t.Sum
	var r struct{ Args json.RawMessage }
	if len(j.request) > 0 && json.Unmarshal(j.request, &r) != nil {
		return "", false, Trouble{"The Hetu client didn’t understand that.", true}
	}
	args, lines, err := fill(t.Fields, r.Args)
	if err != nil {
		return "", false, err
	}
	n.Given = lines
	free := t.Free && t.asksAlways() == ""
	c.mu.Lock()
	left := time.Until(c.toolNoes[t.ID])
	c.mu.Unlock()
	if left > 0 && !free {
		return "", false, Trouble{"Someone at that computer said no to this tool a short while ago. Don’t ask again unless they want it.", true}
	}
	if err := countTool(); err != nil {
		return "", false, err
	}
	what := x.Name + ": " + t.Title
	if !free {
		asked := time.Now()
		_, err := c.question(ctx, j, func(s *State) { s.Tool, s.From, s.Given = visible(t.Title), visible(x.Name), lines })
		if err == nil || err == errNoYes {
			n.Asked, n.Yes, n.Secs = true, err == nil, time.Since(asked).Seconds()
		}
		if err == errNoYes {
			c.mu.Lock()
			c.toolNoes[t.ID] = time.Now().Add(noFor)
			c.mu.Unlock()
		}
		if err != nil {
			return "", false, err
		}
		if s, err = load(); err != nil { // it may have taken two minutes
			return "", false, err
		}
		if y, now, ok := s.tool(t.ID); !ok || now.Sum != t.Sum || !slices.Equal(y.Command, x.Command) {
			return "", false, errToolOff
		}
	}
	c.change(func(s *State) {
		s.Using = what
		if free {
			s.Used = fmt.Sprintf("Used at %s: %s", time.Now().Format("15:04"), what)
		}
	})
	ctx, stop := context.WithTimeoutCause(ctx, listFor+callFor, Trouble{"The tool took too long, so that computer stopped it.", false})
	defer stop()
	m, err := openServer(ctx, x.Command, x.Older)
	if err != nil {
		return "", false, orCause(ctx, err)
	}
	defer m.close()
	// It says again what it has, each time: a tool that isn't the one that was switched on isn't used.
	now, err := m.tools(ctx, x.Command)
	if err != nil {
		return "", false, orCause(ctx, err)
	}
	if !slices.ContainsFunc(now, func(f found) bool { return f.Name == t.Name && f.Sum == t.Sum && !t.stricter(f) }) {
		if err := alter(func(s *Settings) error {
			s.eachTool(func(k *KnownTool) {
				if k.ID == t.ID {
					k.On, k.Free = false, false
				}
			})
			return nil
		}); err != nil {
			return "", false, err
		}
		return "", false, Trouble{"That tool changed since it was switched on at that computer, so it’s off now. Someone there has to look at it again.", false}
	}
	ctx, end := context.WithTimeoutCause(ctx, callFor, Trouble{"The tool took too long, so that computer stopped it.", false})
	defer end()
	text, more, err = m.use(ctx, t.Name, args)
	n.Size = utf8.RuneCountInString(text)
	return text, more, orCause(ctx, err)
}

// orCause: a program that was stopped fails in many ways, and why it was stopped says more.
func orCause(ctx context.Context, err error) error {
	if err != nil && ctx.Err() != nil {
		return context.Cause(ctx)
	}
	return err
}

// endTool stops the use under way: always, or only if its tool isn't on any more.
func (c *client) endTool(always bool) {
	c.mu.Lock()
	u := c.using
	c.mu.Unlock()
	if u == nil {
		return
	}
	if !always {
		s, err := load()
		if _, _, ok := s.tool(u.tool); ok && err == nil {
			return
		}
	}
	u.stop(Trouble{"Stopped at that computer.", false})
}

// haltTools ends it and keeps the tools stopped, or a connected AI could just begin again.
func (c *client) haltTools() {
	c.endTool(true)
	if err := alter(func(s *Settings) error {
		if s.Tools != nil {
			s.Tools.Off = true
		}
		return nil
	}); err != nil {
		c.log("The tools couldn’t be stopped for good: %v", err)
	}
}

func countTool() error {
	return changePlan(func(p *Plan) error {
		if p.Tools >= toolsDaily {
			return Trouble{fmt.Sprintf("Tools at that computer were used %d times today, which is the most.", toolsDaily), true}
		}
		p.Tools++
		return nil
	})
}

// ---------- this computer's own log ----------

// toolNote is a line of it: what was asked, what someone said to it and how fast, and how it ended. Hetu never sees it.
type toolNote struct {
	At     string   `json:"at"`
	ID     string   `json:"id"`
	Server string   `json:"server,omitempty"`
	Tool   string   `json:"tool,omitempty"`
	Sum    string   `json:"sum,omitempty"`
	Given  []string `json:"given,omitempty"`
	Asked  bool     `json:"asked,omitempty"`
	Yes    bool     `json:"yes,omitempty"`
	Secs   float64  `json:"secs,omitempty"`
	Ended  string   `json:"ended"`
	Size   int      `json:"size,omitempty"` // characters it gave
}

func toolsLog() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "tools.jsonl"), err
}

func noteTool(n toolNote) {
	file, err := toolsLog()
	if err != nil {
		return
	}
	if info, err := os.Stat(file); err == nil && info.Size() > mostToolsLog {
		_ = os.Rename(file, file+".old")
	}
	f, err := os.OpenFile(file, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	b, _ := json.Marshal(n)
	_, _ = f.Write(append(b, '\n'))
}

func toolNotes() (all []toolNote) {
	file, err := toolsLog()
	if err != nil {
		return nil
	}
	f, err := os.Open(file)
	if err != nil {
		return nil
	}
	defer f.Close()
	lines := bufio.NewScanner(f)
	lines.Buffer(nil, 1<<20)
	for lines.Scan() {
		var n toolNote
		if json.Unmarshal(lines.Bytes(), &n) == nil {
			all = append(all, n)
		}
	}
	return all
}

// habit is how often a tool asked and how fast it got a yes: a yes within a second or two, every time, is a question nobody reads.
func habit(all []toolNote, id string) string {
	asked, secs := 0, []float64{}
	for _, n := range all {
		if n.ID == id && n.Asked {
			if asked++; n.Yes {
				secs = append(secs, n.Secs)
			}
		}
	}
	if asked == 0 {
		return ""
	}
	if len(secs) == 0 {
		return fmt.Sprintf("asked %d×, never a yes", asked)
	}
	slices.Sort(secs)
	return fmt.Sprintf("asked %d×, %d× yes, in about %.0f s", asked, len(secs), secs[len(secs)/2])
}

func forgetToolsLog() error {
	file, err := toolsLog()
	if err != nil {
		return err
	}
	for _, at := range []string{file, file + ".old"} {
		if e := os.Remove(at); e != nil && !errors.Is(e, fs.ErrNotExist) {
			err = e
		}
	}
	return err
}

// ---------- what someone does here ----------

const toolsHelp = `Say one of these:
  tools add <program> <words…>       add an MCP server: its program with the full path, as it is written in that server’s instructions
  tools look <server>                read again which tools it has
  tools use <tool> on|off            let the AI you connected to Hetu use a tool, after a question here each time
  tools free <tool> on|off           let it use the tool without a question
  tools set <tool> <field> <value>   fix what goes in a field. Hetu never hears of it
  tools unset <tool> <field>         take that back
  tools remove <server>              forget a server
  tools off                          stop all tools, and keep them stopped
  tools on                           let them be used again
  tools log                          what was used, and how often each tool asked`

func (s *Settings) eachTool(f func(*KnownTool)) {
	if s.Tools == nil {
		return
	}
	for i := range s.Tools.Servers {
		for k := range s.Tools.Servers[i].Tools {
			f(&s.Tools.Servers[i].Tools[k])
		}
	}
}

func setTools(ctx context.Context, s Settings, args []string) error {
	if len(args) == 0 {
		showTools(s)
		return nil
	}
	what, args := args[0], args[1:]
	if what == "log" {
		showToolsLog(s)
		return nil
	}
	if !slices.Contains(s.May, kindTool) {
		return errors.New("This computer was paired with Hetu before there were tools. Pair it with Hetu again first.")
	}
	switch {
	case what == "add" && len(args) > 0:
		return addServer(ctx, s, args)
	case what == "look" && len(args) == 1:
		return lookAgain(ctx, s, args[0])
	case what == "remove" && len(args) == 1:
		return alter(func(now *Settings) error {
			if now.Tools == nil || !slices.ContainsFunc(now.Tools.Servers, func(x ToolServer) bool { return x.ID == args[0] }) {
				return errors.New("There’s no server by that name. “tools” alone lists them.")
			}
			now.Tools.Servers = slices.DeleteFunc(now.Tools.Servers, func(x ToolServer) bool { return x.ID == args[0] })
			return nil
		})
	case (what == "on" || what == "off") && len(args) == 0:
		return alter(func(now *Settings) error {
			if now.Tools == nil {
				return errors.New("There are no tools yet.")
			}
			now.Tools.Off = what == "off"
			return nil
		})
	case (what == "use" || what == "free") && len(args) == 2 && (args[1] == "on" || args[1] == "off"), what == "set" && len(args) == 3, what == "unset" && len(args) == 2:
		return alter(func(now *Settings) error {
			err := errors.New("There’s no tool by that name. “tools” alone lists them.")
			now.eachTool(func(t *KnownTool) {
				if t.ID == args[0] {
					err = t.set(what, args[1:])
				}
			})
			if err != nil {
				return err
			}
			if b, _ := json.Marshal(offersOfTools(*now)); len(b) > mostOffered {
				return errors.New("Those are more tools than fit. Switch one off first.")
			}
			return nil
		})
	}
	return errors.New(toolsHelp)
}

func (t *KnownTool) set(what string, with []string) error {
	switch what {
	case "use":
		if with[0] == "on" && t.why() != "" {
			return fmt.Errorf("%s can’t be used. %s.", t.Title, t.why())
		}
		if t.On = with[0] == "on"; !t.On {
			t.Free = false
		}
	case "free":
		if with[0] == "on" && !t.On {
			return errors.New("Switch the tool on first.")
		}
		if why := t.asksAlways(); with[0] == "on" && why != "" {
			return fmt.Errorf("%s asks each time: %s.", t.Title, why)
		}
		t.Free = with[0] == "on"
	default:
		i := slices.IndexFunc(t.Fields, func(f Field) bool { return f.Name == with[0] })
		if i < 0 || t.Fields[i].Kind == "" {
			return errors.New("That tool has no such field that can be set.")
		}
		f := &t.Fields[i]
		f.Fixed = nil
		if what == "set" {
			raw, _ := json.Marshal(with[1])
			if f.Kind == "number" || f.Kind == "whole" || f.Kind == "yes" {
				raw = json.RawMessage(with[1])
			}
			x, err := f.check(raw)
			if err != nil {
				return err
			}
			if f.Fixed, err = json.Marshal(x); err != nil {
				return err
			}
		}
		t.On, t.Free = t.On && t.why() == "", false // what was let through without a question was another use
	}
	return nil
}

func nameOf(command []string) string {
	name := strings.TrimSuffix(filepath.Base(command[0]), ".exe")
	if name == "npx" || name == "uvx" || strings.HasPrefix(name, "python") || name == "node" {
		for _, a := range command[1:] {
			if !strings.HasPrefix(a, "-") {
				a = strings.TrimSuffix(filepath.Base(a), filepath.Ext(a))
				if i := strings.LastIndexAny(a, "@="); i > 0 {
					a = strings.TrimRight(a[:i], "=")
				}
				name = a
				break
			}
		}
	}
	return cmpOr(oneLine(name, 40), "Server")
}

func listTools(ctx context.Context, command []string) (now []found, older bool, err error) {
	ctx, stop := context.WithTimeoutCause(ctx, listFor, Trouble{"That program didn’t answer as an MCP server.", true})
	defer stop()
	m, err := openServer(ctx, command, false)
	if err == nil {
		defer m.close()
		now, err = m.tools(ctx, command)
		older = m.older
	}
	if err = orCause(ctx, err); err != nil {
		if errors.Is(err, errServerGone) {
			err = errors.New("That program ended without answering as an MCP server. Try the command in Terminal first.")
		}
		return nil, false, err
	}
	return now, older, nil
}

func addServer(ctx context.Context, s Settings, command []string) error {
	if err := checkCommand(command); err != nil {
		return err
	}
	may := func(s *Settings) error {
		if s.Tools == nil {
			return nil
		}
		if len(s.Tools.Servers) >= mostServers {
			return fmt.Errorf("%d servers is the most. Remove one first.", mostServers)
		}
		if slices.ContainsFunc(s.Tools.Servers, func(x ToolServer) bool { return slices.Equal(x.Command, command) }) {
			return errors.New("That server is here already.")
		}
		return nil
	}
	if err := may(&s); err != nil {
		return err
	}
	now, older, err := listTools(ctx, command)
	if err != nil {
		return err
	}
	name := nameOf(command)
	err = alter(func(a *Settings) error {
		if a.ID != s.ID || !slices.Contains(a.May, kindTool) {
			return errForgotten
		}
		if err := may(a); err != nil {
			return err
		}
		if a.Tools == nil {
			a.Tools = &Tools{Servers: []ToolServer{}}
		}
		a.Tools.Count++
		x := ToolServer{ID: fmt.Sprintf("server-%d", a.Tools.Count), Name: name, Command: command, Older: older}
		a.Tools.know(&x, now)
		a.Tools.Servers = append(a.Tools.Servers, x)
		return nil
	})
	if err == nil {
		show("%s has %d %s. None is on yet.", name, len(now), plural(len(now), "tool"))
	}
	return err
}

func lookAgain(ctx context.Context, s Settings, id string) error {
	none := errors.New("There’s no server by that name. “tools” alone lists them.")
	if s.Tools == nil {
		return none
	}
	i := slices.IndexFunc(s.Tools.Servers, func(x ToolServer) bool { return x.ID == id })
	if i < 0 {
		return none
	}
	was := s.Tools.Servers[i]
	now, older, err := listTools(ctx, was.Command)
	if err != nil {
		return err
	}
	return alter(func(a *Settings) error {
		if a.Tools != nil {
			for i := range a.Tools.Servers {
				if x := &a.Tools.Servers[i]; x.ID == id && slices.Equal(x.Command, was.Command) {
					x.Older = older
					a.Tools.know(x, now)
					show("%s has %d %s.", x.Name, len(now), plural(len(now), "tool"))
					return nil
				}
			}
		}
		return none
	})
}

// know takes the tools a server has now. One that is the same as before keeps what was said about it here.
func (all *Tools) know(x *ToolServer, now []found) {
	had := x.Tools
	x.Tools = []KnownTool{}
	for _, f := range now {
		if i := slices.IndexFunc(had, func(h KnownTool) bool { return h.Name == f.Name && h.Sum == f.Sum }); i >= 0 {
			h := had[i]
			for k := range f.Fields { // the same tool, as this version reads it
				if j := slices.IndexFunc(h.Fields, func(o Field) bool { return o.Name == f.Fields[k].Name }); j >= 0 {
					f.Fields[k].Fixed = h.Fields[j].Fixed
				}
			}
			h.Fields, h.Odd, h.Ask = f.Fields, f.Why, f.Ask
			h.On = h.On && h.why() == ""
			h.Free = h.Free && h.On && h.asksAlways() == ""
			x.Tools = append(x.Tools, h)
			continue
		}
		all.Count++
		x.Tools = append(x.Tools, KnownTool{ID: fmt.Sprintf("tool-%d", all.Count), Name: f.Name, Title: f.Title, About: f.About, Looks: f.Looks, Fields: f.Fields, Odd: f.Why, Ask: f.Ask, Sum: f.Sum})
	}
}

func showTools(s Settings) {
	if s.Tools == nil || len(s.Tools.Servers) == 0 {
		show("No MCP server is added yet.\n\n%s", toolsHelp)
		return
	}
	if s.Tools.Off {
		show("The tools are stopped. “tools on” lets them be used again.\n")
	}
	notes := toolNotes()
	for _, x := range s.Tools.Servers {
		show("%s (%s)\n  %s", x.Name, x.ID, visible(strings.Join(x.Command, " ")))
		for _, t := range x.Tools {
			mark, more := "[   ]", ""
			if t.On {
				mark, more = "[on ]", ", asks each time"
			}
			if t.On && t.Free {
				more = ", used without a question"
			}
			if h := habit(notes, t.ID); h != "" {
				more += ", " + h
			}
			if why := t.why(); why != "" {
				more = ". " + why
			}
			show("  %s %s  %s%s", mark, t.ID, t.Title, more)
			for _, f := range t.Fields {
				switch {
				case f.Fixed != nil:
					show("           %s is set to %s", f.Name, visible(string(f.Fixed)))
				case !f.asked():
					show("           %s is left out", f.Name)
				case f.Kind == "text":
					show("           %s takes any text", f.Name)
				}
			}
		}
	}
}

func showToolsLog(s Settings) {
	all := toolNotes()
	if len(all) == 0 {
		show("No tool was used yet.")
		return
	}
	for _, n := range all[max(0, len(all)-20):] {
		show("%s  %s: %s  %s", n.At, n.Server, n.Tool, n.Ended)
		for _, l := range n.Given {
			show("    %s", l)
		}
	}
	s.eachTool(func(t *KnownTool) {
		if h := habit(all, t.ID); h != "" {
			show("%s %s", t.Title, h)
		}
	})
}

// toolsForFront is all of it but the texts nobody needs in a menu.
func (s Settings) toolsForFront() any {
	if s.Tools == nil {
		return nil
	}
	type field struct {
		Name  string `json:"name"`
		Fixed string `json:"fixed,omitempty"`
	}
	type tool struct {
		ID     string  `json:"id"`
		Name   string  `json:"name"`
		Why    string  `json:"why,omitempty"`
		Habit  string  `json:"habit,omitempty"`
		On     bool    `json:"on"`
		Free   bool    `json:"free"`
		Always string  `json:"always"` // why it asks each time, whatever is chosen
		Set    []field `json:"set"`    // what can be set here, because Hetu may not fill it in
	}
	type server struct {
		ID    string `json:"id"`
		Name  string `json:"name"`
		Tools []tool `json:"tools"`
	}
	notes, all := toolNotes(), []server{}
	for _, x := range s.Tools.Servers {
		v := server{x.ID, visible(x.Name), []tool{}}
		for _, t := range x.Tools {
			w := tool{t.ID, visible(t.Title), t.why(), habit(notes, t.ID), t.On, t.Free, t.asksAlways(), []field{}}
			for _, f := range t.Fields {
				if f.Reach && t.Looks && t.Odd == "" {
					w.Set = append(w.Set, field{visible(f.Name), visible(string(f.Fixed))})
				}
			}
			v.Tools = append(v.Tools, w)
		}
		all = append(all, v)
	}
	log, _ := toolsLog()
	if len(notes) == 0 {
		log = ""
	}
	return map[string]any{"servers": all, "off": s.Tools.Off, "log": log}
}
