package front

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// The test's own program stands in for the service: it writes down what it was told.
// saysTooMuch is a service that says one long line, then one nobody can read, and then waits for its input to close. The next one says little.
func saysTooMuch(mark string) {
	if _, err := os.Stat(mark); err == nil {
		fmt.Println(`{"state":"connected","name":"again"}`)
	} else {
		_ = os.WriteFile(mark, nil, 0o600)
		fmt.Println(`{"state":"connected","name":"` + strings.Repeat("x", 200_000) + `"}`)
		_, _ = io.ReadFull(os.Stdin, make([]byte, 1))
		fmt.Println(strings.Repeat("x", longest+1))
	}
	_, _ = io.Copy(io.Discard, os.Stdin)
}

// toldAt names the file that the stand-in writes in.
const toldAt = "HETU_TEST_TOLD"

func TestMain(m *testing.M) {
	if mark := os.Getenv("HETU_TEST_SAYS"); mark != "" {
		saysTooMuch(mark)
		return
	}
	if told := os.Getenv("HETU_TEST_REMOVED"); told != "" {
		f, _ := os.OpenFile(told, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		fmt.Fprintln(f, strings.Join(os.Args[1:], " "))
		_ = f.Close()
		fmt.Println(`{"state":"removed"}`)
		return
	}
	if told := os.Getenv(toldAt); told != "" {
		if len(os.Args) > 2 && os.Args[1] == "models" {
			b, _ := os.ReadFile(told + ".list")
			_, _ = os.Stdout.Write(b)
			return
		}
		if strings.Join(os.Args[1:], " ") == "agent account --json" {
			b, _ := os.ReadFile(told + ".account")
			_, _ = os.Stdout.Write(b)
			return
		}
		f, _ := os.OpenFile(told, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		fmt.Fprintln(f, strings.Join(os.Args[1:], " "))
		_ = f.Close()
		return
	}
	calmFor = 0
	os.Exit(m.Run())
}

type fakeUI struct {
	t       *testing.T
	work    chan func()
	drawn   Drawn
	asked   []string // what was asked or told
	yes     bool
	typed   string
	choice  int
	quit    bool
	busy    bool
	login   bool
	opened  []string
	news    []string
	mayNews int
	told    string // the file that the stand-in for the service writes in
	said    int    // presses that are over
}

func (u *fakeUI) Main(f func())    { u.work <- f }
func (u *fakeUI) Draw(d Drawn)     { u.drawn = d }
func (u *fakeUI) Settings()        { u.opened = append(u.opened, "settings") }
func (u *fakeUI) Said(string)      { u.said++ }
func (u *fakeUI) Tell(t, _ string) { u.asked = append(u.asked, t) }
func (u *fakeUI) Sure(t, _, _, _ string) bool {
	u.asked = append(u.asked, t)
	return u.yes
}
func (u *fakeUI) Ask(t, _, _, _ string) string {
	u.asked = append(u.asked, t)
	return u.typed
}
func (u *fakeUI) Choose(q Ask) int {
	u.asked = append(u.asked, q.Title)
	if q.Brief && !u.yes {
		return 0
	}
	return u.choice
}
func (u *fakeUI) Notify(_ bool, t, w, l string) { u.news = append(u.news, t+" | "+w+" | "+l) }
func (u *fakeUI) Unnotify()                     { u.news = append(u.news, "gone") }
func (u *fakeUI) MayNotify()                    { u.mayNews++ }
func (u *fakeUI) Busy() bool                    { return u.busy }
func (u *fakeUI) Unask()                        { u.choice = -1 }
func (u *fakeUI) Pick(_, _ string) string       { return u.typed }
func (u *fakeUI) Open(what string) error        { u.opened = append(u.opened, what); return nil }
func (u *fakeUI) AtLogin() bool                 { return u.login }
func (u *fakeUI) SetAtLogin(on bool) error      { u.login = on; return nil }
func (u *fakeUI) Quit()                         { u.quit = true }

// aList is a computer with one of everything.
func aList() List {
	var l List
	must := func(text string) {
		if err := json.Unmarshal([]byte(text), &l); err != nil {
			panic(err)
		}
	}
	must(`{"paired":true,"name":"PC","hetu":"https://hetu.example","daily":40,"pictures":100,"browses":true,"browser":true,"travel":{"keys":1,"until":"2027-01-04","opened":[{"at":"Dec 30, 9:12 PM","device":"iPad","host":"news.example"}]},"draws":true,"mayDraw":true,"mayOpen":true,"mayLight":true,"mayAgent":true,"mayTool":true,"awake":{"asked":true},
	"opens":[{"id":"blender","name":"Blender"}],
	"models":[{"place":"Ollama","model":"gemma","on":true},{"place":"Claude Code","model":"Claude Sonnet","on":true,"shared":true},{"place":"Ollama","model":"far","on":true,"away":true}],
	"others":[{"host":"b.example","address":"https://b.example","on":true,"daily":200,"models":[{"model":"gemma"}]}],
	"render":{"why":"","pictures":"/r","scenes":[{"name":"Light bar","first":1,"last":9,"wide":100,"high":50}]},
	"hands":{"on":true,"folder":"/h","files":[{"called":"Plan 3.pdf","name":"file-ab.pdf","size":"3 KB"}]},
	"lend":{"on":true,"why":"","most":30,"used":3,"kept":2,"folder":"/f"},
	"agent":{"models":[{"id":"sonnet","name":"Claude Sonnet"}],"chats":40,"looks":10},
	"google":{"on":true,"code":"AB","pictures":5,"texts":5,"clips":1},
	"lights":{"bridge":"X","lamps":[{"id":"1","name":"Desk","on":true},{"id":"2","name":"Hall"}],"most":80,"cards":[{"id":"c1","name":"Mood"}]},
	"strip":{"name":"Shelf","blocks":60,"most":50},
	"tools":{"servers":[{"id":"s","name":"Files","tools":[{"id":"s.a","name":"read","on":true},{"id":"s.b","name":"write"}]}]}}`)
	return l
}

func anApp(t *testing.T) (*App, *fakeUI, func() []string) {
	dir, err := os.MkdirTemp("", "front")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) }) // t.TempDir would fail the test if a program that's still running wrote in it just then
	told := filepath.Join(dir, "told")
	b, _ := json.Marshal(aList())
	_ = os.WriteFile(told+".list", b, 0o600)
	u := &fakeUI{t: t, work: make(chan func(), 50), yes: true}
	a := &App{UI: u, System: System{Here: "this PC"}}
	a.Boards = &fakeBoards{}
	// Its programs get the file's name from it alone. From this process's own environment, one that a test before this one left running would write in here.
	a.Service = &Service{Path: os.Args[0], Changed: func() {}, Prepare: func(c *exec.Cmd) { c.Env = append(os.Environ(), toldAt+"="+told) }}
	a.Service.list = aList()
	a.Service.now = State{State: "connected", Name: "PC"}
	a.Service.wanted = true
	a.Draw()
	u.told = told
	return a, u, func() []string { // once what was pressed is over
		select {
		case f := <-u.work:
			f()
		case <-time.After(5 * time.Second):
			t.Fatal("nothing ended")
		}
		b, _ := os.ReadFile(told)
		return strings.Split(strings.TrimSpace(string(b)), "\n")
	}
}

