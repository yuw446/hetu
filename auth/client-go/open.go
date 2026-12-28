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
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
)

// Files from File cards, open in a program here. A copy of one file comes from Hetu after a yes at this computer, a program is started
// with it (programs.go), and what someone saves in it goes back, for a day. See "Files in programs" in ../client/CONTRACT.md.
//
// Hetu could be broken into, and the file could be a stranger's. So every rule that protects this computer is held here, whatever a job
// says, and nothing goes back but what the program saved in that one file.

const (
	mostOpen  = 5  // at a time
	mostHour  = 20 // jobs
	mostSize  = 200 << 20
	mostSaves = 50 // of one job
	mostBack  = 1 << 30
	mostKnown = 500     // files a program may open again without a question
	partSize  = 4 << 20 // of a save on its way to Hetu
	mostLog   = 1 << 20
	keepFor   = 7 * 24 * time.Hour // a folder, after its job ended
	signFile  = ".hetu"            // where Blender leaves its sign: guard.py
)

// Variables for the tests alone.
var (
	fetchFor = 4 * time.Minute // from the job to the file being here, the question included
	openFor  = 24 * time.Hour
	signFor  = 2 * time.Minute // for Blender to say that it opened the file
	lookAt   = 2 * time.Second // a save has to stand still this long
	saveRest = time.Minute     // between two saves of one job. The newest one goes
	noSign   = 10 * time.Second
	tryAgain = 20 * time.Second // after Hetu couldn't be reached
)

// openFile is a file that is, or was, open in a program.
type openFile struct {
	Job      string    `json:"job"`
	Computer string    `json:"computer"` // what this one was called in Hetu then: after a new pairing, nothing goes back
	Program  string    `json:"program"`
	Dir      string    `json:"dir"`
	Name     string    `json:"name"`
	Began    time.Time `json:"began"`
	Ended    time.Time `json:"ended,omitzero"`
	Stamp    string    `json:"stamp"` // the size and time of the file as it was last dealt with
	Sum      string    `json:"sum"`   // what was in it when it came, or last went
	Saves    int       `json:"saves"`
	Bytes    int64     `json:"bytes"`
	SavedAt  time.Time `json:"savedAt,omitzero"`
	Note     string    `json:"note,omitempty"`   // what went wrong with the last save
	Unsent   bool      `json:"unsent,omitempty"` // there's a save here that Hetu doesn't have: its folder stays
	Asked    bool      `json:"asked"`            // someone said yes to this very file, and it wasn't one that was known already

	Ran bool `json:"ran,omitempty"` // its program was seen running with it: closed.go

	gone  time.Time // since when it isn't running any more
	seen  string    // at the last look, and since when it stood still
	since time.Time
	rest  time.Time // until when Hetu isn't tried again
}

// book is what is remembered of them.
type book struct {
	Version string              `json:"version"` // of this client: a new one may start programs otherwise, so it asks about every file again
	Jobs    []*openFile         `json:"jobs"`
	Starts  []time.Time         `json:"starts"`
	Known   map[string][]string `json:"known"` // by program: the files it opened after a yes, and what was saved in them
}

type opener struct {
	c      *client
	mu     sync.Mutex
	dir    string
	book   book
	looked time.Time // when closed last asked what runs
	last   string    // what was opened without a question, for the front
	busy   sync.WaitGroup
}

// Opened is one of them, for the front.
type Opened struct {
	Job   string `json:"job"`
	Name  string `json:"name"`
	In    string `json:"in"`
	Saves int    `json:"saves"`
	Note  string `json:"note,omitempty"`
}

func openedDir() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "opened"), err
}

func newOpener(c *client) *opener {
	o := &opener{c: c}
	d, err := openedDir()
	if err == nil {
		o.dir = d
		b, err := os.ReadFile(filepath.Join(d, "book.json"))
		if err == nil {
			_ = json.Unmarshal(b, &o.book) // one that can't be read only means more questions
		}
	}
	o.book.Jobs = slices.DeleteFunc(o.book.Jobs, func(x *openFile) bool { return x == nil || !ownDir.MatchString(x.Dir) || x.Name != fileName(x.Name) })
	if o.book.Known == nil || o.book.Version != version {
		o.book.Known, o.book.Version = map[string][]string{}, version
	}
	return o
}

