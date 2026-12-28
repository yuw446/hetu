package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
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

// Pictures on a PC with an NVIDIA card, made by stable-diffusion.cpp's sd-cli, a program without a window. It's started for each picture and ends
// with it, so nothing listens on a port and the card's memory is free again after each.
//
// Hetu sends what it sends to Draw Things: words, a size and pictures (picture.go). It can't name a file, a model or an option. The client only
// runs the very files it knows by their sums (painter-files.go), and it doesn't fetch them: someone puts them in painterDir.

const (
	painterPlace = "sd-cli" // in place of an address, as claudePlace is
	painterName  = "The graphics card"
	paintMost    = 7 << 20 // points of what is made and all it joins: six pictures and one, 1024 by 1024, is the most that was tried
	paintMemory  = 24 << 30
	mostSaid     = 64 << 10
)

// Variables for the tests alone.
var (
	paintsHere  = func() bool { return runtime.GOOS == "windows" }
	painterFor  = 5 * time.Minute
	roomFor     = 2 * time.Minute // how long a picture waits for room on the card
	lookEvery   = 2 * time.Second
	cardMemory  = cardMemoryHere
	ollamaPlace = "http://127.0.0.1:11434"
	painterDir  = func() (string, error) {
		if d := os.Getenv("HETU_CLIENT_HOME"); d != "" {
			return filepath.Join(d, "painter"), nil
		}
		base, err := os.UserCacheDir() // on Windows the part of a person's folder that stays on this computer
		return filepath.Join(base, "Hetu client", "painter"), err
	}
)

// painterFile is one that has to be there, in the folder program or models of painterDir.
type painterFile struct {
	Name string
	Size int64
	Sum  string
}

const (
	noPainter  = "The program that makes pictures on that computer isn’t there, or was changed. Look in the Hetu app’s Settings there."
	noRoom     = "The graphics card on that computer is busy with something else. Try again when it’s done."
	noPainting = "The program that makes pictures on that computer ended without one."
)

func paintingsDir() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "paintings"), err
}

// sweepPaintings takes away what a client that was killed left behind. Windows ended its program together with it.
func sweepPaintings() {
	if dir, err := paintingsDir(); err == nil {
		_ = os.RemoveAll(dir)
	}
}

// ---------- the files ----------

// painterThere says in words what is missing, or nothing. It only looks at names and sizes, since it's asked every minute.
func painterThere(m painterModel) (why string) {
	if !paintsHere() {
		return "Only on Windows so far"
	}
	dir, err := painterDir()
	if err != nil {
		return "Its folder can’t be found"
	}
	in := func(folder string, files []painterFile) bool {
		for _, f := range files {
			if info, err := os.Lstat(filepath.Join(dir, folder, f.Name)); err != nil || !info.Mode().IsRegular() || info.Size() != f.Size {
				return false
			}
		}
		return true
	}
	if !in(programFolder, painterProgram) || !in(modelsFolder, m.Files) {
		return "Its files aren’t here, or were changed"
	}
	return ""
}

// known is which model files were read through since this client started, as they were then. They're large, so not before each picture.
var known = struct {
	sync.Mutex
	as map[string]string
}{as: map[string]string{}}

// checkPainter reads the files through and compares their sums: the program's before each run, a model's once, and again when it changed.
// Nothing else may be in the program's folder, because Windows looks there for the libraries it loads.
func checkPainter(ctx context.Context, dir string, m painterModel) error {
	there, err := os.ReadDir(filepath.Join(dir, programFolder))
	if err != nil || len(there) != len(painterProgram) {
		return Trouble{noPainter, true}
	}
	wrong := make([]bool, len(painterProgram)) // all at once: together they're over a gigabyte
	var wait sync.WaitGroup
	for i, f := range painterProgram {
		wait.Go(func() {
			sum, err := sumOf(filepath.Join(dir, programFolder, f.Name))
			wrong[i] = err != nil || sum != f.Sum
		})
	}
	if wait.Wait(); slices.Contains(wrong, true) {
		return Trouble{noPainter, true}
	}
	known.Lock()
	defer known.Unlock()
	for _, f := range m.Files {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		at := filepath.Join(dir, modelsFolder, f.Name)
		info, err := os.Lstat(at)
		if err != nil || !info.Mode().IsRegular() {
			return Trouble{noPainter, true}
		}
		is := fmt.Sprint(info.Size(), info.ModTime().UnixNano())
		if known.as[at] == is {
			continue
		}
		if sum, err := sumOf(at); err != nil || sum != f.Sum {
			return Trouble{noPainter, true}
		}
		known.as[at] = is
	}
	return nil
}

