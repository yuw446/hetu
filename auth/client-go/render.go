package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Renders with Blender on this computer, for the AI that this person connected to their Hetu: start one, hear how far it is, stop it. See
// "Renders" in ../client/CONTRACT.md.
//
// Hetu may be broken into. All it can do here is choose one of the scenes that someone added at this computer, how large, and which frames.
// Each start needs a yes here. Blender's command is fixed, with a file's own scripts off, and nothing but numbers goes back, unless
// someone here lets the pictures go too: render_send.go.

//go:embed scene.py
var sceneScript string

const (
	kindRender   = "render"
	mostScenes   = 20
	mostScene    = 2 << 30 // bytes of a file
	rendersDaily = 5
	asksDaily    = 20 // questions
	mostFrames   = 2000
	mostLogged   = 10 << 20
)

// Variables for the tests alone.
var (
	mostRendered = int64(50 << 30) // bytes of one render
	leaveFree    = uint64(20 << 30)
	renderFor    = 6 * time.Hour
	watchEvery   = 5 * time.Second
	checkFor     = 5 * time.Minute
	rendersHere  = func() bool { return runtime.GOOS == "windows" }
	findBlender  = blenderHere
	renderID     = func() string { return strings.ToLower(rand.Text()[:12]) }
	framesDir    = func() (string, error) {
		home, err := os.UserHomeDir()
		return filepath.Join(home, "Hetu renders"), err
	}
)

// Scene is a file someone added here. The client keeps a copy of its own, named by its sum.
type Scene struct {
	Name  string `json:"name"`
	Sum   string `json:"sum"`
	First int    `json:"first"`
	Last  int    `json:"last"`
	Wide  int    `json:"wide"`
	High  int    `json:"high"`
}

var renderSizes = []string{"full", "half", "quarter"}

var renderPercent = map[string]string{"full": "100", "half": "50", "quarter": "25"}

func (s Settings) scenesHere() []Scene {
	if !rendersHere() || !slices.Contains(s.May, kindRender) {
		return nil
	}
	return s.Scenes
}

func renderFields(scenes []Scene) []Field {
	names, low, high := []string{}, 0.0, 0.0
	about := "The scene."
	for i, x := range scenes {
		names = append(names, x.Name)
		if i == 0 {
			low, high = float64(x.First), float64(x.Last)
		}
		low, high = min(low, float64(x.First)), max(high, float64(x.Last))
		if i < 5 {
			about += fmt.Sprintf(" %s has frames %d to %d, %dx%d.", x.Name, x.First, x.Last, x.Wide, x.High)
		}
	}
	return []Field{
		{Name: "scene", Kind: "choice", About: oneLine(about, 200), Need: true, Choices: names},
		{Name: "size", Kind: "choice", About: "full is the scene’s own size", Need: true, Choices: renderSizes},
		{Name: "first", Kind: "whole", About: "First frame", Need: true, Min: &low, Max: &high},
		{Name: "last", Kind: "whole", About: "Last frame, at most 2000 frames in all", Need: true, Min: &low, Max: &high},
	}
}

func offersToRender(s Settings) []Offer {
	scenes := s.scenesHere()
	if len(scenes) == 0 {
		return nil
	}
	o := func(id, name, about string, asks bool, fields []Field) Offer {
		x := Offer{Engine: kindRender, ID: id, Name: name, On: true, About: about, Asks: asks, Fields: []OfferedField{}}
		for _, f := range fields {
			x.Fields = append(x.Fields, OfferedField{f.Name, f.Kind, f.About, f.Need, f.Choices, f.Min, f.Max, f.Most})
		}
		return x
	}
	stay := "the pictures stay on that computer."
	if s.SendRenders != "" {
		stay = "“Get a frame of the render” fetches its pictures."
	}
	all := []Offer{
		o("start", "Start a render", "Renders frames of a scene with Blender on this computer’s graphics card. It answers as soon as it began; "+stay, true, renderFields(scenes)),
		o("status", "How far the render is", "Frames done, the time for each, and how the last one ended.", false, nil),
		o("stop", "Stop the render", "Stops the one under way. What is done stays on that computer.", false, nil),
	}
	if s.SendRenders != "" {
		all = append(all, o("picture", "Get a frame of the render", "Puts one finished frame of the render under way, or of the last one, into Hetu as a JPEG, for a note.", false, pictureFields()))
	}
	return all
}