var (
	ownDir = regexp.MustCompile(`^[A-Z2-7]{16}$`)
	jobID  = regexp.MustCompile(`^[a-f0-9]{24}$`)
	sumID  = regexp.MustCompile(`^[a-f0-9]{32}$`)
)

// keep writes the book. It's called with o.mu held.
func (o *opener) keep() error {
	if o.dir == "" {
		return errors.New("there’s no place for files here")
	}
	if err := os.MkdirAll(o.dir, 0o700); err != nil {
		return err
	}
	b, err := json.Marshal(o.book)
	if err != nil {
		return err
	}
	return write(filepath.Join(o.dir, "book.json"), b)
}

// note writes a line into this computer's own log: what was opened, whoever asked, and what went back. It's for this person alone.
func (o *opener) note(what string, x *openFile, more string) {
	file := filepath.Join(o.dir, "log.jsonl")
	if info, err := os.Stat(file); err == nil && info.Size() > mostLog {
		_ = os.Rename(file, file+".old")
	}
	b, _ := json.Marshal(map[string]any{"at": time.Now().UTC().Format(time.RFC3339), "what": what, "job": x.Job, "program": x.Program, "name": x.Name, "sum": x.Sum, "more": more})
	f, err := os.OpenFile(file, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	_, _ = f.Write(append(b, '\n'))
}

// fileName is a name for the file here, made from what Hetu calls it: letters, digits, spaces and a few marks, never one that hides or that
// a program could take for an option.
func fileName(from string) string {
	end := strings.ToLower(strings.TrimPrefix(filepath.Ext(from), "."))
	name := strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || strings.ContainsRune(" _-()", r) {
			return r
		}
		return -1
	}, strings.TrimSuffix(from, filepath.Ext(from)))
	if name = strings.Trim(cut(name, 60), " -"); name == "" {
		name = "File"
	}
	return name + "." + end
}

func sizeOf(n int64) string {
	if n < 1<<20 {
		return fmt.Sprintf("%d KB", max(n/1024, 1))
	}
	return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
}

func offersToOpen(s Settings) (all []Offer) {
	for _, p := range programs {
		if _, on := s.Open[p.ID]; on && here.Here(p) {
			all = append(all, Offer{Engine: "open", ID: p.ID, Name: p.Name, On: true})
		}
	}
	return all
}

// takeOpen is take, for a file.
func (c *client) takeOpen(j *job) {
	c.mu.Lock()
	if c.jobs[j.id] != nil {
		c.mu.Unlock()
		return
	}
	j.ctx, j.stop = context.WithCancelCause(c.ctx)
	c.jobs[j.id] = j
	c.mu.Unlock()
	c.say(j, said{Took: true})
	c.opener.busy.Go(func() {
		err := c.opener.open(j)
		var why Trouble
		switch {
		case err == nil:
			c.say(j, said{Done: true})
		case j.ctx.Err() != nil: // Hetu took it back
		case errors.As(err, &why):
			c.say(j, said{Error: why.Text, Offline: true})
		default:
			c.log("Something went wrong: %v", err)
			c.say(j, said{Error: "Something went wrong in the Hetu client.", Offline: true})
		}
		o := c.opener
		o.mu.Lock()
		defer o.mu.Unlock()
		o.show()
	})
}

// wait lets what is under way write down how it ended, before the service does.
func (o *opener) wait() {
	over := make(chan struct{})
	go func() { o.busy.Wait(); close(over) }()
	select {
	case <-over:
	case <-time.After(5 * time.Second):
	}
}

