package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// One picture of a .blend from a File card, rendered with Blender on this Mac and sent back. Someone pressed Render on the card, and
// someone here says yes. See "One picture of a file" in ../client/CONTRACT.md.
//
// It's a render like those in render.go, with the same command and the same look at the scene (scene.py), and a file that comes like one
// that opens in a program (open.go). No scene is added here for it, and no connected AI can ask for it: Hetu doesn't offer it to them.

const (
	kindStill   = "still"
	stillsDaily = 30 // counted before the question
	stillLog    = "render.log"
)

// Variables for the tests alone.
var (
	stillFor   = 10 * time.Minute
	stillsHere = func() bool { return runtime.GOOS == "darwin" }
	stillFree  = uint64(5 << 30)
	startStill = startTied
	blenderAt  = func(p Program) string { return filepath.Join(p.App, "Contents", "MacOS", "Blender") }
)

var errOldBlender = Trouble{"Rendering needs Blender 5.3.1 or a later 5.3 on that computer.", true}

// offerOfStill: it comes with Blender, once that is switched on for files here and the computer was paired for renders.
func offerOfStill(s Settings) []Offer {
	p, _ := programOf("blender")
	if _, on := s.Open[p.ID]; !on || !stillsHere() || !slices.Contains(s.May, kindRender) || !here.Here(p) {
		return nil
	}
	return []Offer{{Engine: kindStill, ID: p.ID, Name: p.Name, On: stillVersion(p)}}
}

func stillVersion(p Program) bool {
	v, err := here.Version(p)
	return err == nil && rightBlender("Blender "+v)
}

func stillsDir() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "stills"), err
}

// sweepStills ends a Blender that a killed client left behind, and takes away what it had.
func sweepStills() {
	dir, err := stillsDir()
	if _, no := os.Stat(dir); err != nil || no != nil {
		return
	}
	p, _ := programOf("blender")
	if me, err := os.Executable(); err == nil {
		endLeft(dir, []string{blenderAt(p), me + " " + tiedWord})
	}
	_ = os.RemoveAll(dir)
}

// takeStill is take, for one of these. It stands in no line: someone has to answer first.
func (c *client) takeStill(j *job) {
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
		picture, err := c.still(j)
		if j.ctx.Err() != nil { // Hetu took it back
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
		for at := 0; at < len(picture); at += maxPiece {
			c.say(j, said{Text: picture[at:min(at+maxPiece, len(picture))]})
		}
		c.say(j, said{Done: true, Tokens: &Tokens{}})
	})
}

func (c *client) still(j *job) (string, error) {
	var r struct {
		Name string
		Size int64
		Sum  string
	}
	if len(j.request) > maxDo || json.Unmarshal(j.request, &r) != nil || !jobID.MatchString(j.id) || !sumID.MatchString(r.Sum) || r.Size < 1 {
		return "", Trouble{"That computer didn’t understand the job.", true}
	}
	p, _ := programOf("blender")
	name := fileName(r.Name)
	switch {
	case j.what != p.ID:
		return "", Trouble{"That needs a newer Hetu app.", true}
	case !strings.HasSuffix(name, ".blend"):
		return "", Trouble{"Only .blend files can be rendered.", true}
	case r.Size > mostSize:
		return "", Trouble{fmt.Sprintf("Files up to %d MB can be rendered from a card.", mostSize>>20), true}
	}
	if err := c.mayStill(p); err != nil {
		return "", err
	}
	if !c.stills.one.TryLock() {
		return "", Trouble{"A render is under way on that computer already.", true}
	}
	defer c.stills.one.Unlock()
	if err := changePlan(func(p *Plan) error { // before the question, so asking has an end too
		if p.Stills >= stillsDaily {
			return Trouble{fmt.Sprintf("That computer renders %d pictures a day at most.", stillsDaily), true}
		}
		p.Stills++
		return nil
	}); err != nil {
		return "", err
	}
	if _, err := c.question(j.ctx, j, func(s *State) { s.File, s.Size, s.In, s.Still = name, sizeOf(r.Size), p.Name, true }); err != nil {
		return "", err
	}
	defer c.friends.mine()()
	if !c.graphics.TryLock() { // only now, so that pictures can be made while the question waits
		return "", Trouble{"That computer is making a picture just now. Try again when it’s done.", true}
	}
	defer c.graphics.Unlock()
	c.say(j, said{Begins: true})

	ctx, stop := context.WithCancelCause(j.ctx)
	defer stop(nil)
	c.stills.set(stop)
	defer c.stills.set(nil)
	c.change(func(s *State) { s.Rendering = name })
	defer c.change(func(s *State) { s.Rendering = "" })
	picture, err := c.renderStill(ctx, p, &openFile{Job: j.id, Program: p.ID, Dir: rand.Text()[:16], Name: name, Sum: r.Sum}, r.Size)
	if err != nil {
		return "", because(ctx, err)
	}
	return picture, nil
}