// renders is the one under way, and how the last one ended. A client that ends takes its render with it.
type renders struct {
	mu    sync.Mutex
	now   *rendering
	last  string
	begun bool // between the question and Blender's start

	before  *rendering // the one that ended last, for its pictures
	sending sync.Mutex // one picture at a time
}

type rendering struct {
	scene       string
	first, last int
	dir         string
	since       time.Time
	done        int
	stop        context.CancelCauseFunc
	id          string // named in the answer to whoever asked for it, and nowhere else
	wide, high  int
	send        string // Settings.SendRenders when it was allowed, if the question said that its pictures may go to Hetu
}

func (r *rendering) all() int { return r.last - r.first + 1 }

func (r *rendering) says() string {
	text := fmt.Sprintf("%d of %d %s done", r.done, r.all(), plural(r.all(), "frame"))
	if r.done > 0 {
		each := time.Since(r.since) / time.Duration(r.done)
		text += fmt.Sprintf(", %s each on average", spell(each))
		if left := r.all() - r.done; left > 0 {
			text += fmt.Sprintf(", about %s left", spell(each*time.Duration(left)))
		}
	}
	return text
}

func spell(d time.Duration) string {
	switch {
	case d < 90*time.Second:
		n := max(1, int(d.Seconds()+.5))
		return fmt.Sprintf("%d %s", n, plural(n, "second"))
	case d < 90*time.Minute:
		return fmt.Sprintf("%d minutes", int(d.Minutes()+.5))
	}
	return strings.Replace(fmt.Sprintf("%.1f hours", d.Hours()), ".0", "", 1)
}

// halt is someone at this computer stopping the one under way.
func (q *renders) halt() {
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.now != nil {
		q.now.stop(Trouble{"It was stopped at that computer", false})
	}
}

// short is how far it is, for a front.
func (r *rendering) short() string {
	return fmt.Sprintf("%s, %d of %d %s", r.scene, r.done, r.all(), plural(r.all(), "frame"))
}

// rendersForFront is nil where none can be asked for.
func (s Settings) rendersForFront() any {
	if !rendersHere() || !slices.Contains(s.May, kindRender) {
		return nil
	}
	dir, err := framesDir()
	if err != nil {
		return nil
	}
	why := ""
	if len(s.Scenes) > 0 { // looking for it starts it, so not for someone who has nothing to render
		if _, err := findBlender(); err != nil {
			why = "Install Blender 5.3.1 or a later 5.3 from blender.org, in its usual place."
		}
	}
	return map[string]any{"scenes": append([]Scene{}, s.Scenes...), "why": why, "pictures": dir, "sends": s.SendRenders != ""}
}

// takeRender is take, for these. They stand in no line: someone may have to answer first, and a render goes on when its job is over.
func (c *client) takeRender(j *job) {
	if len(j.request) > maxDo {
		j.request = nil
	}
	c.mu.Lock()
	if c.jobs[j.id] != nil {
		c.mu.Unlock()
		return
	}
	full := len(c.jobs) >= maxJobs
	j.ctx, j.stop = context.WithCancelCause(c.ctx)
	c.jobs[j.id] = j
	c.mu.Unlock()
	if full {
		c.say(j, said{Error: fmt.Sprintf("This computer has %d things to do already.", maxJobs), Offline: true})
		return
	}
	c.say(j, said{Took: true})
	c.busy.Go(func() {
		text, err := c.doRender(j)
		if j.ctx.Err() != nil {
			return
		}
		var why Trouble
		if err != nil && !errors.As(err, &why) {
			c.log("Something went wrong: %v", err)
			why = Trouble{"Something went wrong in the Hetu client.", false}
		}
		if err != nil {
			c.say(j, said{Error: why.Text, Offline: why.Offline})
			return
		}
		for len(text) > 0 && j.ctx.Err() == nil {
			n := len(text)
			if j.what == "picture" { // base64; the others are a few words
				n = min(n, maxPiece)
			}
			c.say(j, said{Text: text[:n]})
			text = text[n:]
		}
		c.say(j, said{Done: true, Tokens: &Tokens{}})
	})
}