func (o *opener) open(j *job) error {
	ctx, stop := context.WithTimeoutCause(j.ctx, fetchFor, Trouble{"It took too long, so that computer didn’t open it.", true})
	defer stop()
	var r struct {
		Name string
		Size int64
		Sum  string
	}
	if len(j.request) > maxDo || json.Unmarshal(j.request, &r) != nil || !jobID.MatchString(j.id) || !sumID.MatchString(r.Sum) || r.Size < 1 {
		return Trouble{"That computer didn’t understand the job.", true}
	}
	p, known := programOf(j.what)
	if !known {
		return Trouble{"That needs a newer Hetu app.", true}
	}
	x := &openFile{Job: j.id, Computer: o.c.to.ID, Program: p.ID, Dir: rand.Text()[:16], Name: fileName(r.Name), Began: time.Now(), Sum: r.Sum}
	end := strings.TrimPrefix(filepath.Ext(x.Name), ".")
	if !slices.Contains(p.Ends, end) {
		return Trouble{fmt.Sprintf("%s doesn’t get that kind of file from Hetu.", p.Name), true}
	}
	if r.Size > mostSize {
		return Trouble{fmt.Sprintf("Files up to %d MB can be opened in a program.", mostSize>>20), true}
	}
	if err := o.trusted(p); err != nil {
		return err
	}
	asked, err := o.enter(x)
	if err != nil {
		return err
	}
	drop := func() { // it never opened
		o.mu.Lock()
		defer o.mu.Unlock()
		o.book.Jobs = slices.DeleteFunc(o.book.Jobs, func(y *openFile) bool { return y == x })
		_ = os.RemoveAll(filepath.Join(o.dir, x.Dir))
		_ = o.keep()
	}
	if asked {
		if _, err := o.c.question(ctx, j, func(s *State) { s.File, s.Size, s.In = x.Name, sizeOf(r.Size), p.Name }); err != nil {
			o.note("not opened", x, "nobody said yes")
			drop()
			return because(ctx, err)
		}
	}
	file, err := o.fetch(ctx, x, end, r.Size)
	if err == nil {
		err = o.trusted(p) // it could have been changed since
	}
	if err == nil {
		err = here.Mark(file)
	}
	if err == nil && ctx.Err() == nil {
		err = here.Start(p, file)
	}
	if err == nil {
		err = ctx.Err()
	}
	if err != nil {
		o.note("not opened", x, err.Error())
		drop()
		return because(ctx, err)
	}
	if p.Tried != nil && !o.signed(j.ctx, x, "opened") {
		o.note("not opened", x, "no sign from "+p.Name)
		o.mu.Lock() // it may be open all the same, so its folder stays for a while
		x.Ended = time.Now()
		_ = o.keep()
		o.mu.Unlock()
		if j.ctx.Err() != nil {
			return j.ctx.Err()
		}
		return Trouble{fmt.Sprintf("%s didn’t say that it opened the file. If it’s open there, what you save doesn’t come back.", p.Name), true}
	}
	how := "after a yes"
	if !asked {
		how = "without a question"
	}
	o.note("opened", x, how)
	o.mu.Lock()
	defer o.mu.Unlock()
	if asked {
		o.know(p.ID, x.Sum)
	} else {
		o.last = fmt.Sprintf("Opened %s in %s at %s, As Before", x.Name, p.Name, time.Now().Format("15:04"))
	}
	if !p.Back || !x.Ended.IsZero() {
		x.Ended = time.Now()
	}
	return o.keep()
}

func because(ctx context.Context, err error) error {
	var why Trouble
	if ctx.Err() != nil && errors.As(context.Cause(ctx), &why) {
		return why
	}
	return err
}

// trusted: whether a program is switched on here, and still the one that was.
func (o *opener) trusted(p Program) error {
	s, err := load()
	if err != nil {
		return err
	}
	by, on := s.Open[p.ID]
	if !on || !here.Here(p) {
		return Trouble{fmt.Sprintf("%s isn’t switched on at that computer.", p.Name), true}
	}
	if err := triedVersion(p); err != nil {
		return Trouble{err.Error(), true}
	}
	if err := here.Check(p, by); err != nil {
		delete(s.Open, p.ID)
		_ = save(s)
		o.c.log("%s was switched off: %v.", p.Name, err)
		return Trouble{fmt.Sprintf("%s on that computer isn’t the one that was switched on, so it was switched off. Look at it there, then switch it on again.", p.Name), true}
	}
	return nil
}

