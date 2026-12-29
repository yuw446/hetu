package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// pretendBlender is started as Blender is. The "scene" it opens is a line of JSON for our script to have said, then a word for how it renders.
func pretendBlender(args []string) {
	at := slices.IndexFunc(args, func(a string) bool { return strings.HasSuffix(a, ".blend") })
	b, _ := os.ReadFile(args[at])
	finds, does, _ := strings.Cut(string(b), "\n")
	fmt.Printf("Blender 5.3.1\n%s%s\n", os.Getenv("HETU_SIGN"), finds)
	fmt.Println(`hetu:{"no":[],"first":1,"last":9999,"step":1,"wide":100,"high":100}`) // a file can't speak for the script
	if !slices.Contains(args, "-a") {
		os.Exit(0)
	}
	after := func(k string) string { return args[slices.Index(args, k)+1] }
	first, _ := strconv.Atoi(after("--frame-start"))
	last, _ := strconv.Atoi(after("--frame-end"))
	out := after("--render-output")
	_ = os.WriteFile(filepath.Join(filepath.Dir(out), "told"), []byte(strings.Join(args, "\n")+"\n"+strings.Join(os.Environ(), "\n")), 0o600)
	for i := first; i <= last; i++ {
		_ = os.WriteFile(strings.Replace(out, "####", fmt.Sprintf("%04d", i), 1)+".exr", make([]byte, 100), 0o600)
		switch does {
		case "draws":
			_ = os.WriteFile(strings.Replace(out, "####", fmt.Sprintf("%04d", i), 1)+".png", drawnFrame(1280, 700), 0o600)
			_ = os.Remove(strings.Replace(out, "####", fmt.Sprintf("%04d", i), 1) + ".exr")
		case "hangs":
			time.Sleep(time.Minute)
		case "fails":
			fmt.Println("secret: C:\\Users\\someone")
			os.Exit(1)
		}
	}
	os.Exit(0)
}

type renderHetu struct {
	*liveHetu
	typed  chan string
	dir    string
	cancel func()
	mu2    sync.Mutex
	slow   func()        // while it looks for Blender, after a yes
	frozen chan struct{} // what is logged waits for this
	shown  []string
}

const goodScene = `{"no":[],"first":1,"last":528,"step":1,"wide":2560,"high":1440}`

func renderBox(t *testing.T, does string, window bool) *renderHetu {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	t.Setenv("HOME", t.TempDir())
	me, _ := os.Executable()
	wasHere, wasBlender, wasDir, wasEvery := rendersHere, findBlender, framesDir, watchEvery
	dir := t.TempDir()
	rendersHere = func() bool { return true }
	framesDir = func() (string, error) { return dir, nil }
	watchEvery = 20 * time.Millisecond
	h := &renderHetu{liveHetu: &liveHetu{down: make(chan string, 9), hangUp: make(chan struct{})}, typed: make(chan string), dir: dir}
	findBlender = func() (string, error) {
		h.mu2.Lock()
		slow := h.slow
		h.mu2.Unlock()
		if slow != nil {
			slow()
		}
		return me, nil
	}
	log := func(format string, a ...any) {
		h.mu2.Lock()
		frozen := h.frozen
		h.mu2.Unlock()
		if frozen != nil {
			<-frozen
		}
		t.Logf(format, a...)
	}
	h.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/desk/client/jobs":
			w.WriteHeader(200)
			fmt.Fprint(w, "data: {\"type\":\"hello\"}\n\n")
			for {
				w.(http.Flusher).Flush()
				select {
				case x := <-h.down:
					fmt.Fprintf(w, "data: %s\n\n", x)
				case <-h.hangUp:
					return
				case <-r.Context().Done():
					return
				}
			}
		case "/desk/client/say":
			var b struct{ Says []said }
			_ = json.NewDecoder(r.Body).Decode(&b)
			h.liveHetu.mu.Lock()
			h.says = append(h.says, b.Says...)
			h.liveHetu.mu.Unlock()
		}
		fmt.Fprint(w, "{}")
	}))
	if err := save(Settings{Hetu: h.URL, ID: "pc-1", Name: "PC", Token: "hetu_pc_x", May: []string{kindRender}}); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "Light bar.blend")
	_ = os.WriteFile(file, []byte(goodScene+"\n"+does), 0o600)
	if err := addScene(context.Background(), file); err != nil {
		t.Fatal(err)
	}
	s, _ := load()
	ctx, stop := context.WithCancel(context.Background())
	h.cancel = stop
	var write func(string)
	if window {
		write = func(x string) { h.mu2.Lock(); defer h.mu2.Unlock(); h.shown = append(h.shown, x) }
	}
	over := make(chan struct{})
	go func() { defer close(over); _ = stay(ctx, s, log, nil, h.typed, write) }()
	t.Cleanup(func() {
		stop()
		<-over
		h.CloseClientConnections()
		h.Close()
		rendersHere, findBlender, framesDir, watchEvery = wasHere, wasBlender, wasDir, wasEvery
	})
	return h
}