func everyRow(p Page) (all []Row) {
	var in func([]Row)
	in = func(rows []Row) {
		for _, r := range rows {
			all = append(all, r)
			in(r.Inside)
			in(r.Choices)
		}
	}
	for _, g := range p.Groups {
		for _, x := range g.Parts {
			in(x.Rows)
		}
	}
	return all
}

func TestEveryRowDoesSomething(t *testing.T) {
	quiet := []string{"rendered", "handed", "lentfolder", "login", "press ask"} // nothing the service is told by a command
	for _, r := range everyRow(Window(State{State: "connected", Held: true}, aList(), true, System{Here: "this PC", Offline: true, Browser: true})) {
		if r.Do == "" || slices.Contains(quiet, r.Do) {
			continue
		}
		t.Run(r.Do, func(t *testing.T) {
			a, u, told := anApp(t)
			a.System.Offline, a.System.Browser = true, true
			a.Draw()
			u.typed = map[string]string{"another": "ABCD-EFGH --at https://c.example", "scene add": "/x/y.blend"}[r.Do]
			if u.typed == "" {
				u.typed = "typed"
			}
			value := -1
			if r.Kind == "number" {
				value = r.Value + 1
			}
			a.FromPage(a.page.N, r.Do, value)
			if got := told(); got[0] == "" {
				t.Errorf("%s told the service nothing", r.Do)
			}
		})
	}
}