// enter counts a job against the limits, before anyone is bothered with it. asked: whether someone here has to say yes.
func (o *opener) enter(x *openFile) (asked bool, err error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	open := 0
	for _, y := range o.book.Jobs {
		if y.Job == x.Job {
			return false, Trouble{"That computer had this job already.", true}
		}
		if y.Ended.IsZero() {
			open++
		}
	}
	if open >= mostOpen {
		return false, Trouble{fmt.Sprintf("%d files are open in programs there already. End one first.", mostOpen), true}
	}
	hour := time.Now().Add(-time.Hour)
	o.book.Starts = slices.DeleteFunc(o.book.Starts, func(t time.Time) bool { return t.Before(hour) })
	if len(o.book.Starts) >= mostHour {
		return false, Trouble{fmt.Sprintf("That computer opens %d files an hour at most. Try again later.", mostHour), true}
	}
	o.book.Starts = append(o.book.Starts, time.Now())
	o.book.Jobs = append(o.book.Jobs, x)
	x.Asked = !slices.Contains(o.book.Known[x.Program], x.Sum)
	return x.Asked, o.keep()
}

// know remembers a file that someone said yes to, or that came out of one. It's called with o.mu held.
func (o *opener) know(program, sum string) {
	all := append(slices.DeleteFunc(o.book.Known[program], func(s string) bool { return s == sum }), sum)
	o.book.Known[program] = all[max(0, len(all)-mostKnown):]
}

// fetch gets the job's file into a new folder of its own.
func (o *opener) fetch(ctx context.Context, x *openFile, end string, size int64) (string, error) {
	at := filepath.Join(o.dir, x.Dir)
	if err := os.Mkdir(at, 0o700); err != nil {
		return "", err
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, o.address(x), nil)
	if err != nil {
		return "", err
	}
	r.Header.Set("authorization", "Bearer "+o.c.to.Token)
	a, err := hetuWeb.Do(r)
	if err != nil {
		return "", Trouble{"The file didn’t arrive there.", true}
	}
	defer a.Body.Close()
	if a.StatusCode != http.StatusOK {
		return "", Trouble{"Hetu didn’t hand over the file.", true}
	}
	file := filepath.Join(at, x.Name)
	f, err := os.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0o600)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(a.Body, size+1))
	if err != nil || n != size || hex.EncodeToString(h.Sum(nil))[:32] != x.Sum {
		return "", Trouble{"The file arrived broken there, so it wasn’t opened.", true}
	}
	first := make([]byte, 100)
	k, _ := f.ReadAt(first, 0)
	if !fits(end, first[:k], size) {
		return "", Trouble{fmt.Sprintf("That isn’t really a .%s file, so it wasn’t opened.", end), true}
	}
	info, err := f.Stat()
	if err != nil {
		return "", err
	}
	o.mu.Lock()
	x.Stamp = stampOf(info)
	o.mu.Unlock()
	return file, os.WriteFile(filepath.Join(at, signFile), nil, 0o600)
}

func (o *opener) address(x *openFile) string {
	return o.c.to.Hetu + "/desk/client/file/" + url.PathEscape(x.Job)
}

func stampOf(i fs.FileInfo) string { return fmt.Sprintf("%d %d", i.Size(), i.ModTime().UnixNano()) }

// signed waits for Blender to say something about the file.
func (o *opener) signed(ctx context.Context, x *openFile, what string) bool {
	for until := time.Now().Add(signFor); time.Now().Before(until) && ctx.Err() == nil; sleep(ctx, lookAt/4) {
		if s := o.sign(x); s == what || strings.HasPrefix(s, "saved ") {
			return true
		}
	}
	return false
}