func painterHere() (all []Model, up bool) {
	for _, m := range painterModels {
		if painterThere(m) == "" {
			all = append(all, Model{Place: painterPlace, Name: m.Name, Sees: true, Makes: true})
		}
	}
	return all, len(all) > 0
}

// painterCalled is the model of that name. One this client doesn't know has no files, so it isn't there.
func painterCalled(name string) (painterModel, bool) {
	i := slices.IndexFunc(painterModels, func(m painterModel) bool { return m.Name == name })
	if i < 0 {
		return painterModel{}, false
	}
	return painterModels[i], true
}

// ---------- room on the card ----------

// room is what a picture takes of the card's memory, in bytes: measured on an RTX 3090 from one picture to six joined, and one or two GB more to be
// safe. FLUX.2 took 8.3 to 13.6 GB, FLUX.3 9.6 to 14.4. points: of what is made and all it joins.
func (m painterModel) room(points int) uint64 {
	return m.Takes + uint64(points)*900
}

// makeRoom waits until the card has that much free. First it asks Ollama to let go of the models that are shared with Hetu, and of no others. Ollama
// lets one that is answering finish. Nothing else on this computer is asked to end or ended: a game goes on, and the picture waits.
func makeRoom(ctx context.Context, s Settings, need uint64) error {
	until := time.Now().Add(roomFor)
	for asked := false; ; {
		free, ok := cardMemory()
		if !ok {
			return Trouble{"That computer’s graphics card can’t be read. Pictures there need one by NVIDIA.", true}
		}
		if free >= need {
			return nil
		}
		if !asked {
			asked = true
			letGo(ctx, s)
			continue
		}
		if time.Now().After(until) {
			return Trouble{noRoom, true}
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(lookEvery):
		}
	}
}

func letGo(ctx context.Context, s Settings) {
	var now struct{ Models []struct{ Name string } }
	if getJSON(ctx, ollamaPlace+"/api/ps", nil, &now) != nil {
		return
	}
	for _, m := range now.Models {
		if slices.ContainsFunc(s.Shared, func(x Shared) bool { return x.Kind == "" && x.Place == ollamaPlace && x.Model == m.Name }) {
			_ = getJSON(ctx, ollamaPlace+"/api/generate", map[string]any{"model": m.Name, "keep_alive": 0}, &struct{}{})
		}
	}
}

// ---------- one picture ----------

