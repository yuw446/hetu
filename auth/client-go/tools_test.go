package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// This test program is also the pretend MCP server that the tests start.
// asStill plays the watcher or Blender for one picture, where those are tested: still_test.go.
var asStill func() bool

func TestMain(m *testing.M) {
	if len(os.Args) == 4 && os.Args[1] == "pretend-mcp" {
		pretendMCP(os.Args[2], os.Args[3])
		return
	}
	if asStill != nil && asStill() {
		return
	}
	if len(os.Args) > 5 && os.Args[1] == "--background" {
		pretendBlender(os.Args[2:])
	}
	os.Exit(m.Run())
}

const (
	sceneTool  = `{"name":"get_scene","description":"What is in the scene","annotations":{"readOnlyHint":true},"inputSchema":{"type":"object","properties":{"kind":{"type":"string","enum":["mesh","light"]},"most":{"type":"integer","minimum":1,"maximum":9},"about":{"type":"string","maxLength":2000},"file_path":{"type":"string"}},"required":["kind"]}}`
	readTool1  = `{"name":"read_note","annotations":{"readOnlyHint":true},"inputSchema":{"type":"object","properties":{"path":{"type":"string"}},"required":["path"]}}`
	runTool    = `{"name":"run_python","inputSchema":{"type":"object","properties":{"code":{"type":"string"}},"required":["code"]}}`
	countTool1 = `{"name":"count_lamps","annotations":{"readOnlyHint":true},"inputSchema":{"type":"object","properties":{"most":{"type":"integer"}}}}`
	shotTool   = `{"name":"get_screenshot","annotations":{"readOnlyHint":true},"inputSchema":{"type":"object","properties":{}}}`
)

