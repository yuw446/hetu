package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"
)

// Files from cards and notes, handed to an AI that works on this computer. Hetu names one by its SHA-256 and size, this computer fetches it for
// that one job, puts it in a folder the person can see, and says where. See "Files for your AI" in ../client/CONTRACT.md.
//
// Hetu could be broken into. So a file is never opened, unpacked or run here, it's marked as something from elsewhere, its name and its ending are made
// here, and there's a limit to how many come and what they take. What is deleted again is only what this client put there, by its own list.

const (
	kindHand   = "hand"
	handedID   = "files"
	mostHanded = 200 << 20 // of one file
	handedAll  = 2 << 30
	handedDay  = 20 // in 24 hours
	handedFor  = 24 * time.Hour
	handedName = 200 // characters of what Hetu calls it, for the list
)

// Variables for the tests alone.
var (
	handsHere = func() bool { return runtime.GOOS == "darwin" || runtime.GOOS == "windows" }
	handFor   = 10 * time.Minute
	handsLook = 10 * time.Minute
	handTries = 200 * time.Millisecond // between tries, while a virus scanner still holds the file
	markFile  = markHere
	handDir   = func() (string, error) {
		home, err := os.UserHomeDir()
		return filepath.Join(home, "Hetu files"), err
	}
)

// The endings a file may keep. None of them runs with a double click. The same list is in ../src/agents/given-files.js.
var handEnds = strings.Fields("pdf png jpg jpeg webp gif avif mp4 m4v webm mov mp3 m4a wav ogg flac glb gltf stl obj ply 3mf step stp blend csv tsv txt md json")

// Handed is one file on the list. At is when it was asked for.
type Handed struct {
	Dir    string    `json:"dir"`
	Name   string    `json:"name"`
	Called string    `json:"called"` // Hetu's words, to show
	Size   int64     `json:"size"`
	Sum    string    `json:"sum"`
	At     time.Time `json:"at"`
	Wrote  time.Time `json:"wrote,omitzero"` // the file's own time once it's whole. Without one it's still coming, or never came
}

// handList is what the client knows about its folder. It's in a file beside the settings.
type handList struct {
	Files []Handed    `json:"files"`
	Asked []time.Time `json:"asked"` // in the last 24 hours, also those that are gone
}

func handListFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "handed.json"), err
}

// alterHands reads the list, and writes it if f changed it. One program at a time.
func alterHands(f func(*handList) error) error {
	file, err := handListFile()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		return err
	}
	unlock, err := lock(file + ".lock")
	if err != nil {
		return err
	}
	defer unlock()
	l := handList{}
	was, err := os.ReadFile(file)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("the list of files for your AI can’t be read: %w", err)
	}
	if json.Unmarshal(was, &l) != nil { // none yet, or broken: it starts over, and what is in the folder stays there
		l = handList{}
	}
	wrong := f(&l)
	now, err := json.Marshal(l)
	if err == nil && string(now) != string(was) && (was != nil || len(l.Files)+len(l.Asked) > 0) {
		err = write(file, now)
	}
	return errors.Join(wrong, err)
}

// setHand is the command.
func setHand(s Settings, args []string) error {
	const how = "Say hand on, hand off, or hand clear to delete the files that are there now."
	if len(args) != 1 {
		return errors.New(how)
	}
	dir, err := handDir()
	if err != nil {
		return err
	}
	switch args[0] {
	case "on":
		if !handsHere() {
			return errors.New("Handing files to your AI doesn’t work on this system yet.")
		}
		if s.Token == "" {
			return errors.New("Pair this computer with Hetu first.")
		}
		s.Hand = true
		if err := save(s); err != nil {
			return err
		}
		show("An AI you connected to Hetu can have files from your cards and notes put on this computer, once you let it in Hetu’s Settings. They’re deleted after a day. A file can hold words that try to mislead an AI, so let only one read them that asks you before it acts:\n  %s", dir)
	case "off":
		s.Hand = false
		if err := save(s); err != nil {
			return err
		}
		if err := dropHands(true); err != nil {
			return err
		}
		show("No more files are put here for your AI. The ones it put there are deleted, except any that was changed.")
	case "clear":
		if err := dropHands(false); err != nil {
			return err
		}
		show("The files for your AI are deleted, except any that was changed.")
	default:
		return errors.New(how)
	}
	return nil
}