func (c *client) doRender(j *job) (string, error) {
	s, err := load()
	if err != nil {
		return "", err
	}
	scenes := s.scenesHere()
	if len(scenes) == 0 {
		return "", Trouble{"No scene is added at that computer.", true}
	}
	var r struct{ Args json.RawMessage }
	if len(j.request) > 0 && json.Unmarshal(j.request, &r) != nil {
		return "", Trouble{"The Hetu client didn’t understand that.", true}
	}
	switch j.what {
	case "status", "stop":
		if _, _, err := fill(nil, r.Args); err != nil {
			return "", err
		}
		return c.renders.tell(j.what == "stop"), nil
	case "picture":
		return c.framePicture(r.Args)
	case "start":
	default:
		return "", Trouble{"That needs a newer Hetu client.", true}
	}
	args, _, err := fill(renderFields(scenes), r.Args)
	if err != nil {
		return "", err
	}
	first, last := int(args["first"].(int64)), int(args["last"].(int64))
	size := args["size"].(string)
	x := scenes[slices.IndexFunc(scenes, func(x Scene) bool { return x.Name == args["scene"] })]
	if first < x.First || last > x.Last || last < first || last-first >= mostFrames {
		return "", Trouble{fmt.Sprintf("%s has frames %d to %d, and a render has %d at most.", x.Name, x.First, x.Last, mostFrames), true}
	}

	q := &c.renders
	q.mu.Lock()
	if q.now != nil || q.begun {
		q.mu.Unlock()
		return "", Trouble{"A render is under way on that computer already.", true}
	}
	q.begun = true
	q.mu.Unlock()
	defer func() { q.mu.Lock(); q.begun = false; q.mu.Unlock() }()

	if err := changePlan(func(p *Plan) error { // before the question, so asking has an end too
		if p.Renders >= rendersDaily || p.RenderAsks >= asksDaily {
			return Trouble{fmt.Sprintf("That computer renders %d times a day at most, and asks %d times.", rendersDaily, asksDaily), true}
		}
		p.RenderAsks++
		return nil
	}); err != nil {
		return "", err
	}
	all := last - first + 1
	c.words = fmt.Sprintf("Your AI asks to render “%s” with Blender on this computer:\n  frames %d to %d (%d %s), %dx%d, for %s at most", x.Name, first, last, all, plural(all, "frame"),
		x.Wide*percent(size)/100, x.High*percent(size)/100, spell(renderFor))
	send := s.SendRenders
	if send != "" {
		c.words += "\n  Its pictures may go to your Hetu."
	}
	if _, err := c.question(j.ctx, j, func(s *State) {
		s.Scene = &SceneAsked{Name: x.Name, First: first, Last: last, Wide: x.Wide * percent(size) / 100, High: x.High * percent(size) / 100, Hours: int(renderFor / time.Hour), Sends: send != ""}
	}); err != nil {
		return "", err
	}
	if s, err = load(); err != nil { // it may have taken two minutes
		return "", err
	}
	if !slices.Contains(s.scenesHere(), x) {
		return "", Trouble{"That scene isn’t there any more.", true}
	}
	return c.beginRender(j.ctx, x, size, first, last, send)
}

func percent(size string) int { n, _ := strconv.Atoi(renderPercent[size]); return n }

func (q *renders) tell(stop bool) string {
	q.mu.Lock()
	defer q.mu.Unlock()
	switch {
	case q.now == nil && q.last == "":
		return "No render was started since the Hetu client was."
	case q.now == nil && stop:
		return "No render is under way. " + q.last
	case q.now == nil:
		return q.last
	case stop:
		q.now.stop(Trouble{"It was stopped through Hetu", false})
		return "Stopping it: " + q.now.says() + "."
	}
	return fmt.Sprintf("Rendering %s: %s.", q.now.scene, q.now.says())
}