// mayStill: whether Blender is switched on here, still the one that was, and new enough.
func (c *client) mayStill(p Program) error {
	s, err := load()
	if err != nil {
		return err
	}
	if len(offerOfStill(s)) == 0 {
		return Trouble{"Blender isn’t switched on for that at that computer.", true}
	}
	if err := c.opener.trusted(p); err != nil {
		return err
	}
	if !stillVersion(p) {
		return errOldBlender
	}
	return nil
}

func (c *client) renderStill(ctx context.Context, p Program, x *openFile, size int64) (string, error) {
	base, err := stillsDir()
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(base, 0o700); err != nil {
		return "", err
	}
	if free, err := freeAt(base); err != nil || free < stillFree {
		return "", Trouble{"That computer has too little free space for a render.", true}
	}
	at := filepath.Join(base, x.Dir)
	defer os.RemoveAll(at)
	getting, enough := context.WithTimeoutCause(ctx, fetchFor, Trouble{"The file took too long to get to that computer.", true})
	defer enough()
	file, err := (&opener{c: c, dir: base}).fetch(getting, x, "blend", size)
	if err != nil {
		return "", because(getting, err)
	}
	out := filepath.Join(at, "out")
	if err := os.Mkdir(out, 0o700); err != nil {
		return "", err
	}
	if err := c.mayStill(p); err != nil { // it may have been changed since the question
		return "", err
	}
	ctx, end := context.WithTimeoutCause(ctx, stillFor, Trouble{fmt.Sprintf("It took more than %s, so that computer stopped it.", spell(stillFor)), false})
	defer end()
	cmd, sign := blenderCommand(ctx, blenderAt(p), file, []string{"HETU_STILL=1"}, "--render-output", filepath.Join(out, "f_####"), "-a", "--", "--cycles-device", "METAL")
	words := &bytes.Buffer{}
	w := &capped{w: words, left: 1 << 20}
	cmd.Stdout, cmd.Stderr = w, w
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	c.log("Rendering %s for its card.", x.Name)
	if err := runTied(cmd); err != nil || ctx.Err() != nil {
		if ctx.Err() != nil {
			return "", because(ctx, ctx.Err())
		}
		if no := refusals(words.String(), sign); len(no) > 0 {
			c.log("%s wasn’t rendered: %s", x.Name, strings.Join(no, ", "))
			return "", Trouble{"It has something in it that a render from a card doesn’t allow: " + kindsOf(no) + ".", false}
		}
		c.log("Blender ended early with %s: %v", x.Name, err)
		if d, no := settingsDir(); no == nil {
			_ = write(filepath.Join(d, stillLog), words.Bytes())
		}
		return "", Trouble{"Blender couldn’t render it. Its own words are in " + stillLog + ", in the Hetu client’s folder on that computer.", false}
	}
	frame, err := theFrame(out)
	if err != nil {
		return "", err
	}
	return frameToSend(out, frame, mostSendSide, mostSendSide) // as large as scene.py lets it be
}

// runTied runs it to its end, with the computer kept awake.
func runTied(cmd *exec.Cmd) error {
	release, err := startStill(cmd)
	if err != nil {
		return err
	}
	defer release()
	defer stayAwake()()
	return cmd.Wait()
}

// theFrame is the number of the one picture in the folder.
func theFrame(dir string) (int, error) {
	all, err := os.ReadDir(dir)
	if err != nil {
		return 0, err
	}
	if len(all) == 1 && frameFile.MatchString(all[0].Name()) {
		n, _, _ := strings.Cut(all[0].Name()[2:], ".")
		return strconv.Atoi(n)
	}
	return 0, Trouble{"Blender ended without a picture.", false}
}

// refusals is what our script said is in the scene, with the names there.
func refusals(words, sign string) []string {
	for line := range strings.Lines(words) {
		if text, ok := strings.CutPrefix(line, sign); ok {
			var d struct{ No []string }
			_ = json.Unmarshal([]byte(text), &d)
			return d.No
		}
	}
	return nil
}

// kindsOf is the same for Hetu: only our script's own words, never a name from the file, nor anything a file could have made up.
func kindsOf(no []string) string {
	kinds := []string{}
	for _, x := range no {
		what, _, _ := strings.Cut(x, " (")
		if strings.Contains(sceneScript, `no("`+what+`"`) && !slices.Contains(kinds, what) {
			kinds = append(kinds, what)
		}
	}
	if len(kinds) == 0 {
		return "something it reads from elsewhere"
	}
	return strings.Join(kinds[:min(len(kinds), 5)], ", ")
}

// stills is the one under way.
type stills struct {
	one  sync.Mutex
	mu   sync.Mutex
	stop context.CancelCauseFunc
}

func (q *stills) set(stop context.CancelCauseFunc) { q.mu.Lock(); defer q.mu.Unlock(); q.stop = stop }

// haltStill stops it, because someone at this computer said so, or it isn't allowed any more.
func (c *client) haltStill(why string) {
	c.stills.mu.Lock()
	defer c.stills.mu.Unlock()
	if c.stills.stop != nil {
		c.stills.stop(Trouble{why, false})
	}
}