func offerOfHand(s Settings) []Offer {
	if !s.Hand || !handsHere() {
		return nil
	}
	return []Offer{{Engine: kindHand, ID: handedID, Name: "Files for AIs", On: true}}
}

// handsForFront is for "models --json": nil where this can't be done.
func (s Settings) handsForFront() (any, error) {
	if !handsHere() {
		return nil, nil
	}
	dir, err := handDir()
	if err != nil {
		return nil, err
	}
	type one struct {
		Called string    `json:"called"`
		Name   string    `json:"name"`
		Size   string    `json:"size"`
		At     time.Time `json:"at"`
	}
	files := []one{}
	err = alterHands(func(l *handList) error {
		for _, f := range slices.Backward(l.Files) {
			if !f.Wrote.IsZero() {
				files = append(files, one{f.Called, f.Name, sizeOf(f.Size), f.At})
			}
		}
		return nil
	})
	return map[string]any{"on": s.Hand, "folder": dir, "files": files}, err
}

// ---------- the folder ----------

// openHands opens the folder, which has to be a real one of this person's. Nothing that is done through it leaves it, links included.
func openHands(create bool) (*os.Root, string, error) {
	dir, err := handDir()
	if err != nil {
		return nil, "", err
	}
	if create {
		if err := os.Mkdir(dir, 0o700); err != nil && !errors.Is(err, fs.ErrExist) {
			return nil, "", err
		}
	}
	was, err := os.Lstat(dir)
	if err != nil {
		return nil, "", err
	}
	if !was.IsDir() || !mine(was) {
		return nil, "", fmt.Errorf("%s isn’t a folder of this person’s", dir)
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, "", err
	}
	if now, err := root.Stat("."); err != nil || !os.SameFile(was, now) {
		root.Close()
		return nil, "", fmt.Errorf("%s changed just now", dir)
	}
	return root, dir, nil
}

// asItWas: whether a file is still the one that was put there. It's read whole only if nothing else tells them apart.
func asItWas(root *os.Root, f Handed) (bool, error) {
	at := filepath.Join(f.Dir, f.Name)
	was, err := root.Lstat(at)
	if err != nil {
		return false, err
	}
	if !was.Mode().IsRegular() || !mine(was) || !oneName(was) || was.Size() != f.Size || !was.ModTime().Equal(f.Wrote) {
		return false, nil
	}
	file, err := root.Open(at)
	if err != nil {
		return false, err
	}
	defer file.Close()
	h := sha256.New()
	if _, err := io.Copy(h, file); err != nil {
		return false, err
	}
	return hex.EncodeToString(h.Sum(nil)) == f.Sum, nil
}