func (o *opener) sign(x *openFile) string {
	f, _, err := o.own(x, signFile)
	if err != nil {
		return ""
	}
	defer f.Close()
	b, _ := io.ReadAll(io.LimitReader(f, 100))
	return string(b)
}

// own opens a file in a job's folder, if it's an ordinary one of this person's, with no other name, and not a link to somewhere else.
func (o *opener) own(x *openFile, name string) (*os.File, fs.FileInfo, error) {
	root, err := os.OpenRoot(filepath.Join(o.dir, x.Dir)) // nothing outside it can be reached through it
	if err != nil {
		return nil, nil, err
	}
	defer root.Close()
	was, err := root.Lstat(name)
	if err != nil {
		return nil, nil, err
	}
	if !was.Mode().IsRegular() || !mine(was) || !oneName(was) {
		return nil, nil, errNotOwn
	}
	f, err := root.Open(name)
	if err != nil {
		return nil, nil, err
	}
	info, err := f.Stat()
	if err != nil || !os.SameFile(was, info) || !oneName(info) {
		_ = f.Close()
		return nil, nil, errNotOwn
	}
	return f, info, nil
}

var errNotOwn = errors.New("that isn’t the file that was opened")

// ---------- what someone saves ----------

// watch looks at the open files until the client ends.
func (o *opener) watch() {
	for o.c.ctx.Err() == nil {
		o.mu.Lock()
		o.tidy()
		open := slices.Clone(o.book.Jobs)
		o.show()
		o.mu.Unlock()
		s, err := load()
		for _, x := range open {
			if _, on := s.Open[x.Program]; err == nil && !on {
				o.finish(x.Job, "That program was switched off at that computer.", true)
			} else if o.c.ctx.Err() == nil {
				o.look(x)
			}
		}
		o.closed(open)
		o.c.rest(lookAt)
	}
}

// tidy ends what was open for too long, and takes away folders nobody needs. It's called with o.mu held.
func (o *opener) tidy() {
	was := len(o.book.Jobs)
	changed := false
	o.book.Jobs = slices.DeleteFunc(o.book.Jobs, func(x *openFile) bool {
		at := filepath.Join(o.dir, x.Dir)
		if x.Ended.IsZero() && (time.Since(x.Began) > openFor || x.Began.After(time.Now().Add(time.Hour))) {
			x.Ended, changed = time.Now(), true
		}
		if x.Ended.IsZero() {
			return false
		}
		if _, err := os.Stat(at); errors.Is(err, fs.ErrNotExist) {
			return true
		}
		return !x.Unsent && time.Since(x.Ended) > keepFor && os.RemoveAll(at) == nil
	})
	if changed || len(o.book.Jobs) != was {
		_ = o.keep()
	}
}

// look sends a file back when someone saved it.
func (o *opener) look(x *openFile) {
	o.mu.Lock()
	p, known := programOf(x.Program)
	idle := !x.Ended.IsZero() || !known || !p.Back || x.Computer != o.c.to.ID || x.Stamp == "" || time.Now().Before(x.rest)
	o.mu.Unlock()
	if idle {
		return
	}
	f, info, err := o.own(x, x.Name)
	if err != nil { // a program that writes beside it and then moves it
		if errors.Is(err, errNotOwn) {
			o.say(x, func() { x.Note = "It’s a link or someone else’s file now, so nothing was sent." })
		}
		return
	}
	defer f.Close()
	stamp := stampOf(info)
	o.mu.Lock()
	if stamp != x.seen {
		x.seen, x.since = stamp, time.Now()
	}
	still, same, early := time.Since(x.since), stamp == x.Stamp, time.Since(x.SavedAt) < saveRest
	first := !same && !x.Unsent
	if first {
		x.Unsent = true // until it's in Hetu, whatever happens now
		_ = o.keep()
	}
	o.mu.Unlock()
	if same || still < lookAt {
		return
	}
	if p.Tried != nil && o.sign(x) != "saved "+stamp {
		if still > noSign {
			o.refuse(x, stamp, "The last save came without Hetu’s protection, so it wasn’t sent.")
		}
		return
	}
	if early {
		return
	}
	o.send(x, p, f, info, stamp)
}