// beginRender starts one that someone allowed. use: the use that asked for it, which may be taken back while this looks at the file. Once it
// runs, it belongs to this client and not to that use. send: what the question said about its pictures.
func (c *client) beginRender(use context.Context, x Scene, size string, first, last int, send string) (string, error) {
	file, err := sceneFile(x.Sum)
	if err != nil {
		return "", err
	}
	if sum, err := sumOf(file); err != nil || sum != x.Sum {
		return "", Trouble{"The copy of that scene changed, so it isn’t used. Someone there has to add it again.", true}
	}
	blender, err := findBlender()
	if err != nil {
		return "", err
	}
	base, err := framesDir()
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(base, 0o700); err != nil {
		return "", err
	}
	if free, err := freeAt(base); err != nil || free < leaveFree {
		return "", Trouble{fmt.Sprintf("That computer has too little free space: a render leaves %d GB free.", leaveFree>>30), true}
	}
	if err := changePlan(func(p *Plan) error { p.Renders++; return nil }); err != nil {
		return "", err
	}
	dir, err := os.MkdirTemp(base, time.Now().Format("2006-01-02 15.04 ")+folderName(x.Name)+" ")
	if err != nil {
		return "", err
	}
	ctx, stop := context.WithCancelCause(c.ctx)
	ctx, end := context.WithTimeoutCause(ctx, renderFor, Trouble{fmt.Sprintf("It took more than %s, so that computer stopped it", spell(renderFor)), false})
	cmd, _ := blenderCommand(ctx, blender, file, []string{"HETU_SIZE=" + renderPercent[size]},
		"--render-output", filepath.Join(dir, "f_####"), "--frame-start", strconv.Itoa(first), "--frame-end", strconv.Itoa(last), "-a", "--", "--cycles-device", "OPTIX")
	log, err := os.OpenFile(filepath.Join(dir, "render.log"), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		stop(nil)
		end()
		return "", err
	}
	if use.Err() != nil {
		stop(nil)
		end()
		log.Close()
		_ = os.RemoveAll(dir)
		return "", use.Err()
	}
	w := &capped{w: log, left: mostLogged}
	cmd.Stdout, cmd.Stderr = w, w
	card := c.friends.mine()
	release, err := startTied(cmd)
	if err != nil {
		card()
		stop(nil)
		end()
		log.Close()
		c.log("Blender didn’t start: %v", err)
		return "", Trouble{"Blender didn’t start on that computer.", false}
	}
	r := &rendering{id: renderID(), wide: x.Wide*percent(size)/100 + 1, high: x.High*percent(size)/100 + 1, scene: x.Name, first: first, last: last, dir: dir, since: time.Now(), stop: stop, send: send}
	c.renders.mu.Lock()
	c.renders.now = r
	how := r.short()
	c.renders.mu.Unlock()
	c.change(func(s *State) { s.Rendering = how })
	c.busy.Go(func() {
		defer card()
		defer stop(nil)
		defer end()
		defer log.Close()
		awake := stayAwake()
		defer awake()
		ended := make(chan error, 1)
		go func() { ended <- cmd.Wait() }()
		var err error
		for running := true; running; {
			select {
			case err = <-ended:
				running = false
			case <-time.After(watchEvery):
			}
			done, size := framesIn(dir)
			c.renders.mu.Lock()
			r.done = done
			how := r.short()
			c.renders.mu.Unlock()
			c.change(func(s *State) { s.Rendering = how })
			if free, err := freeAt(dir); running && (size > mostRendered || err == nil && free < leaveFree) {
				stop(Trouble{"It took too much space on that computer, so it was stopped", false})
			}
		}
		release()
		c.change(func(s *State) { s.Rendering = "" })
		c.renders.over(c, r, ctx, err)
	})
	c.log("Rendering %s, frames %d to %d. The pictures go to %s", x.Name, first, last, dir) // after the watch began, which needs no window
	text := fmt.Sprintf("Started: %s, frames %d to %d. Ask how far it is from time to time. ", x.Name, first, last)
	if send != "" {
		return text + fmt.Sprintf("“Get a frame of the render” fetches a finished one: this render is %s.", r.id), nil
	}
	return text + "The pictures stay on that computer.", nil
}