func (h *renderHetu) ask(job, id, args string) {
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"render","id":%q,"request":{"args":%s}}`, job, id, args)
}

// answer waits for how a job ended.
func (h *renderHetu) answer(t *testing.T, job string) string {
	t.Helper()
	text := ""
	wait(t, "an answer to "+job, func() bool {
		h.liveHetu.mu.Lock()
		defer h.liveHetu.mu.Unlock()
		text = ""
		for _, s := range h.says {
			if s.Job != job {
				continue
			}
			text += s.Text + s.Error
			if s.Done || s.Error != "" {
				return true
			}
		}
		return false
	})
	return text
}

var numberShown = regexp.MustCompile(`type (\d{4}) `)

func (h *renderHetu) question(t *testing.T, n int) (words, number string) {
	t.Helper()
	wait(t, "a question", func() bool { h.mu2.Lock(); defer h.mu2.Unlock(); return len(h.shown) >= n })
	h.mu2.Lock()
	defer h.mu2.Unlock()
	words = h.shown[n-1]
	return words, numberShown.FindStringSubmatch(words)[1]
}

const twoFrames = `{"scene":"Light bar","size":"half","first":3,"last":4}`

func TestRender(t *testing.T) {
	h := renderBox(t, "", true)
	h.ask("a", "start", twoFrames)
	words, number := h.question(t, 1)
	if !strings.Contains(words, "“Light bar”") || !strings.Contains(words, "frames 3 to 4 (2 frames), 1280x720") {
		t.Errorf("asked %q", words)
	}
	h.typed <- number
	if said := h.answer(t, "a"); !strings.HasPrefix(said, "Started: Light bar, frames 3 to 4.") {
		t.Fatalf("said %q", said)
	}
	n := 0
	wait(t, "the end", func() bool {
		n++
		h.ask(fmt.Sprint("s", n), "status", "{}")
		return strings.HasPrefix(h.answer(t, fmt.Sprint("s", n)), "Light bar is done: 2 frames")
	})
	dirs, _ := filepath.Glob(filepath.Join(h.dir, "* Light bar *"))
	if len(dirs) != 1 {
		t.Fatalf("folders %v", dirs)
	}
	b, _ := os.ReadFile(filepath.Join(dirs[0], "told"))
	told := string(b)
	for _, must := range []string{"--factory-startup\n--offline-mode\n--disable-autoexec\n", "\n--frame-start\n3\n--frame-end\n4\n-a\n--\n--cycles-device\nOPTIX\n", "HETU_SIZE=50"} {
		if !strings.Contains(told, must) {
			t.Errorf("Blender wasn’t told %q", must)
		}
	}
	if strings.Contains(told, "hetu_pc_x") {
		t.Error("Blender got the token")
	}
	h.liveHetu.mu.Lock()
	defer h.liveHetu.mu.Unlock()
	for _, s := range h.says {
		if strings.Contains(s.Text+s.Error, h.dir) {
			t.Errorf("Hetu heard a path: %q", s.Text+s.Error)
		}
	}
}

func TestRenderNeedsAYes(t *testing.T) {
	h := renderBox(t, "", true)
	h.ask("a", "start", twoFrames)
	_, number := h.question(t, 1)
	wrong := "1000"
	if number == wrong {
		wrong = "1001"
	}
	h.typed <- wrong
	if said := h.answer(t, "a"); said != errNoYes.Text {
		t.Errorf("said %q", said)
	}
	h.typed <- number // too late
	h.ask("b", "start", twoFrames)
	if said := h.answer(t, "b"); !strings.Contains(said, "Try again in") {
		t.Errorf("asked again at once: %q", said)
	}
	if all, _ := os.ReadDir(h.dir); len(all) != 0 {
		t.Errorf("rendered without a yes: %v", all)
	}
}

func TestRenderWithoutAWindow(t *testing.T) {
	h := renderBox(t, "", false)
	h.ask("a", "start", twoFrames)
	if said := h.answer(t, "a"); !strings.Contains(said, "ask someone first") {
		t.Errorf("said %q", said)
	}
}

func TestRenderRefuses(t *testing.T) {
	h := renderBox(t, "", true)
	for i, x := range []struct{ id, args, says string }{
		{"start", `{"scene":"Other","size":"half","first":3,"last":4}`, "“scene” has to be"},
		{"start", `{"scene":"Light bar","size":"huge","first":3,"last":4}`, "“size” has to be"},
		{"start", `{"scene":"Light bar","size":"half","first":0,"last":4}`, "“first” has to be"},
		{"start", `{"scene":"Light bar","size":"half","first":3,"last":529}`, "“last” has to be"},
		{"start", `{"scene":"Light bar","size":"half","first":5,"last":4}`, "has frames 1 to 528"},
		{"start", `{"scene":"Light bar","size":"half","first":3.5,"last":4}`, "a whole number"},
		{"start", `{"scene":"Light bar","size":"half","first":3,"last":4,"output":"C:\\x"}`, "doesn’t take “output”"},
		{"start", `{"scene":"Light bar","size":"half","first":3}`, "needs “last”"},
		{"stop", `{"x":1}`, "doesn’t take"},
		{"run", `{}`, "newer Hetu client"},
		{"stop", `{}`, "No render was started"},
	} {
		job := fmt.Sprint("r", i)
		h.ask(job, x.id, x.args)
		if said := h.answer(t, job); !strings.Contains(said, x.says) {
			t.Errorf("%s %s: said %q", x.id, x.args, said)
		}
	}
	h.mu2.Lock()
	defer h.mu2.Unlock()
	if len(h.shown) != 0 {
		t.Errorf("it asked: %q", h.shown)
	}
}

func TestRenderStops(t *testing.T) {
	h := renderBox(t, "hangs", true)
	h.ask("a", "start", twoFrames)
	_, number := h.question(t, 1)
	h.typed <- number
	h.answer(t, "a")
	h.ask("b", "start", twoFrames)
	if said := h.answer(t, "b"); !strings.Contains(said, "under way") {
		t.Errorf("a second one: %q", said)
	}
	h.hangUp <- struct{}{} // a render outlives the line
	h.ask("c", "status", "{}")
	if said := h.answer(t, "c"); !strings.HasPrefix(said, "Rendering Light bar") {
		t.Errorf("after the line dropped: %q", said)
	}
	h.ask("d", "stop", "{}")
	if said := h.answer(t, "d"); !strings.HasPrefix(said, "Stopping it") {
		t.Errorf("said %q", said)
	}
	n := 0
	wait(t, "the stop", func() bool {
		n++
		h.ask(fmt.Sprint("s", n), "status", "{}")
		return strings.Contains(h.answer(t, fmt.Sprint("s", n)), "stopped through Hetu. 1 of 2 frames done")
	})
}

func TestRenderEndsWithTheClient(t *testing.T) {
	h := renderBox(t, "hangs", true)
	h.ask("a", "start", twoFrames)
	_, number := h.question(t, 1)
	h.typed <- number
	h.answer(t, "a")
	since := time.Now()
	h.cancel() // the cleanup waits until it's over
	t.Cleanup(func() {
		if time.Since(since) > 20*time.Second {
			t.Error("Blender went on after the client ended")
		}
	})
}

func TestRenderFails(t *testing.T) {
	h := renderBox(t, "fails", true)
	h.ask("a", "start", twoFrames)
	_, number := h.question(t, 1)
	h.typed <- number
	h.answer(t, "a")
	n, said := 0, ""
	wait(t, "the end", func() bool {
		n++
		h.ask(fmt.Sprint("s", n), "status", "{}")
		said = h.answer(t, fmt.Sprint("s", n))
		return strings.Contains(said, "ended early")
	})
	if strings.Contains(said, "secret") {
		t.Errorf("Blender’s own words went to Hetu: %q", said)
	}
}

func TestRenderTakesTooMuch(t *testing.T) {
	was := mostRendered
	mostRendered = 50
	defer func() { mostRendered = was }()
	h := renderBox(t, "hangs", true)
	h.ask("a", "start", twoFrames)
	_, number := h.question(t, 1)
	h.typed <- number
	h.answer(t, "a")
	n := 0
	wait(t, "the stop", func() bool {
		n++
		h.ask(fmt.Sprint("s", n), "status", "{}")
		return strings.Contains(h.answer(t, fmt.Sprint("s", n)), "too much space")
	})
	h.cancel()
}

func TestRenderTakenBack(t *testing.T) {
	h := renderBox(t, "", true)
	looked := make(chan struct{})
	h.mu2.Lock()
	h.slow = func() {
		h.down <- `{"type":"stop","job":"a"}`
		time.Sleep(300 * time.Millisecond)
		close(looked)
	}
	h.mu2.Unlock()
	h.ask("a", "start", twoFrames)
	_, number := h.question(t, 1)
	h.typed <- number
	<-looked
	time.Sleep(200 * time.Millisecond)
	h.ask("b", "status", "{}")
	if said := h.answer(t, "b"); !strings.HasPrefix(said, "No render was started") {
		t.Errorf("said %q", said)
	}
	if all, _ := os.ReadDir(h.dir); len(all) != 0 {
		t.Errorf("left behind: %v", all)
	}
}

func TestRenderInAFrozenWindow(t *testing.T) {
	was := mostRendered
	mostRendered = 50
	defer func() { mostRendered = was }()
	h := renderBox(t, "hangs", true)
	h.ask("a", "start", twoFrames)
	_, number := h.question(t, 1)
	frozen := make(chan struct{})
	h.mu2.Lock()
	h.frozen = frozen
	h.mu2.Unlock()
	defer close(frozen)
	h.typed <- number
	n := 0
	wait(t, "the stop", func() bool {
		n++
		h.ask(fmt.Sprint("s", n), "status", "{}")
		return strings.Contains(h.answer(t, fmt.Sprint("s", n)), "too much space")
	})
}

func TestAside(t *testing.T) {
	hold, got := make(chan struct{}), make(chan string, 999)
	say, flush := aside(func(x string) { <-hold; got <- x })
	for i := range 500 { // more than fits, and none of it waits
		say(strconv.Itoa(i))
	}
	close(hold)
	flush()
	say("late")
	if len(got) < 200 || len(got) > 201 || <-got != "0" {
		t.Errorf("printed %d", len(got))
	}
}

func TestRenderOfAChangedCopy(t *testing.T) {
	h := renderBox(t, "", true)
	d, _ := scenesDir()
	all, _ := filepath.Glob(filepath.Join(d, "*.blend"))
	_ = os.WriteFile(all[0], []byte(goodScene+"\nother"), 0o600)
	h.ask("a", "start", twoFrames)
	_, number := h.question(t, 1)
	h.typed <- number
	if said := h.answer(t, "a"); !strings.Contains(said, "changed") {
		t.Errorf("said %q", said)
	}
}

func TestRenderDailyLimit(t *testing.T) {
	h := renderBox(t, "", true)
	_ = changePlan(func(p *Plan) error { p.Renders = rendersDaily; return nil })
	h.ask("a", "start", twoFrames)
	if said := h.answer(t, "a"); !strings.Contains(said, "5 times a day") {
		t.Errorf("said %q", said)
	}
}

func TestAddScene(t *testing.T) {
	renderBox(t, "", true)
	for name, text := range map[string]string{
		"doesn’t allow":    `{"no":["a script that is set to run (x)"],"first":1,"last":2,"step":1,"wide":100,"high":100}`,
		"odd frames":       `{"no":[],"first":1,"last":20,"step":2,"wide":100,"high":100}`,
		"couldn’t open":    `not json`,
		"is there already": goodScene + "\n",
	} {
		file := filepath.Join(t.TempDir(), "x.blend")
		_ = os.WriteFile(file, []byte(text), 0o600)
		if err := addScene(context.Background(), file); err == nil || !strings.Contains(err.Error(), name) {
			t.Errorf("%s: %v", name, err)
		}
	}
	d, _ := scenesDir()
	if all, _ := os.ReadDir(d); len(all) != 1 {
		t.Errorf("left behind: %v", all)
	}
}

func TestRightBlender(t *testing.T) {
	for said, right := range map[string]bool{"Blender 5.3.1\n\tbuild": true, "Blender 5.3.10 LTS": true, "Blender 5.3.0": false, "Blender 5.2.9": false, "Blender 5.4.1": false, "Blender 15.3.1": false, "": false} {
		if rightBlender(said) != right {
			t.Errorf("%q", said)
		}
	}
}

func TestAbilities(t *testing.T) {
	if x := abilitiesOn("windows"); slices.Contains(x, kindTool) || !slices.Contains(x, kindRender) || !slices.Contains(x, kindAgent) {
		t.Errorf("Windows: %v", x)
	}
	if x := abilitiesOn("darwin"); !slices.Contains(x, kindTool) || !slices.Contains(x, kindRender) {
		t.Errorf("Mac: %v", x)
	}
	if runtime.GOOS != "windows" && len(offersToRender(Settings{May: []string{kindRender}, Scenes: []Scene{{Name: "x"}}})) != 0 {
		t.Error("only Windows renders")
	}
}

// rendered has a render done, and gives how to ask for a frame of it.
func (h *renderHetu) rendered(t *testing.T, name string, question int) (words, id string) {
	t.Helper()
	h.ask(name, "start", twoFrames)
	words, number := h.question(t, question)
	h.typed <- number
	said := h.answer(t, name)
	if !strings.HasPrefix(said, "Started") {
		t.Fatalf("said %q", said)
	}
	if m := regexp.MustCompile(`this render is ([a-z2-7]{12})\.$`).FindStringSubmatch(said); m != nil {
		id = m[1]
	}
	n := 0
	wait(t, "the end", func() bool {
		n++
		h.ask(fmt.Sprint(name, "s", n), "status", "{}")
		return strings.Contains(h.answer(t, fmt.Sprint(name, "s", n)), "is done")
	})
	return words, id
}

func sending(t *testing.T, how string) {
	t.Helper()
	s, _ := load()
	if err := setRender(context.Background(), s, []string{"send", how}); err != nil {
		t.Fatal(err)
	}
}

func TestRenderSendsAPicture(t *testing.T) {
	h := renderBox(t, "draws", true)
	sending(t, "on")
	s, _ := load()
	if o := offersToRender(s); len(o) != 4 || o[3].ID != "picture" || o[3].Asks || strings.Contains(o[0].About, "stay") {
		t.Errorf("offers %+v", o)
	}
	words, id := h.rendered(t, "a", 1)
	if !strings.Contains(words, "Its pictures may go to your Hetu.") {
		t.Errorf("asked %q", words)
	}
	h.ask("p", "picture", frame(id, "4"))
	b, err := base64.StdEncoding.DecodeString(h.answer(t, "p"))
	if err != nil {
		t.Fatal(err)
	}
	is, kind, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil || kind != "jpeg" || is.Width != 1280 || is.Height != 700 || bytes.Contains(b, []byte("secret")) {
		t.Errorf("%s of %dx%d, %v", kind, is.Width, is.Height, err)
	}
	for i, x := range []struct{ args, says string }{
		{frame(id, "5"), "frames 3 to 4"},
		{frame(id, `"../f_0003"`), "has to be a number"},
		{frame(id, `3,"folder":"x"`), "doesn’t take"},
		{frame("", "4"), "no such render"},
		{frame("abcdefghijkl", "4"), "no such render"},
		{`{"frame":4}`, "needs “render”"},
	} {
		h.ask(fmt.Sprint("x", i), "picture", x.args)
		if said := h.answer(t, fmt.Sprint("x", i)); !strings.Contains(said, x.says) {
			t.Errorf("%s: said %q", x.args, said)
		}
	}
	_ = changePlan(func(p *Plan) error {
		if p.RenderPictures != 1 {
			t.Errorf("counted %d", p.RenderPictures)
		}
		p.RenderPictures = picturesDaily
		return nil
	})
	h.ask("full", "picture", frame(id, "4"))
	if said := h.answer(t, "full"); !strings.Contains(said, "30 pictures of renders a day") {
		t.Errorf("said %q", said)
	}
	sending(t, "off")
	sending(t, "on") // the yes from before is over all the same
	h.ask("off", "picture", frame(id, "4"))
	if said := h.answer(t, "off"); !strings.Contains(said, "didn’t allow its pictures") {
		t.Errorf("said %q", said)
	}
}

func TestRenderSendsNothingUnasked(t *testing.T) {
	h := renderBox(t, "draws", true)
	was := renderID
	renderID = func() string { return "abcdefghijkl" }
	t.Cleanup(func() { renderID = was })
	h.ask("n", "picture", frame("abcdefghijkl", "4"))
	if said := h.answer(t, "n"); !strings.Contains(said, "no such render") {
		t.Errorf("said %q", said)
	}
	if words, id := h.rendered(t, "a", 1); strings.Contains(words, "Its pictures") || id != "" {
		t.Errorf("asked %q", words)
	}
	h.ask("p", "picture", frame("abcdefghijkl", "4"))
	if said := h.answer(t, "p"); !strings.Contains(said, "didn’t allow its pictures") {
		t.Errorf("said %q", said)
	}
	sends := func() any {
		s, _ := load()
		return s.rendersForFront().(map[string]any)["sends"]
	}
	if sends() != false {
		t.Error("the app says it’s on")
	}
	sending(t, "on")
	if sends() != true {
		t.Error("the app doesn’t say it’s on")
	}
	h.ask("q", "picture", frame("abcdefghijkl", "4"))
	if said := h.answer(t, "q"); !strings.Contains(said, "didn’t allow its pictures") {
		t.Errorf("a yes from before counts: %q", said)
	}
}

func TestRenderSendsOnlyWhatIsFinished(t *testing.T) {
	h := renderBox(t, "hangs", true)
	sending(t, "on")
	h.ask("a", "start", twoFrames)
	_, number := h.question(t, 1)
	h.typed <- number
	said := h.answer(t, "a")
	id := said[len(said)-13 : len(said)-1]
	dir := ""
	wait(t, "a frame", func() bool {
		all, _ := filepath.Glob(filepath.Join(h.dir, "*", "f_0003.exr"))
		if len(all) > 0 {
			dir = filepath.Dir(all[0])
		}
		return dir != ""
	})
	_ = os.WriteFile(filepath.Join(dir, "f_0003.png"), drawnFrame(9, 9), 0o600)
	h.ask("early", "picture", frame(id, "3"))
	if said := h.answer(t, "early"); !strings.Contains(said, "isn’t finished yet") {
		t.Errorf("said %q", said)
	}
	_ = os.WriteFile(filepath.Join(dir, "f_0004.png"), nil, 0o600) // Blender began the next
	h.ask("now", "picture", frame(id, "3"))
	if _, err := base64.StdEncoding.DecodeString(h.answer(t, "now")); err != nil {
		t.Error(err)
	}
	h.ask("last", "picture", frame(id, "4"))
	if said := h.answer(t, "last"); !strings.Contains(said, "isn’t finished yet") {
		t.Errorf("said %q", said)
	}
	h.ask("s", "status", "{}")
	if said := h.answer(t, "s"); strings.Contains(said, id) {
		t.Errorf("anyone hears the id: %q", said)
	}
}

func frame(id, n string) string { return fmt.Sprintf(`{"render":%q,"frame":%s}`, id, n) }