func TestPressesThatDontCount(t *testing.T) {
	a, u, _ := anApp(t)
	n := a.page.N
	a.FromPage(n, "forget", -1)          // no such row
	a.FromPage(n, "daily", -1)           // a number without one
	a.FromPage(n, "daily", mostNumber+1) // too many
	a.FromPage(n, "unshare gemma", -1)   // it isn't shared
	a.FromPage(n-1, "share gemma", -1)   // an older drawing
	calmFor = time.Hour
	a.Calm()
	calmFor = 0
	a.FromPage(n, "share gemma", -1) // meant for what was there a moment ago
	if len(u.work) != 0 || len(u.asked) != 0 {
		t.Errorf("something was done: asked %v", u.asked)
	}
	a.calm = time.Time{}
	a.Draw()
	if a.page.N != n {
		t.Error("the same drawing got another number")
	}
}

func TestALongLine(t *testing.T) {
	t.Setenv("HETU_TEST_SAYS", filepath.Join(t.TempDir(), "mark"))
	names := make(chan string, 100)
	s := &Service{Path: os.Args[0]}
	s.Changed = func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		names <- s.now.Name
	}
	s.Start()
	defer s.Stop()
	long := false
	for end := time.After(30 * time.Second); ; {
		select {
		case n := <-names:
			if len(n) == 200_000 && !long {
				long = true
				s.mu.Lock()
				_, _ = io.WriteString(s.in, "\n") // now it says what can't be read
				s.mu.Unlock()
			}
			if n == "again" {
				if !long {
					t.Error("the long line wasn’t heard")
				}
				return
			}
		case <-end:
			t.Fatal("it didn’t begin again; long line heard:", long)
		}
	}
}

func TestOlder(t *testing.T) {
	for _, x := range []struct {
		a, b string
		is   bool
	}{{"0.15.9", "0.15.10", true}, {"0.15.10", "0.15.9", false}, {"0.16", "0.16.0", false}, {"0.15", "0.15.1", true}, {"1.0", "0.99", false}} {
		if Older(x.a, x.b) != x.is {
			t.Error(x)
		}
	}
}

func TestToolsAreNamed(t *testing.T) {
	for _, do := range []string{"tools use s.b on", "tools free s.a on"} {
		if title, _ := gives(do, -1, aList(), System{}); !strings.Contains(title, "of “Files”") {
			t.Error(title)
		}
	}
}

func TestMoreIsAsked(t *testing.T) {
	for _, x := range []struct {
		do    string
		value int
		asks  bool
	}{
		{"share gemma", -1, false}, {"share far", -1, true}, {"unshare Claude Sonnet", -1, false},
		{"daily", 41, true}, {"daily", 10, false}, {"lights most", 90, true}, {"lights most", 10, false}, {"strip blocks", 90, false},
		{"browser off", -1, false}, {"travel on", -1, true}, {"travel end", -1, false}, {"travel off", -1, false}, {"cards on", -1, true}, {"opens blender on", -1, true}, {"agent on sonnet", -1, true}, {"figures on", -1, true}, {"plans on", -1, true}, {"awake on", -1, false}, {"render send on", -1, true}, {"google off", -1, false},
		{"other b.example share gemma", -1, true}, {"other b.example off", -1, false}, {"otherdaily b.example", 201, true},
		{"tools use s.b on", -1, true}, {"tools free s.a on", -1, true}, {"tools use s.a off", -1, false},
		{"lights lamp 2 on", -1, true}, {"lights lamp 1 off", -1, false},
	} {
		a, u, _ := anApp(t)
		a.System.Browser = true
		a.Draw()
		u.yes = false
		if !a.page.May(x.do, x.value) {
			t.Errorf("%s %d isn’t in the window", x.do, x.value)
			continue
		}
		a.FromPage(a.page.N, x.do, x.value)
		if asked := len(u.asked) > 0; asked != x.asks {
			t.Errorf("%s %d: asked %v", x.do, x.value, u.asked)
		}
		if x.asks && len(u.work) > 0 {
			t.Errorf("%s was done after a no", x.do)
		}
	}
}