// over says how it ended, in the client's own words. Blender's are in render.log, on this computer.
func (q *renders) over(c *client, r *rendering, ctx context.Context, err error) {
	q.mu.Lock()
	var why Trouble
	switch {
	case ctx.Err() != nil && errors.As(context.Cause(ctx), &why):
		q.last = fmt.Sprintf("%s: %s. %s.", r.scene, why.Text, r.says())
	case ctx.Err() != nil:
		q.last = fmt.Sprintf("%s: the Hetu client there ended. %s.", r.scene, r.says())
	case err != nil || r.done < r.all():
		q.last = fmt.Sprintf("%s: Blender ended early. %s. Its own words are in render.log beside the pictures, on that computer.", r.scene, r.says())
	default:
		q.last = fmt.Sprintf("%s is done: %d %s in %s. The pictures are on that computer.", r.scene, r.done, plural(r.done, "frame"), spell(time.Since(r.since)))
	}
	last := q.last
	q.now, q.before = nil, r
	q.mu.Unlock()
	c.log("%s They’re in %s", last, r.dir)
}

var frameFile = regexp.MustCompile(`^f_\d+\.[a-z0-9]+$`)

func framesIn(dir string) (n int, size int64) {
	all, _ := os.ReadDir(dir)
	for _, x := range all {
		if info, err := x.Info(); err == nil && info.Mode().IsRegular() {
			if size += info.Size(); frameFile.MatchString(x.Name()) && info.Size() > 0 {
				n++
			}
		}
	}
	return n, size
}

// capped lets a program say what it likes and keeps the beginning.
type capped struct {
	w    io.Writer
	left int
}

func (c *capped) Write(b []byte) (int, error) {
	n := min(len(b), c.left)
	c.left -= n
	if n > 0 {
		_, _ = c.w.Write(b[:n])
	}
	return len(b), nil
}

// ---------- Blender ----------

// blenderCommand: the one way Blender is started here. sign: what our script's line begins with.
func blenderCommand(ctx context.Context, blender, file string, env []string, more ...string) (c *exec.Cmd, sign string) {
	sign = rand.Text() + ":"
	c = exec.CommandContext(ctx, blender, append([]string{"--background", "--factory-startup", "--offline-mode", "--disable-autoexec", file,
		"--python-exit-code", "1", "--python-expr", sceneScript}, more...)...)
	c.Env = append(append(bareEnv(blender), "HETU_SIGN="+sign), env...)
	c.Dir = filepath.Dir(file)
	c.WaitDelay = 10 * time.Second
	alone(c)
	return c, sign
}

var blenderVersion = regexp.MustCompile(`^Blender (\d+)\.(\d+)\.(\d+)`)

// rightBlender: only a version our script was tried with, without the hole that older ones have (CVE-2026-119722).
func rightBlender(said string) bool {
	m := blenderVersion.FindStringSubmatch(said)
	if m == nil {
		return false
	}
	last, _ := strconv.Atoi(m[3])
	return m[1] == "5" && m[2] == "3" && last >= 1
}

var errNoBlender = Trouble{"Blender 5.3.1 or a later 5.3 isn’t installed on that computer in its usual place.", true}

// blenderHere finds it in Program Files, where only an administrator can change it.
func blenderHere() (string, error) {
	found, _ := filepath.Glob(filepath.Join(programFiles(), "Blender Foundation", "Blender *", "blender.exe"))
	for _, at := range found {
		ctx, stop := context.WithTimeout(context.Background(), time.Minute)
		c := exec.CommandContext(ctx, at, "--version")
		c.Env = bareEnv(at)
		alone(c)
		said, err := c.Output()
		stop()
		if err == nil && rightBlender(string(said)) {
			return at, nil
		}
	}
	return "", errNoBlender
}