// say changes one of them, and what is shown of it.
func (o *opener) say(x *openFile, f func()) {
	o.mu.Lock()
	defer o.mu.Unlock()
	was := *x
	if f(); was != *x {
		_ = o.keep()
		o.show()
	}
}

// refuse: this save stays here.
func (o *opener) refuse(x *openFile, stamp, why string) {
	o.note("not sent", x, why)
	o.say(x, func() { x.Stamp, x.Note, x.Unsent = stamp, why, true })
}

// send copies a save first, so that what is looked at is what goes, even while someone saves again.
func (o *opener) send(x *openFile, p Program, f *os.File, info fs.FileInfo, stamp string) {
	if info.Size() > mostSize || info.Size() < 1 {
		o.refuse(x, stamp, fmt.Sprintf("The last save is over %d MB, so it wasn’t sent.", mostSize>>20))
		return
	}
	at := filepath.Join(o.dir, x.Dir+".save")
	_ = os.Remove(at)
	copied, err := os.OpenFile(at, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0o600)
	if err != nil {
		o.say(x, func() { x.Note, x.rest = "There was no room to copy the last save.", time.Now().Add(tryAgain) })
		return
	}
	defer os.Remove(at)
	defer copied.Close()
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(copied, h), io.LimitReader(f, mostSize+1))
	now, statErr := f.Stat()
	if err != nil || statErr != nil || n != info.Size() || stampOf(now) != stamp { // it changed meanwhile: the next look sees it
		o.say(x, func() { x.seen = "" })
		return
	}
	first := make([]byte, 100)
	k, _ := copied.ReadAt(first, 0)
	end := strings.TrimPrefix(filepath.Ext(x.Name), ".")
	if !fits(end, first[:k], n) {
		o.refuse(x, stamp, fmt.Sprintf("The last save isn’t a .%s file, so it wasn’t sent.", end))
		return
	}
	sum := hex.EncodeToString(h.Sum(nil))
	if sum[:32] == x.Sum { // saved with nothing changed
		o.say(x, func() { x.Stamp, x.Note, x.Unsent = stamp, "", false })
		return
	}
	if x.Saves >= mostSaves || x.Bytes+n > mostBack {
		o.finish(x.Job, "It was saved as often as goes back at once. Open it again.", true)
		return
	}
	status := o.put(x, copied, n, sum)
	switch status {
	case http.StatusOK:
		o.say(x, func() {
			x.Stamp, x.Sum, x.Note, x.Unsent, x.SavedAt = stamp, sum[:32], "", false, time.Now()
			x.Saves++
			x.Bytes += n
			o.know(p.ID, x.Sum)
		})
		o.note("sent", x, "")
	case http.StatusUnauthorized:
		o.c.end(errRemoved)
	case http.StatusNotFound:
		o.finish(x.Job, "", false)
	case http.StatusBadRequest:
		o.refuse(x, stamp, "Hetu didn’t take the last save.")
	case http.StatusRequestEntityTooLarge:
		o.say(x, func() {
			x.Note, x.rest = "Hetu has no room for the last save, or its web server needs an update.", time.Now().Add(5*time.Minute)
		})
	default:
		o.say(x, func() {
			x.Note, x.rest = "Hetu can’t be reached. The last save goes when it’s back.", time.Now().Add(tryAgain)
		})
	}
}

// put sends a save in parts. It gives the status of the last answer, or 0 without one.
func (o *opener) put(x *openFile, f io.ReaderAt, size int64, sum string) int {
	b := make([]byte, min(partSize, size))
	for at, tries := int64(0), 0; ; {
		n, err := f.ReadAt(b[:min(partSize, size-at)], at)
		if err != nil && !errors.Is(err, io.EOF) || n == 0 {
			return 0
		}
		o.mu.Lock()
		over := !x.Ended.IsZero()
		o.mu.Unlock()
		if over {
			return http.StatusNotFound
		}
		status, r := o.part(x, at, size, sum, b[:n])
		switch {
		case status == http.StatusOK && r.Done:
			return status
		case status == http.StatusOK && r.Got == at+int64(n) && r.Got < size:
			at = r.Got
		case status == http.StatusConflict && tries < 3 && r.Got >= 0 && r.Got < size && r.Got%partSize == 0:
			at = r.Got
			tries++
		case status == http.StatusOK || status == http.StatusConflict: // it says something else than it was sent
			return 0
		default:
			return status
		}
	}
}