func TestQuestion(t *testing.T) {
	a, u, _ := anApp(t)
	in := &strings.Builder{}
	a.Service.in = closer{in}
	a.Service.now.Ask, a.Service.now.Scene = 3, &Asked{Name: "Light bar", First: 3, Last: 40, Wide: 1280, High: 720, Hours: 6}
	u.choice = 1
	a.Draw()
	a.Draw() // it's put once
	u.yes = false
	(<-u.work)()
	if len(u.work) != 0 || in.String() != "once 3\n" || u.asked[0] != "Render this scene with Blender?" {
		t.Errorf("asked %v, told %q", u.asked, in)
	}
	if len(u.asked) != 2 || u.asked[1] != Begun().Title {
		t.Errorf("after a yes: %v", u.asked)
	}
	a.Service.now.Ask, u.busy = 4, true // another note is open
	a.Draw()
	(<-u.work)()
	if a.FromPage(a.page.N, "pause", -1); len(u.asked) != 2 || len(u.work) != 0 {
		t.Error("something came up over an open question")
	}
	u.busy = false
	a.Calm()
	if (<-u.work)(); len(u.asked) < 3 {
		t.Error("a question that waited was forgotten")
	}
	a.asking, a.Service.now.Ask = true, 0
	a.Draw()
	if u.choice != -1 {
		t.Error("a question that was taken back stayed")
	}
}

type closer struct{ *strings.Builder }

func (closer) Close() error { return nil }

func TestQuestionWords(t *testing.T) {
	sys := System{Here: "this PC"}
	for want, now := range map[string]State{
		"Pictures: 38, frames 3 to 40\nSize: 1280 × 720": {Scene: &Asked{Name: "x", First: 3, Last: 40, Wide: 1280, High: 720, Hours: 6}},
		"6 hours at most":              {Scene: &Asked{Hours: 6}},
		"The pictures stay on this PC": {Scene: &Asked{}},
		"may go to your Hetu":          {Scene: &Asked{Sends: true}},
		"Lamps: Desk":                  {Card: "Mood", Lamps: "Desk"},
		"The one picture goes":         {File: "a.blend", In: "Blender", Still: true},
		"Don’t allow scripts":          {File: "a.blend", In: "Blender"},
		"Put in:\na: 1\nb: 2":          {Tool: "read", Given: []string{"a: 1", "b: 2"}},
		"Don’t use it for your bank":   {},
	} {
		q := Question(now, sys)
		if !strings.Contains(q.Plain(), want) || q.No != "No" || len(q.Yes) == 0 || len(strings.Fields(q.Yes[0].Title)) < 2 { // a yes says what it does
			t.Errorf("%q isn’t in %q %v", want, q.Plain(), q.Buttons())
		}
	}
	if head := Question(State{Scene: &Asked{Name: "a\u202eb\nc"}}, sys).Facts[0].Is; strings.ContainsAny(head, "\u202e\n") {
		t.Errorf("%q", head)
	}
	if x := name(strings.Repeat("a", 500) + ".exe"); !strings.HasSuffix(x, ".exe") || len(x) > 200 {
		t.Errorf("%q", x)
	}
}