// ---------- the scenes ----------

func scenesDir() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "scenes"), err
}

func sceneFile(sum string) (string, error) {
	d, err := scenesDir()
	return filepath.Join(d, sum+".blend"), err
}

func sumOf(file string) (string, error) {
	f, err := os.Open(file)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	_, err = io.Copy(h, f)
	return hex.EncodeToString(h.Sum(nil)), err
}

func folderName(name string) string {
	return strings.Trim(regexp.MustCompile(`[^\p{L}\p{N} _-]+`).ReplaceAllString(name, "-"), " -")
}

func forgetScenes() error {
	d, err := scenesDir()
	if err != nil {
		return err
	}
	return os.RemoveAll(d)
}

const renderHelp = `Say one of these:
  render add <file.blend>     let your AI ask for renders of this scene, after a question here each time. Add only files you trust
  render remove <name>        take a scene away. The file you added stays where it is
  render send on              let the pictures of a render go to your Hetu. The question about each render says so. "off" ends it
  render                      list them`

func setRender(ctx context.Context, s Settings, args []string) error {
	if !rendersHere() {
		return errors.New("Only the Hetu client for Windows can render.")
	}
	if !slices.Contains(s.May, kindRender) {
		return errors.New("This computer isn’t paired with Hetu for renders. Press “Let it…” beside it in Hetu’s Settings, under Computers, then type here: renew <code>.")
	}
	what := ""
	if len(args) > 0 {
		what = args[0]
	}
	rest := strings.Join(args[min(1, len(args)):], " ")
	switch {
	case what == "" && len(args) == 0:
		for _, x := range s.Scenes {
			show("%s: frames %d to %d, %dx%d", x.Name, x.First, x.Last, x.Wide, x.High)
		}
		if s.SendRenders != "" {
			show("Pictures of renders may go to your Hetu.")
		}
		show("%s", renderHelp)
		return nil
	case what == "send":
		return setSending(s, rest)
	case what == "add" && rest != "":
		return addScene(ctx, rest)
	case what == "remove" && rest != "":
		gone := Scene{}
		if err := alter(func(s *Settings) error {
			i := slices.IndexFunc(s.Scenes, func(x Scene) bool { return x.Name == rest })
			if i < 0 {
				return fmt.Errorf("There’s no scene called %s.", rest)
			}
			gone = s.Scenes[i]
			s.Scenes = slices.Delete(slices.Clone(s.Scenes), i, i+1)
			return nil
		}); err != nil {
			return err
		}
		if file, err := sceneFile(gone.Sum); err == nil {
			_ = os.Remove(file)
		}
		show("%s can’t be rendered through Hetu any more.", gone.Name)
		return nil
	}
	return errors.New(renderHelp)
}