type tookPart struct {
	Done bool
	Got  int64
}

func (o *opener) part(x *openFile, at, size int64, sum string, b []byte) (int, tookPart) {
	ctx, stop := context.WithTimeout(o.c.ctx, 3*time.Minute)
	defer stop()
	var r tookPart
	q, err := http.NewRequestWithContext(ctx, http.MethodPut, o.address(x)+"?at="+strconv.FormatInt(at, 10)+"&size="+strconv.FormatInt(size, 10)+"&sha="+sum, bytes.NewReader(b))
	if err != nil {
		return 0, r
	}
	q.Header.Set("content-type", "application/octet-stream")
	q.Header.Set("authorization", "Bearer "+o.c.to.Token)
	a, err := hetuWeb.Do(q)
	if err != nil {
		return 0, r
	}
	defer a.Body.Close()
	_ = json.NewDecoder(io.LimitReader(a.Body, 1<<16)).Decode(&r)
	return a.StatusCode, r
}

// ---------- the end ----------

// finish ends a job. tell: Hetu doesn't know yet.
func (o *opener) finish(job, why string, tell bool) {
	o.mu.Lock()
	i := slices.IndexFunc(o.book.Jobs, func(x *openFile) bool { return x.Job == job && x.Ended.IsZero() })
	if i < 0 {
		o.mu.Unlock()
		return
	}
	x := o.book.Jobs[i]
	x.Ended, x.Note = time.Now(), why
	_ = o.keep()
	o.show()
	was := *x
	o.mu.Unlock()
	o.note("ended", &was, why)
	if !tell {
		return
	}
	ctx, stop := context.WithTimeout(o.c.ctx, 20*time.Second)
	defer stop()
	r, err := http.NewRequestWithContext(ctx, http.MethodDelete, o.address(x)+"?why="+url.QueryEscape(why), nil)
	if err != nil {
		return
	}
	r.Header.Set("authorization", "Bearer "+o.c.to.Token)
	if a, err := hetuWeb.Do(r); err == nil { // otherwise Hetu ends it by itself after a day
		_ = a.Body.Close()
	}
}

// show gives the front what is open. It's called with o.mu held.
func (o *opener) show() {
	files, unsent := []Opened{}, 0
	for _, x := range o.book.Jobs {
		p, _ := programOf(x.Program)
		if x.Ended.IsZero() && x.Stamp != "" && p.Back {
			files = append(files, Opened{x.Job, x.Name, p.Name, x.Saves, x.Note})
		} else if x.Unsent && !x.Ended.IsZero() {
			unsent++
		}
	}
	last := o.last
	o.c.change(func(s *State) { s.Files, s.Unsent, s.Last = files, unsent, last })
}

// forgetOpened takes away every copy of a file, but for saves that Hetu doesn't have.
func forgetOpened() error {
	d, err := openedDir()
	if err != nil {
		return err
	}
	var b book
	if text, err := os.ReadFile(filepath.Join(d, "book.json")); err == nil {
		_ = json.Unmarshal(text, &b)
	}
	keep := map[string]bool{}
	for _, x := range b.Jobs {
		if x != nil && x.Unsent {
			keep[x.Dir] = true
		}
	}
	all, err := os.ReadDir(d)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	for _, e := range all {
		if !keep[e.Name()] {
			err = errors.Join(err, os.RemoveAll(filepath.Join(d, e.Name())))
		}
	}
	if len(keep) > 0 {
		show("Saves that Hetu doesn’t have stay in %s", d)
	}
	return err
}