// dropHand deletes a file and the folder made for it. One that was changed stays, and so does whatever else is in its folder. An error: try it later.
func dropHand(root *os.Root, f Handed) error {
	if !handDirName(f.Dir) || filepath.Base(f.Name) != f.Name || f.Name == "" {
		return nil // nothing this client wrote
	}
	if d, err := root.Lstat(f.Dir); errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	} else if !d.IsDir() {
		return nil
	}
	if f.Wrote.IsZero() { // it broke off. Its name while it came was made here too
		if err := root.Remove(filepath.Join(f.Dir, f.Name+comingEnd)); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	same, err := false, error(nil)
	if !f.Wrote.IsZero() {
		same, err = asItWas(root, f)
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if same {
		if err := root.Remove(filepath.Join(f.Dir, f.Name)); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	_ = root.Remove(f.Dir) // only if it's empty
	return nil
}

func handDirName(d string) bool {
	return len(d) == 8 && strings.Trim(d, "abcdefghijklmnopqrstuvwxyz234567") == ""
}

// sweepHands deletes the files that gone names, and takes them off the list. One that can't be deleted now stays on it.
func sweepHands(gone func(Handed) bool) error {
	return alterHands(func(l *handList) error {
		now := time.Now()
		l.Asked = slices.DeleteFunc(l.Asked, func(at time.Time) bool { return over(at, now) })
		if !slices.ContainsFunc(l.Files, gone) {
			return nil
		}
		root, _, err := openHands(false)
		if errors.Is(err, fs.ErrNotExist) {
			l.Files = slices.DeleteFunc(l.Files, gone)
			return nil
		}
		if err != nil {
			return err
		}
		defer root.Close()
		var wrong error
		l.Files = slices.DeleteFunc(l.Files, func(f Handed) bool {
			if !gone(f) {
				return false
			}
			err := dropHand(root, f)
			if err != nil {
				wrong = errors.Join(wrong, fmt.Errorf("%s can’t be deleted now. If a program has it open, close it there: %w", f.Name, err))
			}
			return err == nil
		})
		return wrong
	})
}

// over: whether 24 hours have passed. A time that is yet to come is from a clock that was wrong.
func over(at, now time.Time) bool {
	return now.Sub(at) >= handedFor || at.Sub(now) > time.Hour
}

// dropHands deletes all of them now. coming: also what is on its way.
func dropHands(coming bool) error {
	return sweepHands(func(f Handed) bool { return coming || !f.Wrote.IsZero() || time.Since(f.At) > 2*handFor })
}

// keepHandsShort deletes what is a day old, and at the start also what never came whole. While it's switched off, all of it goes.
func (c *client) keepHandsShort() {
	for first := true; c.ctx.Err() == nil; first = false {
		s, err := load()
		if err == nil {
			err = sweepHands(func(f Handed) bool {
				return !s.Hand || over(f.At, time.Now()) || f.Wrote.IsZero() && (first || time.Since(f.At) > 2*handFor)
			})
		}
		if err != nil {
			c.log("Old files for your AI can’t be deleted yet. It’s tried again.")
		}
		c.rest(handsLook)
	}
}

// ---------- the job ----------

func (c *client) handOn() bool {
	s, err := load()
	return err == nil && s.Token == c.to.Token && s.Hand && handsHere()
}

var errHandOff = Trouble{"Files for AIs are switched off at that computer.", true}

// takeHand is take, for a file for an AI.
func (c *client) takeHand(j *job) {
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
		c.say(j, said{Error: "That computer has a lot to do already.", Offline: true})
		return
	}
	c.counts(j, func(s *State) *int { return &s.Hand })
	c.say(j, said{Took: true})
	c.busy.Go(func() {
		at, err := c.hand(j)
		var why Trouble
		switch {
		case err == nil:
			c.say(j, said{Text: at})
			c.say(j, said{Done: true})
		case j.ctx.Err() != nil: // Hetu took it back
		case errors.As(err, &why):
			c.say(j, said{Error: why.Text, Offline: why.Offline})
		default: // its words can name the file
			c.log("A file for your AI couldn’t be put on this computer.")
			c.say(j, said{Error: "The file couldn’t be put on that computer.", Offline: true})
		}
	})
}

// hand fetches the file and gives its path.
func (c *client) hand(j *job) (string, error) {
	var r struct {
		Name, Called, Sum string
		Size              int64
	}
	if len(j.request) > maxDo || json.Unmarshal(j.request, &r) != nil || j.what != handedID || !jobID.MatchString(j.id) || !fullSum.MatchString(r.Sum) || r.Size < 1 {
		return "", Trouble{"That computer didn’t understand the job.", true}
	}
	if r.Size > mostHanded {
		return "", Trouble{fmt.Sprintf("That computer takes files of %d MB at most.", mostHanded>>20), true}
	}
	ctx, stop := context.WithTimeoutCause(j.ctx, handFor, Trouble{"It took too long there.", true})
	defer stop()
	select {
	case c.handing <- struct{}{}:
		defer func() { <-c.handing }()
	case <-ctx.Done():
		return "", because(ctx, ctx.Err())
	}
	if !c.handOn() {
		return "", errHandOff
	}
	ctx, off := context.WithCancelCause(ctx)
	defer off(nil)
	go func() { // it stops as soon as someone switches it off
		for ctx.Err() == nil {
			select {
			case <-ctx.Done():
			case <-time.After(look):
				if !c.handOn() {
					off(errHandOff)
				}
			}
		}
	}()
	at, err := c.fetchHand(ctx, j, newHanded(r.Name, r.Called, r.Sum, r.Size))
	return at, because(ctx, err)
}

// newHanded takes nothing but the ending from the name Hetu gives, and only one that is known here.
func newHanded(name, called, sum string, size int64) Handed {
	end := strings.ToLower(strings.TrimPrefix(filepath.Ext(name), "."))
	if !slices.Contains(handEnds, end) {
		end = "bin"
	}
	called = strings.Join(strings.Fields(plain(called)), " ")
	return Handed{Dir: strings.ToLower(rand.Text()[:8]), Name: "file-" + strings.ToLower(rand.Text()[:6]) + "." + end, Called: cut(called, handedName), Sum: sum, Size: size, At: time.Now()}
}

func (c *client) fetchHand(ctx context.Context, j *job, f Handed) (string, error) {
	root, dir, err := openHands(true)
	if err != nil {
		return "", err
	}
	defer root.Close()
	if free, err := freeHere(dir); err != nil {
		return "", err
	} else if free < copiesLeave || free-copiesLeave < uint64(f.Size) {
		return "", Trouble{"That computer’s disk is nearly full, so it takes no more files.", true}
	}
	if err := alterHands(func(l *handList) error { // on the list first, so nothing is there that isn't on it
		all, now := f.Size, time.Now()
		for _, x := range l.Files {
			all += x.Size
		}
		if all > handedAll {
			return Trouble{fmt.Sprintf("The files for AIs there may take %d GB, and this one doesn’t fit any more. They’re deleted after a day.", handedAll>>30), true}
		}
		l.Asked = slices.DeleteFunc(l.Asked, func(at time.Time) bool { return over(at, now) })
		if len(l.Asked) >= handedDay {
			return Trouble{fmt.Sprintf("That computer took %d files for AIs in the last 24 hours, which is the most.", handedDay), true}
		}
		l.Asked, l.Files = append(l.Asked, now), append(l.Files, f)
		return nil
	}); err != nil {
		return "", err
	}
	whole := false
	defer func() {
		if !whole {
			_ = sweepHands(func(x Handed) bool { return x.Dir == f.Dir })
		}
	}()
	at, half := filepath.Join(f.Dir, f.Name), filepath.Join(f.Dir, f.Name+comingEnd)
	if err := root.Mkdir(f.Dir, 0o700); err != nil {
		return "", err
	}
	file, err := root.OpenFile(half, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return "", err
	}
	if err := c.pour(ctx, j, file, f.Sum, f.Size); err != nil {
		return "", err
	}
	if err := markFile(filepath.Join(dir, half)); err != nil {
		return "", Trouble{"The file couldn’t be marked as one from elsewhere there, so it wasn’t kept.", true}
	}
	err = alterHands(func(l *handList) error { // "off" and "clear" wait, or were first
		i := slices.IndexFunc(l.Files, func(x Handed) bool { return x.Dir == f.Dir })
		if i < 0 || !c.handOn() {
			return errHandOff
		}
		if err := tryFor(ctx, func() error { return root.Rename(half, at) }); err != nil {
			return err
		}
		is, err := root.Lstat(at)
		if err != nil {
			return err
		}
		l.Files[i].Wrote = is.ModTime()
		return nil
	})
	if err != nil {
		return "", err
	}
	whole = true
	return filepath.Join(dir, at), nil
}

// tryFor does it up to ten times: on Windows a virus scanner can hold a new file for a moment.
func tryFor(ctx context.Context, f func() error) (err error) {
	for range 10 {
		if err = f(); err == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(handTries):
		}
	}
	return err
}

// pour fills a new file with the bytes Hetu has for a job, and closes it. An error: they aren't what was asked for, or didn't come.
func (c *client) pour(ctx context.Context, j *job, f *os.File, sum string, size int64) error {
	open := true
	defer func() {
		if open {
			f.Close()
		}
	}()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, c.to.Hetu+"/desk/client/file/"+j.id, nil)
	if err != nil {
		return err
	}
	r.Header.Set("authorization", "Bearer "+c.to.Token)
	a, err := hetuWeb.Do(r)
	if err != nil {
		return Trouble{"The file didn’t arrive there.", true}
	}
	defer a.Body.Close()
	if a.StatusCode != http.StatusOK {
		return Trouble{"Hetu didn’t hand over the file.", true}
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(a.Body, size+1))
	if err != nil || n != size || hex.EncodeToString(h.Sum(nil)) != sum {
		return Trouble{"The file arrived broken there, so it wasn’t kept.", true}
	}
	err, open = f.Sync(), false
	return errors.Join(err, f.Close())
}