func addScene(ctx context.Context, from string) error {
	if !strings.EqualFold(filepath.Ext(from), ".blend") {
		return errors.New("Give a .blend file.")
	}
	info, err := os.Stat(from)
	if err != nil || !info.Mode().IsRegular() || info.Size() > mostScene {
		return errors.New("There’s no such file, or it’s larger than 2 GB.")
	}
	blender, err := findBlender()
	if err != nil {
		return errors.New("Install Blender 5.3 from blender.org with its Windows installer, in its usual place, then try again. It has to be 5.3.1 or a later 5.3. One from Steam or the Microsoft Store isn’t used, but can stay.")
	}
	dir, err := scenesDir()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	// A copy first: what is looked at is what is rendered later.
	part, err := os.CreateTemp(dir, "new-*.blend")
	if err != nil {
		return err
	}
	defer os.Remove(part.Name())
	f, err := os.Open(from)
	if err != nil {
		part.Close()
		return err
	}
	_, err = io.Copy(part, io.LimitReader(f, mostScene))
	f.Close()
	if err = errors.Join(err, part.Close()); err != nil {
		return err
	}
	sum, err := sumOf(part.Name())
	if err != nil {
		return err
	}
	x, no, err := lookAtScene(ctx, blender, part.Name())
	if err != nil {
		return err
	}
	if len(no) > 0 {
		return fmt.Errorf("This scene has things in it that a render here doesn’t allow:\n  %s", strings.Join(no, "\n  "))
	}
	x.Sum = sum
	x.Name = oneLine(strings.TrimSuffix(filepath.Base(from), filepath.Ext(from)), 40)
	if folderName(x.Name) == "" {
		return errors.New("Give the file a name with letters or numbers in it.")
	}
	file, err := sceneFile(sum)
	if err != nil {
		return err
	}
	if err := os.Rename(part.Name(), file); err != nil {
		return err
	}
	if err := alter(func(s *Settings) error {
		if slices.ContainsFunc(s.Scenes, func(y Scene) bool { return y.Name == x.Name || y.Sum == sum }) {
			return errors.New("A scene with that name, or that very file, is there already. Remove it first.")
		}
		if len(s.Scenes) >= mostScenes {
			return fmt.Errorf("There are %d scenes already.", mostScenes)
		}
		s.Scenes = append(slices.Clone(s.Scenes), x)
		return nil
	}); err != nil {
		return err
	}
	hears := "Hetu gets no pictures, only how far it is."
	if s, err := load(); err == nil && s.SendRenders != "" {
		hears = "Its pictures may go to your Hetu."
	}
	show("Added %s: frames %d to %d, %dx%d. Your AI can ask for renders of it while the client runs, and you say yes in its window each time. %s", x.Name, x.First, x.Last, x.Wide, x.High, hears)
	return nil
}

// lookAtScene has Blender open it with our script, which renders nothing.
func lookAtScene(ctx context.Context, blender, file string) (x Scene, no []string, err error) {
	ctx, stop := context.WithTimeout(ctx, checkFor)
	defer stop()
	c, sign := blenderCommand(ctx, blender, file, nil)
	out := &bytes.Buffer{}
	w := &capped{w: out, left: 1 << 20}
	c.Stdout, c.Stderr = w, w
	release, err := startTied(c)
	if err != nil {
		return x, nil, fmt.Errorf("Blender didn’t start: %w", err)
	}
	defer release()
	_ = c.Wait()
	for line := range strings.Lines(out.String()) {
		text, ok := strings.CutPrefix(line, sign)
		if !ok {
			continue
		}
		var d struct {
			No                            []string
			First, Last, Step, Wide, High int
		}
		if json.Unmarshal([]byte(text), &d) != nil {
			break
		}
		if len(d.No) == 0 && (d.Step != 1 || d.First < 0 || d.Last < d.First || d.Last > 1_000_000 || d.Wide < 4 || d.High < 4 || d.Wide > 16384 || d.High > 16384) {
			d.No = []string{"odd frames or an odd size: every frame, from 0 up, and 16384 pixels a side at most"}
		}
		return Scene{First: d.First, Last: d.Last, Wide: d.Wide, High: d.High}, d.No, nil
	}
	return x, nil, errors.New("Blender couldn’t open that file, or took too long.")
}

// ---------- the question, in a window without buttons ----------

// ask puts the question under way to whoever sees this window. The number is new each time, so nothing typed before can be a yes. It's
// written on its own: a window that is frozen by selecting text in it holds up what writes there, and must not hold up the clock.
func (c *client) askTyped() {
	n, err := rand.Int(rand.Reader, big.NewInt(9000))
	if err != nil {
		return // no number, no yes
	}
	c.mu.Lock()
	c.number = strconv.Itoa(1000 + int(n.Int64()))
	text := fmt.Sprintf("\n%s\nTo allow it, type %s here, in this window, and press Enter within %s. Anything else is a no.", c.words, c.number, spell(askFor))
	c.mu.Unlock()
	go c.write(text)
}

func (c *client) typed(line string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.answer == nil || c.number == "" {
		return
	}
	got := "no"
	if strings.TrimSpace(line) == c.number {
		got = "once"
	}
	c.number = ""
	c.answer <- got
	c.answer = nil
}
