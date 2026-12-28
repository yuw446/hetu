package main

import (
	"bytes"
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
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Copies of the large files in this person's notes. Hetu names a file by its SHA-256 and size, this computer fetches it for that one job, and
// gives parts of it back when it's asked. See "Copies of files" in ../client/CONTRACT.md.
//
// Hetu could be broken into. So a file is never opened or run here, its name is its hash and nothing Hetu makes up, there's a limit to what they
// all take, and Hetu has no way to have one deleted: a job for that doesn't exist.

const (
	kindKeep    = "keep"
	keptID      = "files"
	keptPart    = 4 << 20 // what goes back at once
	mostKept    = 2 << 30 // of one file
	usualKeepGB = 20
	mostKeepGB  = 4000
	comingEnd   = ".coming"
)

// Variables for the tests alone.
var (
	copiesLeave uint64 = 10 << 30 // of the disk, whatever the limit says
	takeFor            = 30 * time.Minute
	giveFor            = 80 * time.Second
	freeHere           = freeAt
)

// Copies is what someone at this computer switched on.
type Copies struct {
	GB int `json:"gb"` // the most they take together
}

var fullSum = regexp.MustCompile(`^[0-9a-f]{64}$`)

// setCopies is the command.
func setCopies(s Settings, args []string) error {
	const how = "Say files on, files on 50 for at most 50 GB, or files off."
	if len(args) == 0 || len(args) > 2 || args[0] != "on" && args[0] != "off" || args[0] == "off" && len(args) > 1 {
		return errors.New(how)
	}
	dir, err := copiesDir(s.Hetu)
	if err != nil {
		return err
	}
	if args[0] == "off" {
		s.Copies = nil
		if err := save(s); err != nil {
			return err
		}
		show("No more files are copied here. The ones that are here stay, until you delete them yourself:\n  %s", dir)
		return nil
	}
	if s.Token == "" {
		return errors.New("Pair this computer with Hetu first.")
	}
	gb := usualKeepGB
	if s.Copies != nil {
		gb = s.Copies.GB
	}
	if len(args) == 2 {
		if gb, err = strconv.Atoi(args[1]); err != nil || gb < 1 || gb > mostKeepGB {
			return errors.New(how)
		}
	}
	s.Copies = &Copies{GB: gb}
	if err := save(s); err != nil {
		return err
	}
	show("This computer keeps copies of the large files in your notes, %d GB at most, once you let it in Hetu’s Settings, under Storage. They’re plain files, so whoever can use this computer can open them. One you delete in Hetu stays here:\n  %s", gb, dir)
	return nil
}

func offerOfCopies(s Settings) []Offer {
	if s.Copies == nil {
		return nil
	}
	return []Offer{{Engine: kindKeep, ID: keptID, Name: "Files", On: true}}
}

func allCopies() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "files"), err
}

// copiesDir is where the files of one Hetu are. Each has a folder of its own.
func copiesDir(hetu string) (string, error) {
	d, err := allCopies()
	h := sha256.Sum256([]byte(strings.ToLower(hetu)))
	return filepath.Join(d, hex.EncodeToString(h[:8])), err
}

// placeForCopies makes the folder, and makes sure that it and the one it's in are real folders of this person's and lead nowhere else.
func placeForCopies(hetu string) (string, error) {
	dir, err := copiesDir(hetu)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	for _, d := range []string{filepath.Dir(dir), dir} {
		if info, err := os.Lstat(d); err != nil || !info.IsDir() || !mine(info) {
			return "", fmt.Errorf("%s isn’t a folder of this person’s", d)
		}
	}
	return dir, nil
}

// openCopy opens a copy, if it's a file of this person's with that size and no link.
func openCopy(file string, size int64) (*os.File, error) {
	was, err := os.Lstat(file)
	if err != nil {
		return nil, err
	}
	if !was.Mode().IsRegular() || !mine(was) || !oneName(was) || was.Size() != size {
		return nil, errors.New("it isn’t the file that was put there")
	}
	f, err := os.Open(file)
	if err != nil {
		return nil, err
	}
	if now, err := f.Stat(); err != nil || !os.SameFile(was, now) {
		f.Close()
		return nil, errors.New("it changed just now")
	}
	return f, nil
}

// copiesTake adds up everything there, of every Hetu.
func copiesTake() (n int64) {
	d, err := allCopies()
	if err != nil {
		return 0
	}
	_ = filepath.WalkDir(d, func(_ string, e fs.DirEntry, err error) error {
		if err == nil && e.Type().IsRegular() {
			if info, err := e.Info(); err == nil {
				n += info.Size()
			}
		}
		return nil
	})
	return n
}

// copiesOn: what is switched on now, for the Hetu this line goes to.
func (c *client) copiesOn() *Copies {
	s, err := load()
	if err != nil || s.Token != c.to.Token {
		return nil
	}
	return s.Copies
}