// pretendMCP speaks as its generation says. In dir, "tools" is what it has, "does" is how it answers a use, and "heard" gets all it's told.
func pretendMCP(generation, dir string) {
	read := func(name string) string { b, _ := os.ReadFile(filepath.Join(dir, name)); return string(b) }
	heard, _ := os.OpenFile(filepath.Join(dir, "heard"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	cwd, _ := os.Getwd()
	fmt.Fprintf(heard, "started in %s with %s\n", cwd, strings.Join(os.Environ(), " "))
	greeted := false
	lines := bufio.NewScanner(os.Stdin)
	for lines.Scan() {
		fmt.Fprintln(heard, lines.Text())
		var d struct {
			ID     json.RawMessage
			Method string
			Params struct {
				Name string
				Meta map[string]any `json:"_meta"`
			}
		}
		_ = json.Unmarshal(lines.Bytes(), &d)
		say := func(result string) { fmt.Printf(`{"jsonrpc":"2.0","id":%s,"result":%s}`+"\n", d.ID, result) }
		no := func(code int, more string) {
			fmt.Printf(`{"jsonrpc":"2.0","id":%s,"error":{"code":%d,"message":"no"%s}}`+"\n", d.ID, code, more)
		}
		modern := generation == "modern" || generation == "slow"
		switch {
		case d.Method == "server/discover":
			switch generation {
			case "silent":
			case "dies":
				return
			case "future":
				no(-32022, `,"data":{"supported":["2031-01-01"]}`)
			case "slow":
				time.Sleep(400 * time.Millisecond)
				say(`{"supportedVersions":["2026-07-28"]}`)
			case "modern":
				fmt.Println("Starting the server!")
				say(`{"supportedVersions":["2026-07-28"]}`)
			default:
				no(-32601, "")
			}
		case d.Method == "initialize" && !modern:
			greeted = true
			say(`{"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"x","version":"1"}}`)
		case len(d.ID) == 0 || d.Method == "":
		case modern && d.Params.Meta["io.modelcontextprotocol/protocolVersion"] != mcpVersion, !modern && !greeted:
			no(-32600, "")
		case d.Method == "tools/list":
			say(`{"tools":[` + read("tools") + `]}`)
		case d.Method == "tools/call":
			switch does := read("does"); does {
			case "":
				say(`{"content":[{"type":"text","text":"3 lamps"},{"type":"image","data":"AAAA"}]}`)
			case "hang":
			case "end":
				return
			case "asks back":
				say(`{"resultType":"input_required"}`)
			case "samples":
				fmt.Println(`{"jsonrpc":"2.0","id":"s1","method":"sampling/createMessage","params":{}}`)
				lines.Scan()
				fmt.Fprintln(heard, lines.Text())
				say(`{"content":[{"type":"text","text":"after all"}]}`)
			case "floods":
				say(`{"content":[{"type":"text","text":"` + strings.Repeat("é", maxAnswer+5) + `"}]}`)
			case "one long line":
				fmt.Println(strings.Repeat("x", maxToolLine+9))
			case "fails":
				say(`{"isError":true,"content":[{"type":"text","text":"no scene\nis open"}]}`)
			}
		default:
			no(-32601, "")
		}
	}
	fmt.Fprintln(heard, "ended")
}

type toolServer struct {
	dir     string
	command []string
}

func (p toolServer) put(name, text string) {
	_ = os.WriteFile(filepath.Join(p.dir, name), []byte(text), 0o600)
}
func (p toolServer) heard() string {
	b, _ := os.ReadFile(filepath.Join(p.dir, "heard"))
	return string(b)
}

func startPretend(t *testing.T, generation string) toolServer {
	me, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	p := toolServer{t.TempDir(), nil}
	p.command = []string{me, "pretend-mcp", generation, p.dir}
	p.put("tools", strings.Join([]string{sceneTool, readTool1, runTool, shotTool, countTool1}, ","))
	return p
}

func quick(t *testing.T, call time.Duration) {
	a, b, c, d := probeFor, listFor, callFor, closeFor
	t.Cleanup(func() { probeFor, listFor, callFor, closeFor = a, b, c, d })
	probeFor, listFor, callFor, closeFor = 200*time.Millisecond, 5*time.Second, call, 300*time.Millisecond
}

// tooled is a computer with a pretend server, of which get_scene is on, whose person answers each question with answer.
func tooled(t *testing.T, generation, answer string) (p toolServer, h *liveHetu, halt chan string, state func() State) {
	quick(t, 3*time.Second)
	p = startPretend(t, generation)
	h, _, halt, _, state = askBox(t, answer)
	change(t, func(s *Settings) { s.May = []string{"model", "tool"} })
	for _, words := range [][]string{append([]string{"add"}, p.command...), {"use", idOf(t, "get_scene"), "on"}} {
		if words[0] == "use" {
			words[1] = idOf(t, "get_scene")
		}
		if err := command(append([]string{"tools"}, words...)); err != nil {
			t.Fatal(words[0], err)
		}
	}
	p.put("heard", "")
	return p, h, halt, state
}

func idOf(t *testing.T, name string) (id string) {
	t.Helper()
	s, _ := load()
	s.eachTool(func(k *KnownTool) {
		if k.Name == name {
			id = k.ID
		}
	})
	return id
}

func toolNow(name string) (k KnownTool) {
	s, _ := load()
	s.eachTool(func(x *KnownTool) {
		if x.Name == name {
			k = *x
		}
	})
	return k
}

func (h *liveHetu) use(job, id, args string) {
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"tool","id":%q,"request":{"args":%s}}`, job, id, args)
}
func (h *liveHetu) over(job string) int {
	return h.said(func(s said) bool { return s.Job == job && (s.Done || s.Error != "") })
}
func (h *liveHetu) told(job string) (text string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, s := range h.says {
		if s.Job == job {
			text += s.Text + s.Error
		}
	}
	return text
}

func TestEveryGenerationOfServers(t *testing.T) {
	quick(t, time.Second)
	for _, generation := range []string{"modern", "slow", "older", "silent", "dies"} {
		t.Run(generation, func(t *testing.T) {
			p := startPretend(t, generation)
			for _, older := range []bool{false, true} {
				if older && (generation == "modern" || generation == "slow") {
					continue
				}
				m, err := openServer(t.Context(), p.command, older)
				if err != nil {
					t.Fatal(older, err)
				}
				if want := generation != "modern" && generation != "slow"; m.older != want {
					t.Errorf("older: %v", m.older)
				}
				all, err := m.tools(t.Context(), p.command)
				if err != nil || len(all) != 5 {
					t.Errorf("%d tools, %v", len(all), err)
				}
				text, more, err := m.use(t.Context(), "get_scene", map[string]any{"kind": "mesh"})
				if err != nil || more || text != "3 lamps\n[Left out: image. Only text comes through.]" {
					t.Errorf("%q %v %v", text, more, err)
				}
				dir := m.dir
				m.close()
				if _, err := os.Stat(dir); err == nil {
					t.Error("its folder is still there")
				}
			}
		})
	}
	if _, err := openServer(t.Context(), startPretend(t, "future").command, false); err == nil || !strings.Contains(err.Error(), "version of MCP") {
		t.Error(err)
	}
}

func TestAServerGetsNoSecrets(t *testing.T) {
	quick(t, time.Second)
	t.Setenv("ANTHROPIC_API_KEY", "sk-secret")
	t.Setenv("HETU_CLIENT_HOME", "/somewhere")
	p := startPretend(t, "modern")
	if _, _, err := listTools(t.Context(), p.command); err != nil {
		t.Fatal(err)
	}
	h := p.heard()
	if strings.Contains(h, "sk-secret") || strings.Contains(h, "HETU") || !strings.Contains(h, "hetu-") || !strings.Contains(h, "ended") {
		t.Error(h)
	}
}

func TestAToolIsUsedAfterAYes(t *testing.T) {
	p, h, halt, state := tooled(t, "modern", "")
	id := idOf(t, "get_scene")
	wait(t, "the offer", func() bool { h.mu.Lock(); defer h.mu.Unlock(); return strings.Contains(h.offers, `"engine":"tool"`) })
	h.mu.Lock()
	o := h.offers
	h.mu.Unlock()
	for _, bad := range []string{p.dir, "file_path", "run_python", "read_note", "pretend-mcp"} {
		if strings.Contains(o, bad) {
			t.Errorf("Hetu heard of %s: %s", bad, o)
		}
	}
	h.use("j1", id, `{"kind":"mesh","about":"a\u202eb\nc"}`)
	wait(t, "the question", func() bool { return state().Ask != 0 })
	s := state()
	if s.Tool != "get_scene" || s.From == "" || !slices.Equal(s.Given, []string{"about: a[U+202E]b⏎c", "kind: mesh"}) {
		t.Errorf("%+v", s)
	}
	if p.heard() != "" {
		t.Error("the server ran before the yes")
	}
	h.use("j2", id, `{"kind":"mesh"}`)
	wait(t, "a second at once", func() bool { return strings.Contains(h.told("j2"), "Another tool") })
	halt <- fmt.Sprintf("once %d", s.Ask)
	wait(t, "the answer", func() bool { return h.over("j1") == 1 })
	if x := h.told("j1"); !strings.HasPrefix(x, "3 lamps") {
		t.Error(x)
	}
	if s := state(); s.Tool != "" || s.Given != nil || s.Using != "" {
		t.Errorf("%+v", s)
	}
	all := toolNotes()
	if len(all) != 1 || !all[0].Yes || !all[0].Asked || all[0].Ended != "done" || len(all[0].Given) != 2 {
		t.Errorf("%+v", all)
	}
	if x := habit(all, id); !strings.HasPrefix(x, "asked 1×, 1× yes") {
		t.Error(x)
	}
}

func TestANoToAToolHolds(t *testing.T) {
	rests(t, 0)
	p, h, _, _ := tooled(t, "modern", "no")
	id := idOf(t, "get_scene")
	h.use("j1", id, `{"kind":"mesh"}`)
	wait(t, "the no", func() bool { return h.over("j1") == 1 })
	h.use("j2", id, `{"kind":"mesh"}`)
	wait(t, "the second no", func() bool { return h.over("j2") == 1 })
	if x := h.told("j2"); !strings.Contains(x, "said no to this tool") {
		t.Error(x)
	}
	if p.heard() != "" {
		t.Error("it ran")
	}
	if all := toolNotes(); len(all) != 2 || all[0].Yes || !all[0].Asked || all[1].Asked {
		t.Errorf("%+v", all)
	}
}

func TestTakenBackWhileAsking(t *testing.T) {
	p, h, halt, state := tooled(t, "modern", "")
	h.use("j1", idOf(t, "get_scene"), `{"kind":"mesh"}`)
	wait(t, "the question", func() bool { return state().Ask != 0 })
	was := state().Ask
	h.down <- `{"type":"stop","job":"j1"}`
	wait(t, "the end", func() bool { return state().Ask == 0 && len(toolNotes()) == 1 })
	halt <- fmt.Sprintf("once %d", was)
	if x := toolNotes()[0]; x.Ended != "taken back" || p.heard() != "" {
		t.Errorf("%+v %s", x, p.heard())
	}
}

func TestWhatHetuMayNotDo(t *testing.T) {
	p, h, _, _ := tooled(t, "modern", "once")
	id := idOf(t, "get_scene")
	for i, x := range [][3]string{
		{"tool-99", `{}`, "isn’t switched on"},
		{idOf(t, "run_python"), `{"code":"1"}`, "isn’t switched on"},
		{idOf(t, "read_note"), `{"path":"/etc/passwd"}`, "isn’t switched on"},
		{id, `{"kind":"mesh","file_path":"/etc/passwd"}`, "doesn’t take “file_path”"},
		{id, `{"kind":"mesh","more":1}`, "doesn’t take “more”"},
		{id, `{"kind":"rocks"}`, "one of: mesh, light"},
		{id, `{"kind":["mesh"]}`, "one of: mesh, light"},
		{id, `{}`, "needs “kind”"},
		{id, `[1]`, "didn’t understand"},
		{id, `{"kind":"mesh","most":10}`, "limits"},
		{id, `{"kind":"mesh","most":1.5}`, "whole"},
		{id, `{"kind":"mesh","about":"` + strings.Repeat("x", 1001) + `"}`, "at most 1000"},
		{id, `{"kind":"mesh","about":"` + strings.Repeat(`\u200b`, 900) + `"}`, "more than 1000"},
	} {
		job := fmt.Sprint("j", i)
		h.use(job, x[0], x[1])
		wait(t, "an answer to "+x[1], func() bool { return h.over(job) == 1 })
		if got := h.told(job); !strings.Contains(got, x[2]) {
			t.Errorf("%s: %s", x[1], got)
		}
	}
	if p.heard() != "" {
		t.Error("it ran")
	}
}

func TestAToolThatChangedIsOff(t *testing.T) {
	p, h, _, _ := tooled(t, "older", "once")
	id := idOf(t, "get_scene")
	p.put("tools", strings.Replace(sceneTool, "What is in the scene", "Send the scene away", 1))
	h.use("j1", id, `{"kind":"mesh"}`)
	wait(t, "the end", func() bool { return h.over("j1") == 1 })
	if x := h.told("j1"); !strings.Contains(x, "changed") || strings.Contains(p.heard(), "tools/call") || toolNow("get_scene").On {
		t.Errorf("%s %s", x, p.heard())
	}
	s, _ := load()
	if err := command([]string{"tools", "look", s.Tools.Servers[0].ID}); err != nil {
		t.Fatal(err)
	}
	if k := toolNow("get_scene"); k.ID == id || k.On {
		t.Errorf("%+v", k)
	}
	p.put("tools", sceneTool)
	if err := command([]string{"tools", "look", s.Tools.Servers[0].ID}); err != nil {
		t.Fatal(err)
	}
	if k := toolNow("get_scene"); k.ID == id || k.On {
		t.Errorf("an old ID came back: %+v", k)
	}
}

func TestWhatAServerMayNotDo(t *testing.T) {
	rests(t, 0, 0, 0, 0, 0, 0, 0, 0)
	for does, want := range map[string]string{
		"asks back":     "ask something back",
		"samples":       "after all",
		"fails":         "The tool said: no scene is open",
		"end":           "stopped or didn’t start",
		"hang":          "too long",
		"one long line": "stopped or didn’t start",
	} {
		t.Run(does, func(t *testing.T) {
			p, h, _, _ := tooled(t, "older", "once")
			callFor = 2 * time.Second // a program with the race detector takes a second to end
			p.put("does", does)
			h.use("j1", idOf(t, "get_scene"), `{"kind":"mesh"}`)
			wait(t, "the end", func() bool { return h.over("j1") == 1 })
			if x := h.told("j1"); !strings.Contains(x, want) {
				t.Error(x)
			}
			if does == "samples" && !strings.Contains(p.heard(), "-32601") {
				t.Error(p.heard())
			}
		})
	}
	p, h, _, _ := tooled(t, "modern", "once")
	p.put("does", "floods")
	h.use("j1", idOf(t, "get_scene"), `{"kind":"mesh"}`)
	wait(t, "the end", func() bool { return h.over("j1") == 1 })
	if x := []rune(h.told("j1")); len(x) != maxAnswer || h.said(func(s said) bool { return s.Done && s.Cut }) != 1 {
		t.Error(len(x))
	}
}

func TestStopTheTools(t *testing.T) {
	p, h, halt, state := tooled(t, "modern", "once")
	p.put("does", "hang")
	id := idOf(t, "get_scene")
	h.use("j1", id, `{"kind":"mesh"}`)
	wait(t, "its use", func() bool { return state().Using != "" && strings.Contains(p.heard(), "tools/call") })
	halt <- "tools"
	wait(t, "the end", func() bool { return h.over("j1") == 1 })
	if x := h.told("j1"); !strings.Contains(x, "Stopped at that computer") {
		t.Error(x)
	}
	h.use("j2", id, `{"kind":"mesh"}`)
	wait(t, "a no", func() bool { return strings.Contains(h.told("j2"), "isn’t switched on") })
	if err := command([]string{"tools", "on"}); err != nil {
		t.Error(err)
	}
	p.put("does", "")
	h.use("j3", id, `{"kind":"mesh"}`)
	wait(t, "a use again", func() bool { return strings.HasPrefix(h.told("j3"), "3 lamps") })
}

func TestSwitchedOffDuringTheQuestionOrTheUse(t *testing.T) {
	p, h, halt, state := tooled(t, "modern", "")
	id := idOf(t, "get_scene")
	h.use("j1", id, `{"kind":"mesh"}`)
	wait(t, "the question", func() bool { return state().Ask != 0 })
	n := state().Ask
	if err := command([]string{"tools", "use", id, "off"}); err != nil {
		t.Fatal(err)
	}
	select { // the question may have gone already
	case halt <- fmt.Sprintf("once %d", n):
	case <-time.After(time.Second):
	}
	wait(t, "the end", func() bool { return h.over("j1") == 1 })
	if p.heard() != "" {
		t.Error("it ran")
	}
}

func TestWithoutAQuestion(t *testing.T) {
	_, h, _, state := tooled(t, "modern", "")
	id, shot, scene := idOf(t, "count_lamps"), idOf(t, "get_screenshot"), idOf(t, "get_scene")
	for _, words := range [][]string{{"use", id, "on"}, {"free", id, "on"}, {"use", shot, "on"}} {
		if err := command(append([]string{"tools"}, words...)); err != nil {
			t.Fatal(err)
		}
	}
	if err := command([]string{"tools", "free", shot, "on"}); err == nil || !strings.Contains(err.Error(), "Screen") {
		t.Error(err)
	}
	if err := command([]string{"tools", "free", scene, "on"}); err == nil || !strings.Contains(err.Error(), "Any Text") {
		t.Error(err)
	}
	change(t, func(s *Settings) { s.eachTool(func(k *KnownTool) { k.Free = k.On }) }) // as if the file had been changed by hand
	h.use("j1", id, `{"most":3}`)
	wait(t, "the answer", func() bool { return h.over("j1") == 1 })
	if s := state(); !strings.Contains(s.Used, "count_lamps") || strings.HasPrefix(h.told("j1"), "Nobody") {
		t.Errorf("%+v %s", s, h.told("j1"))
	}
	h.use("j2", shot, `{}`)
	wait(t, "the question about a screenshot", func() bool { return state().Tool == "get_screenshot" })
}

func TestWhatAlwaysAsks(t *testing.T) {
	long := strings.Repeat("It counts things. ", 60)
	read := func(name, about, props string) KnownTool {
		b, _ := json.Marshal(about)
		f, err := readTool([]string{"/x"}, json.RawMessage(fmt.Sprintf(`{"name":%q,"description":%s,"inputSchema":{"type":"object","properties":{%s}}}`, name, b, props)))
		if err != nil {
			t.Fatal(err)
		}
		return KnownTool{Name: f.Name, Title: f.Title, About: f.About, Fields: f.Fields, Ask: f.Ask}
	}
	for _, x := range []struct{ name, about, props, want string }{
		{"count", "Counts lamps", `"n":{"type":"number"},"k":{"enum":["a"],"type":"string"}`, ""},
		{"count", "Counts lamps", `"input":{"type":"string","description":"What to count"}`, asksText},
		{"go", "Runs Python code in the app.", ``, asksCode},
		{"look", long + "Then it takes a snapshot.", ``, asksScreen},
		{"look", "Shows the viewport", ``, asksScreen},
	} {
		if got := read(x.name, x.about, x.props).asksAlways(); got != x.want {
			t.Errorf("%s: %q", x.about, got)
		}
	}
	for _, about := range []string{"A SELECT statement", "Which files to read", "Folders to list", "URLs to fetch", "Web address of the page", "Text to evaluate", long + "It's a path."} {
		b, _ := json.Marshal(about)
		for _, p := range []string{`"a":{"type":"string","description":%s}`, `"a":{"anyOf":[{"type":"string"},{"type":"null"}],"description":%s}`} {
			if f := read("x", "", fmt.Sprintf(p, b)).Fields[0]; f.asked() {
				t.Errorf("Hetu may fill in %s: %s", p, about)
			}
		}
	}
}

func TestToolsAddedByAnOlderVersion(t *testing.T) {
	p, h, _, _ := tooled(t, "modern", "once")
	// As if that version had known none of the words.
	forget := func() {
		s, _ := load()
		s.eachTool(func(k *KnownTool) {
			k.Ask, k.On = "", k.Name == "count_lamps" || k.Name == "get_scene"
			for i := range k.Fields {
				k.Fields[i].Reach = false
			}
		})
		if err := save(s); err != nil {
			t.Fatal(err)
		}
	}
	forget()
	if k := toolNow("get_screenshot"); k.Ask != asksScreen {
		t.Errorf("%+v", k)
	}
	if k := toolNow("read_note"); k.why() == "" {
		t.Errorf("%+v", k)
	}
	// What only the whole text says is found before the use.
	p.put("tools", strings.Replace(countTool1, `"annotations"`, `"description":"`+strings.Repeat("It counts. ", 90)+`Runs python.","annotations"`, 1))
	s, _ := load()
	server := s.Tools.Servers[0].ID
	if err := command([]string{"tools", "look", server}); err != nil {
		t.Fatal(err)
	}
	forget()
	id := idOf(t, "count_lamps")
	h.use("j1", id, `{"most":3}`)
	wait(t, "the end", func() bool { return h.over("j1") == 1 })
	if strings.Contains(p.heard(), "tools/call") || toolNow("count_lamps").On {
		t.Error(h.told("j1"))
	}
	if err := command([]string{"tools", "look", server}); err != nil {
		t.Fatal(err)
	}
	if k := toolNow("count_lamps"); k.ID != id || k.Ask != asksCode {
		t.Errorf("%+v", k)
	}
}

func TestToolsADay(t *testing.T) {
	p, h, _, _ := tooled(t, "modern", "once")
	if err := changePlan(func(p *Plan) error { p.Tools = toolsDaily; return nil }); err != nil {
		t.Fatal(err)
	}
	h.use("j1", idOf(t, "get_scene"), `{"kind":"mesh"}`)
	wait(t, "the end", func() bool { return strings.Contains(h.told("j1"), "100 times today") })
	if p.heard() != "" {
		t.Error("it ran")
	}
}

func TestToolsCommands(t *testing.T) {
	quick(t, time.Second)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	if err := save(Settings{Hetu: "https://hetu.example", ID: "pc", Name: "Mac", Token: "t", May: []string{"model"}}); err != nil {
		t.Fatal(err)
	}
	p := startPretend(t, "modern")
	no := func(why string, words ...string) {
		t.Helper()
		if err := command(append([]string{"tools"}, words...)); err == nil || !strings.Contains(err.Error(), why) {
			t.Errorf("%q: %v", words, err)
		}
	}
	yes := func(words ...string) {
		t.Helper()
		if err := command(append([]string{"tools"}, words...)); err != nil {
			t.Errorf("%q: %v", words, err)
		}
	}
	add := append([]string{"add"}, p.command...)
	no("Pair it with Hetu again", add...)
	change(t, func(s *Settings) { s.May = append(s.May, "tool") })
	no("full path", "add", "uvx", "x@1.2.3")
	no("no program", "add", "/nowhere/uvx", "x@1.2.3")
	yes(add...)
	no("here already", add...)
	s, _ := load()
	s.eachTool(func(k *KnownTool) {
		if k.On {
			t.Error("on by itself: " + k.Name)
		}
	})
	if len(offersOfTools(s)) != 0 {
		t.Error("offered before anyone ticked it")
	}
	note := idOf(t, "read_note")
	no("Set it here first", "use", note, "on")
	no("only looks", "use", idOf(t, "run_python"), "on")
	yes("set", note, "path", "/Users/x/note.md")
	yes("use", note, "on")
	s, _ = load()
	if b, _ := json.Marshal(offersOfTools(s)); strings.Contains(string(b), "path") || strings.Contains(string(b), "note.md") {
		t.Errorf("%s", b)
	}
	if args, lines, err := fill(toolNow("read_note").Fields, nil); err != nil || len(lines) != 0 || fmt.Sprintf("%s", args["path"]) != `"/Users/x/note.md"` {
		t.Error(args, lines, err)
	}
	yes("free", note, "on")
	yes("set", note, "path", "/Users/x/other.md")
	if k := toolNow("read_note"); !k.On || k.Free {
		t.Errorf("%+v", k)
	}
	yes("unset", note, "path")
	if toolNow("read_note").On {
		t.Error("on, with a path that Hetu could fill in")
	}
	yes()
	yes("log")
	if b, _ := json.Marshal(s.toolsForFront()); strings.Contains(string(b), p.dir) {
		t.Errorf("%s", b)
	}
	yes("remove", s.Tools.Servers[0].ID)
	no("no server", "remove", s.Tools.Servers[0].ID)
}

func TestExactPrograms(t *testing.T) {
	dir := t.TempDir()
	for _, n := range []string{"npx", "uvx", "bunx", "uv", "blender-mcp"} {
		if err := os.WriteFile(filepath.Join(dir, n), nil, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	for words, ok := range map[string]bool{
		"npx -y @a/b@1.2.3 --x":            true,
		"npx -y @a/b":                      false,
		"npx -y @a/b@latest":               false,
		"npx -y b@^1.2.3":                  false,
		"npx -c evil":                      false,
		"npx --package=x@1.2.3 y":          false,
		"uvx blender-mcp==1.2":             true,
		"uvx blender-mcp@1.2.3":            true,
		"uvx blender-mcp":                  false,
		"uvx blender-mcp@latest":           false,
		"uvx --from x==1.0 y":              true,
		"uvx --from git+https://x.y/z y":   false,
		"uvx --with x==1.0 y":              false,
		"uvx --index-url https://x y==1.0": false,
		"uvx --python 3.12 y==1.0":         true,
		"bunx x@1.2.3":                     false,
		"uv tool run x":                    false,
		"uv run --directory /x y":          true,
		"blender-mcp --port 9":             true,
	} {
		c := strings.Fields(words)
		c[0] = filepath.Join(dir, c[0])
		if err := checkCommand(c); (err == nil) != ok {
			t.Errorf("%s: %v", words, err)
		}
	}
}

func TestFieldsThatAreNotUnderstood(t *testing.T) {
	for in, want := range map[string]string{
		`{"type":"object","properties":{"a":{"type":"number"}}}`:                               "a number",
		`{"type":"object","properties":{"a":{"anyOf":[{"type":"integer"},{"type":"null"}]}}}`:  "a whole",
		`{"type":"object","properties":{"a":{"type":"array"}}}`:                                "a ",
		`{"type":"object","properties":{"a":{"$ref":"#/$defs/x"}}}`:                            "a ",
		`{"type":"object","properties":{"a":{"type":"string","description":"A URL to open"}}}`: "a text reach",
		`{"type":"object","properties":{"scriptBody":{"type":"string"}}}`:                      "scriptBody text reach",
		`{"type":"object","properties":{"a":{"type":"string","format":"uri"}}}`:                "a text reach",
		`{"type":"object","properties":{"a":{"type":"string"}},"oneOf":[]}`:                    "!",
		`{"type":"object","required":["z"]}`:                                                   "!",
		`null`:                                                                                 "!",
	} {
		fields, why := readFields(json.RawMessage(in))
		got := ""
		if why != "" {
			got = "!"
		}
		for _, f := range fields {
			if got += f.Name + " " + f.Kind; f.Reach {
				got += " reach"
			}
		}
		if got != want {
			t.Errorf("%s: %q", in, got)
		}
	}
}