func TestMenuIsShort(t *testing.T) {
	sys := System{Here: "this PC"}
	calm := Menu(State{State: "connected"}, aList(), true, false, sys)
	if len(calm) > 11 {
		t.Errorf("%d lines", len(calm))
	}
	for _, l := range []List{{}, aList()} {
		for _, now := range []State{{}, {State: "connected"}, {State: "removed"}, {State: "replaced"}, {State: "connected", Newer: "9.0.0", Agents: 1}} {
			for _, running := range []bool{true, false} {
				all := Menu(now, l, running, false, sys)
				for i, x := range all {
					if x.Line && all[i+1].Line {
						t.Errorf("two lines in a row: %+v", all)
					}
				}
			}
		}
	}
	busy := State{State: "connected", Model: "gemma", Rendering: "Light bar, 3 of 9 frames", Agents: 1, Newer: "9.0.0", Held: true}
	stops := []string{}
	for _, x := range Menu(busy, aList(), true, false, sys) {
		if strings.HasPrefix(x.Do, "press ") {
			stops = append(stops, x.Do)
		}
	}
	if !slices.Equal(stops, []string{"press stop", "press render", "press agents", "press ask"}) {
		t.Errorf("stops %v", stops)
	}
	if words := Leaving(busy, sys); !strings.Contains(words, "Blender is rendering Light bar, 3 of 9 frames") {
		t.Errorf("leaving: %q", words)
	}
}

func TestOfflineIsAlwaysInTheMenu(t *testing.T) {
	for _, x := range []struct {
		mac, keeps bool
		kept       int
		do, why    string
	}{
		{false, true, 2, "", OnlyMac},
		{true, false, 0, "", "Copies"},
		{true, true, 0, "", "No board"},
		{true, true, 2, "offline", ""},
	} {
		l := aList()
		l.Boards, l.Kept = x.keeps, x.kept
		all := Menu(State{State: "connected"}, l, true, false, System{Here: "this Mac", Offline: x.mac})
		at := slices.IndexFunc(all, func(i Item) bool { return i.Title == "Open Hetu Offline" })
		if at < 0 || all[at-1].Do != "open" || all[at].Do != x.do {
			t.Fatalf("%+v: %+v", x, all)
		}
		if next := all[at+1]; x.why == "" && !next.Line || !strings.Contains(next.Title, x.why) || next.Do != "" {
			t.Errorf("%+v: then %+v", x, next)
		}
	}
	onMac, onPC := aList(), aList()
	onMac.Render, onPC.Browses = nil, false
	mac := Window(State{}, onMac, true, System{Here: "this Mac", Offline: true, Browser: true})
	pc := Window(State{}, onPC, true, System{Here: "this PC", Card: true, Scenes: true})
	names := func(p Page) (all []string) {
		for _, g := range p.Groups {
			for _, x := range g.Parts {
				all = append(all, g.Name+": "+strings.ReplaceAll(strings.ReplaceAll(x.Title, "this PC", "this Mac"), "This PC", "This Mac"))
			}
		}
		return all
	}
	if a, b := names(mac), names(pc); !slices.Equal(a, b) {
		t.Errorf("Settings differ:\n%q\n%q", a, b)
	}
	if pc.May("boards on", -1) || pc.May("travel on", -1) || pc.May("browser on", -1) || mac.May("scene add", -1) {
		t.Error("what a system can’t do can be pressed")
	}
}