// takeKeep is take, for a copy.
func (c *client) takeKeep(j *job) {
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
	var r struct{ Do string }
	if len(j.request) <= maxDo && json.Unmarshal(j.request, &r) == nil && r.Do == "give" { // a copy that comes here starts again by itself
		c.counts(j, func(s *State) *int { return &s.Back })
	}
	c.say(j, said{Took: true})
	c.busy.Go(func() {
		var why Trouble
		switch err := c.keep(j); {
		case err == nil:
			c.say(j, said{Done: true})
		case j.ctx.Err() != nil: // Hetu took it back
		case errors.As(err, &why):
			c.say(j, said{Error: why.Text, Offline: why.Offline})
		default:
			c.log("A copy of a file went wrong: %v", err)
			c.say(j, said{Error: "Something went wrong in the Hetu client.", Offline: true})
		}
	})
}

func (c *client) keep(j *job) error {
	var r struct {
		Do   string
		Sum  string
		Size int64
		Part int64
	}
	if len(j.request) > maxDo || json.Unmarshal(j.request, &r) != nil || j.what != keptID || !jobID.MatchString(j.id) || !fullSum.MatchString(r.Sum) || r.Size < 1 || r.Size > mostKept {
		return Trouble{"That computer didn’t understand the job.", true}
	}
	line, wait := c.copying, takeFor
	if r.Do == "give" {
		line, wait = c.giving, giveFor
	} else if r.Do != "take" {
		return Trouble{"That needs a newer Hetu app.", true}
	}
	ctx, stop := context.WithTimeoutCause(j.ctx, wait, Trouble{"It took too long there.", true})
	defer stop()
	select {
	case line <- struct{}{}:
		defer func() { <-line }()
	case <-ctx.Done():
		return because(ctx, ctx.Err())
	}
	on := c.copiesOn()
	if on == nil {
		return Trouble{"Copies of files are switched off at that computer.", true}
	}
	dir, err := placeForCopies(c.to.Hetu)
	if err != nil {
		return err
	}
	if r.Do == "give" {
		return because(ctx, c.giveBack(ctx, j, filepath.Join(dir, r.Sum), r.Size, r.Part))
	}
	return because(ctx, c.fetchCopy(ctx, j, dir, r.Sum, r.Size, int64(on.GB)<<30))
}

// fetchCopy gets a file, unless it's here already as it should be. It has its name only once all of it is right.
func (c *client) fetchCopy(ctx context.Context, j *job, dir, sum string, size, most int64) error {
	file := filepath.Join(dir, sum)
	if f, err := openCopy(file, size); err == nil {
		h := sha256.New()
		_, err := io.Copy(h, ending{ctx, f})
		f.Close()
		if err == nil && hex.EncodeToString(h.Sum(nil)) == sum {
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
	}
	left, err := filepath.Glob(filepath.Join(dir, "*"+comingEnd)) // from one that broke off: only one comes at a time
	if err != nil {
		return err
	}
	for _, f := range left {
		_ = os.Remove(f)
	}
	if copiesTake()+size > most {
		return Trouble{fmt.Sprintf("The copies there may take %d GB, and this file doesn’t fit any more.", most>>30), true}
	}
	if free, err := freeHere(dir); err != nil {
		return err
	} else if free < copiesLeave || free-copiesLeave < uint64(size) {
		return Trouble{"That computer’s disk is nearly full, so it takes no more copies.", true}
	}
	half := filepath.Join(dir, rand.Text()[:16]+comingEnd)
	f, err := os.OpenFile(half, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer os.Remove(half) // once it has its name, there's nothing under this one
	if err := c.pour(ctx, j, f, sum, size); err != nil {
		return err
	}
	if c.copiesOn() == nil { // switched off meanwhile
		return Trouble{"Copies of files are switched off at that computer.", true}
	}
	return os.Rename(half, file)
}

// giveBack sends one part. Offline is false when the copy itself is at fault: Hetu then sends the file again.
func (c *client) giveBack(ctx context.Context, j *job, file string, size, part int64) error {
	if part < 0 || part > (size-1)/keptPart {
		return Trouble{"That computer didn’t understand the job.", true}
	}
	f, err := openCopy(file, size)
	if err != nil {
		return Trouble{"The copy isn’t there any more, or it was changed.", false}
	}
	defer f.Close()
	b := make([]byte, min(keptPart, size-part*keptPart))
	if _, err := f.ReadAt(b, part*keptPart); err != nil {
		return Trouble{"The copy can’t be read there.", false}
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodPut, c.to.Hetu+"/desk/client/file/"+j.id, bytes.NewReader(b))
	if err != nil {
		return err
	}
	r.Header.Set("authorization", "Bearer "+c.to.Token)
	r.Header.Set("content-type", "application/octet-stream")
	a, err := hetuWeb.Do(r)
	if err != nil {
		return Trouble{"The file didn’t get back to Hetu.", true}
	}
	defer a.Body.Close()
	if a.StatusCode != http.StatusOK {
		return Trouble{"Hetu didn’t take the file back.", true}
	}
	return nil
}

// ending is a reader that ends with its context.
type ending struct {
	ctx context.Context
	r   io.Reader
}

func (e ending) Read(b []byte) (int, error) {
	if err := e.ctx.Err(); err != nil {
		return 0, err
	}
	return e.r.Read(b)
}