// paintWords is the words as the program may have them. It reads <image:…>, <lora:…> and the like as files to open, so no angle bracket gets
// through, nor a character that doesn't show. Round and square brackets it takes for more or less weight, and drops them, unless they come after
// a backslash.
func paintWords(text string) string {
	return strings.NewReplacer("<", "‹", ">", "›", `\`, `\\`, "(", `\(`, ")", `\)`, "[", `\[`, "]", `\]`).Replace(plain(strings.ToValidUTF8(text, "")))
}

// paintCommand is the one way the program is started. dir: this picture's own folder. Files in it go by their names alone, since the program reads
// a % in where to write as a place for a number.
func paintCommand(ctx context.Context, at, dir string, m painterModel, d drawing) *exec.Cmd {
	model := func(i int) string { return filepath.Join(at, modelsFolder, m.Files[i].Name) }
	args := []string{"--diffusion-model", model(0), "--llm", model(1), "--vae", model(2), "--prompt-file", "words.txt",
		"--cfg-scale", "1", "--steps", strconv.Itoa(m.Steps), "--sampling-method", "euler",
		"-W", strconv.Itoa(d.Width), "-H", strconv.Itoa(d.Height), "--seed", strconv.Itoa(int(d.Seed)), "--disable-image-metadata", "-o", "made.png"}
	for i := range d.from {
		args = append(args, "-r", fromFile(i))
	}
	c := exec.CommandContext(ctx, filepath.Join(at, programFolder, painterProgram[0].Name), args...)
	c.Dir = dir
	c.Env = bareEnv(c.Path)
	c.WaitDelay = 10 * time.Second
	return c
}

func fromFile(i int) string { return fmt.Sprintf("from-%d.png", i+1) }

func paint(ctx context.Context, s Settings, m painterModel, d drawing) (image.Image, error) {
	at, err := painterDir()
	if err != nil || painterThere(m) != "" {
		return nil, Trouble{noPainter, true}
	}
	return paintAfter(ctx, at, m, d, func() error {
		if err := makeRoom(ctx, s, m.room(d.Width*d.Height*(len(d.from)+1))); err != nil {
			return err
		}
		return countPicture(s)
	})
}

// paintAfter reads the files through, has ready say whether it may go on, and makes the picture. at: painterDir.
func paintAfter(ctx context.Context, at string, m painterModel, d drawing, ready func() error) (image.Image, error) {
	if err := checkPainter(ctx, at, m); err != nil {
		return nil, err
	}
	if err := ready(); err != nil {
		return nil, err
	}
	base, err := paintingsDir()
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(base, 0o700); err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp(base, "")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	if err := os.WriteFile(filepath.Join(dir, "words.txt"), []byte(paintWords(d.Prompt)+boxWords(d.boxes)), 0o600); err != nil {
		return nil, err
	}
	for i, from := range d.from {
		w, h := near(from, d.Width, d.Height)
		var b bytes.Buffer
		if err := png.Encode(&b, fitted(from, w, h)); err != nil {
			return nil, err
		}
		if err := os.WriteFile(filepath.Join(dir, fromFile(i)), b.Bytes(), 0o600); err != nil {
			return nil, err
		}
	}
	ctx, end := context.WithTimeoutCause(ctx, painterFor, Trouble{"The picture took too long, so that computer stopped it.", false})
	defer end()
	c := paintCommand(ctx, at, dir, m, d)
	said := &bytes.Buffer{}
	w := &capped{w: said, left: mostSaid}
	c.Stdout, c.Stderr = w, w
	release, err := startBound(c, paintMemory)
	if err != nil {
		return nil, Trouble{"The program that makes pictures didn’t start on that computer.", false}
	}
	err = c.Wait()
	release()
	if ctx.Err() != nil {
		var why Trouble
		if errors.As(context.Cause(ctx), &why) {
			return nil, why
		}
		return nil, ctx.Err()
	}
	if err != nil {
		if strings.Contains(strings.ToLower(said.String()), "out of memory") {
			return nil, Trouble{noRoom, false}
		}
		return nil, Trouble{noPainting, false}
	}
	f, err := os.Open(filepath.Join(dir, "made.png"))
	if err != nil {
		return nil, Trouble{noPainting, false}
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxMade))
	if err != nil {
		return nil, Trouble{noPainting, false}
	}
	p, err := opened(b, "png")
	if err != nil || p.Bounds().Dx() != d.Width || p.Bounds().Dy() != d.Height {
		return nil, Trouble{noPainting, false}
	}
	return p, nil
}

func runPainter(ctx context.Context, s Settings, name string, request json.RawMessage, say func(string)) error {
	m, ok := painterCalled(name)
	if !ok {
		return Trouble{noPainter, true}
	}
	d, err := drawingOf(request, paintMost)
	if err != nil {
		return err
	}
	if len(d.boxes) > 0 && !m.Boxes {
		return Trouble{noBoxes, true}
	}
	p, err := paint(ctx, s, m, d)
	if err != nil {
		return err
	}
	text, err := packed(p)
	if err != nil {
		return err
	}
	say(text)
	return nil
}

// paintersForFront is what Settings says about them, there or not.
func paintersForFront() (all []any) {
	for _, m := range painterModels {
		all = append(all, map[string]any{"name": m.Name, "why": painterThere(m), "about": m.About})
	}
	return all
}