func TestPicturesWithTheCard(t *testing.T) {
	part := func(l List) Part { return pictures(l)[0] }
	l := aList()
	l.Painters = []Painter{{Name: "Klein", About: "Quick", Why: "Only on Windows so far"}, {Name: "Image", About: "Slow", Why: "gone"}}
	if p := part(l); len(p.Rows) != 2 || p.Rows[0].Do != "" || p.Rows[0].Note != "Only on Windows so far" || p.Rows[1].Note != "gone" {
		t.Errorf("where it can’t be used: %+v", p.Rows)
	}
	l.Painters = []Painter{{Name: "Klein", About: "Quick"}}
	l.Models = append(l.Models, Model{Model: "Klein", Makes: true, On: true, Joins: 6})
	if p := part(l); len(p.Rows) != 1 || p.Rows[0].Do != "share Klein" || p.Rows[0].Checked || !strings.Contains(p.Rows[0].Note, "Quick. Joins up to 6") {
		t.Errorf("off at first: %+v", p.Rows)
	}
	l.Models[len(l.Models)-1].Shared = true
	if p := part(l); len(p.Rows) != 2 || p.Rows[0].Do != "unshare Klein" || p.Rows[1].Kind != "number" {
		t.Errorf("shared: %+v", p.Rows)
	}
	l.Models[len(l.Models)-1].On, l.Painters[0].Why = false, "gone"
	if p := part(l); p.Rows[0].Note != "gone" || !p.Rows[0].Warn || len(p.Rows) != 2 {
		t.Errorf("shared, and its files are gone: %+v", p.Rows)
	}
}

func TestFriends(t *testing.T) {
	l := aList()
	if p := friends(l)[0]; len(p.Rows) != 4 || p.Rows[0].Do != "lend off" || p.Rows[1].Note != "3 so far today, for all of them" || p.Rows[2].Do != "lentfolder" {
		t.Errorf("%+v", p.Rows)
	}
	l.Lend.On = false
	if p := friends(l)[0]; len(p.Rows) != 3 || p.Rows[0].Do != "lend on" || p.Rows[1].Do != "lentfolder" {
		t.Errorf("off, and what’s kept can’t be opened: %+v", p.Rows)
	}
	l.Lend.Why, l.Lend.Kept = "Its files aren’t here, or were changed", 0
	if p := friends(l)[0]; len(p.Rows) != 1 || p.Rows[0].Do != "" || !p.Rows[0].Warn {
		t.Errorf("without the model: %+v", p.Rows)
	}
	if l.Lend = nil; friends(l) != nil {
		t.Error("where it can’t be done")
	}
	stops := []string{}
	now := State{State: "connected", Lent: "Mei\u202e"}
	for _, x := range Menu(now, aList(), true, false, System{Here: "this PC"}) {
		if x.Title == "Stop This Picture" || x.Title == "Stop Lending" {
			stops = append(stops, x.Do)
		}
		if strings.Contains(x.Title, "\u202e") {
			t.Error("a name that turns the words around it")
		}
	}
	if !slices.Equal(stops, []string{"press lent", "lend off"}) || Leaving(now, System{}) == "" || Busy(now, System{}) != "" {
		t.Error(stops)
	}
}

func TestQuit(t *testing.T) {
	a, u, _ := anApp(t)
	a.Service.now.Rendering, u.yes = "x", false
	a.Do("quit")
	if u.quit || len(u.asked) != 1 {
		t.Error("it quit during a render, after a no")
	}
	u.yes = true
	if a.Do("quit"); !u.quit {
		t.Error("it didn’t quit")
	}
}

func TestPage(t *testing.T) {
	html := HTML()
	for _, no := range []string{"/*page", "/*icons*/", "http-equiv=\"refresh", "innerHTML", "eval("} {
		if strings.Contains(html, no) {
			t.Errorf("the page has %q", no)
		}
	}
	if !strings.Contains(html, "default-src 'none'") {
		t.Error("the page has no rules")
	}
}

func TestReadingAPageIsAsked(t *testing.T) {
	l := aList()
	has := func() bool {
		return slices.ContainsFunc(programs(State{}, l, System{Browser: true})[0].Rows, func(r Row) bool { return r.Do == "browser reads on" })
	}
	if l.Browser, l.MayRead = true, false; has() {
		t.Error("offered by a computer that wasn’t paired for it")
	}
	if l.Browser, l.MayRead = false, true; has() {
		t.Error("offered without the browser")
	}
	if l.Browser = true; !has() {
		t.Error("it isn’t in the window")
	}
	if title, _ := gives("browser reads on", -1, l, System{}); title == "" {
		t.Error("nothing is asked")
	}
	if title, _ := gives("browser reads off", -1, l, System{}); title != "" {
		t.Error("switching it off is asked")
	}
}
