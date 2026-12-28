package main

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"io/fs"
	random "math/rand/v2"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

// Pictures for friends of the person whose computer this is, made on its graphics card. See "Pictures for friends" in ../client/CONTRACT.md.
//
// Hetu could be broken into, and it's the only one that knows whose job is whose. So what matters is held here: whether anything is lent, how much
// in a day, with which model, and that a friend's picture never waits for the card or keeps it from anything else on this computer. What a friend
// wrote, added and got is kept in a folder for a week, for the person here to look at, and Hetu can't ask for it.

const (
	kindLent   = "picture-lent"
	lentModel  = "FLUX.2 klein 4B" // the only one: its licence was read, and allows this
	lentID     = "klein-4b"
	usualLent  = 30 // pictures a day, for all friends together
	lentJoins  = 3
	lentWords  = 4000
	lentSide   = 8000
	lentPoints = 25_000_000
	lentFor    = 7 * 24 * time.Hour
	lentAll    = 2 << 30 // bytes of what's kept
	lentAlmost = 1 << 30 // free on the card while a picture is made. Below that, something else here needs it
	lentBusy   = 0.7     // of the card’s time, taken by something else. On a real PC a web page and the desktop took up to 0.48, a picture 0.99
	lentName   = "2006-01-02 15.04.05"
	lentCalled = 40
)

// Variables for the tests alone.
var (
	gameOn     = gameHere
	cardLoad   = cardLoadHere
	lentLook   = time.Second
	lentSweeps = time.Hour
	lentRead   = 10 * time.Second // for one picture of a friend's
	lentWait   = 15 * time.Second // that the person's own job gives a friend's to end
	lentDir    = func() (string, error) {
		if d := os.Getenv("HETU_CLIENT_HOME"); d != "" {
			return filepath.Join(d, "friends"), nil
		}
		base, err := os.UserCacheDir() // on Windows the part of a person's folder that stays on this computer
		return filepath.Join(base, "Hetu client", "friends"), err
	}
)

// Lend is what someone here chose. Term is made anew each time it's switched on, and Hetu's loans hold it, so none from before comes back.
type Lend struct {
	Term string `json:"term,omitempty"` // none: it's off
	Most *int   `json:"most,omitempty"` // pictures a day; nil is the usual number
}

func (s Settings) lends() bool {
	return s.Lend != nil && s.Lend.Term != "" && s.Token != "" && paintsHere()
}

func (s Settings) lentMost() int {
	if s.Lend == nil || s.Lend.Most == nil {
		return usualLent
	}
	return *s.Lend.Most
}

// lentNo is why there's no picture, as one of the words in CONTRACT.md. Hetu tells them to the person whose computer this is, never to the friend.
type lentNo string

func (n lentNo) Error() string { return string(n) }

const (
	lentTaken   lentNo = "busy"
	lentGame    lentNo = "game"
	lentMemory  lentNo = "memory"
	lentNeeded  lentNo = "needed"
	lentOff     lentNo = "off"
	lentDay     lentNo = "day"
	lentPicture lentNo = "picture"
	lentStopped lentNo = "stopped"
	lentFailed  lentNo = "failed"
)

// ---------- the switch ----------

func setLend(s Settings, args []string) error {
	const how = "Say lend on, lend off, lend and a number for the most pictures a day, or lend clear to delete what friends wrote and got."
	if len(args) != 1 {
		return errors.New(how)
	}
	if args[0] == "clear" {
		if err := sweepLent(true); err != nil {
			return err
		}
		show("Friends’ words and pictures are deleted here.")
		return nil
	}
	if s.Token == "" {
		return errors.New("Pair this computer with Hetu first.")
	}
	now := Lend{}
	if s.Lend != nil {
		now = *s.Lend
	}
	switch args[0] {
	case "on":
		if !paintsHere() {
			return errors.New("Lending pictures works only on Windows so far.")
		}
		if m, ok := painterCalled(lentModel); !ok || painterThere(m) != "" {
			return errors.New(lentModel + " isn’t on this computer, and it’s the only model that can be lent.")
		}
		if now.Term == "" {
			b := make([]byte, 16)
			_, _ = rand.Read(b) // it can't fail
			now.Term = hex.EncodeToString(b)
		}
	case "off":
		now.Term = ""
	default:
		n, err := aDay(args, "pictures")
		if err != nil {
			return errors.New(how)
		}
		now.Most = &n
	}
	s.Lend = &now
	if err := save(s); err != nil {
		return err
	}
	switch args[0] {
	case "on":
		show("The friends you choose in Hetu’s Settings can have pictures made here with %s, at most %d a day for all of them. What they write, add and get is kept here for 7 days. Nothing checks it first.", lentModel, s.lentMost())
	case "off":
		show("Nothing is lent any more, and every loan ends. Switching it on again brings none of them back.")
	default:
		show("Friends get at most %d %s a day from this computer, all together.", s.lentMost(), plural(s.lentMost(), "picture"))
	}
	return nil
}

// offerOfLent is there for as long as it's switched on, also when the model isn't: Hetu ends every loan of a computer that offers none.
func offerOfLent(s Settings) []Offer {
	if !s.lends() {
		return nil
	}
	m, known := painterCalled(lentModel)
	p, _ := loadPlan()
	return []Offer{{Engine: kindLent, ID: lentID, Name: lentModel, Sees: true, Joins: lentJoins, On: known && painterThere(m) == "", Term: s.Lend.Term, Used: p.Lent, Most: s.lentMost()}}
}

// lendForFront is for "models --json": nil where this can't be done.
func (s Settings) lendForFront(p Plan) any {
	m, known := painterCalled(lentModel)
	if !paintsHere() || !known {
		return nil
	}
	dir, err := lentDir()
	if err != nil {
		return nil
	}
	return map[string]any{"on": s.lends(), "why": painterThere(m), "most": s.lentMost(), "used": p.Lent, "folder": dir, "kept": len(keptLent())}
}

// ---------- whose turn it is ----------

// lending lets one picture for a friend be made while nothing of the person's own is under way.
type lending struct {
	mu   sync.Mutex
	own  int // jobs of the person's own, or of another Hetu of theirs
	end  context.CancelCauseFunc
	over chan struct{}
}

// mine is called before a job of the person's own begins. It ends a friend's and waits until its program is gone.
func (l *lending) mine() (release func()) {
	l.mu.Lock()
	l.own++
	end, over := l.end, l.over
	l.mu.Unlock()
	if end != nil {
		end(lentNeeded)
		select {
		case <-over:
		case <-time.After(lentWait):
		}
	}
	return sync.OnceFunc(func() {
		l.mu.Lock()
		l.own--
		l.mu.Unlock()
	})
}

func (l *lending) begin(end context.CancelCauseFunc) (over func(), ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.own > 0 || l.end != nil {
		return nil, false
	}
	ended := make(chan struct{})
	l.end, l.over = end, ended
	return func() {
		l.mu.Lock()
		l.end, l.over = nil, nil
		l.mu.Unlock()
		close(ended)
	}, true
}

// halt ends the one under way, because someone here said so.
func (l *lending) halt() {
	l.mu.Lock()
	end := l.end
	l.mu.Unlock()
	if end != nil {
		end(lentStopped)
	}
}

// ---------- the job ----------

type lentAsk struct {
	Loan, Term, Called, Words, Frame string
	Pictures                         []string
}

var lentFrames = map[string][2]int{"square": {1024, 1024}, "wide": {1536, 1024}, "tall": {1024, 1536}}

// takeLent is take, for a friend's picture. It has no place in the line: it's made now, or not at all.
func (c *client) takeLent(j *job) {
	c.mu.Lock()
	if c.jobs[j.id] != nil {
		c.mu.Unlock()
		return
	}
	j.ctx, j.stop = context.WithCancelCause(c.ctx)
	full := len(c.jobs) >= maxJobs
	c.jobs[j.id] = j
	c.mu.Unlock()
	if full {
		c.say(j, said{Error: string(lentTaken), Offline: true})
		return
	}
	c.say(j, said{Took: true})
	c.busy.Go(func() {
		start := time.Now()
		text, began, err := c.lendOne(j)
		if j.ctx.Err() != nil { // stopped from Hetu, which waits for nothing more
			return
		}
		if err != nil {
			why := lentFailed
			if !errors.As(err, &why) {
				c.log("A friend’s picture failed: %v", err)
			} else {
				c.log("No picture for a friend: %s.", lentSays[why])
			}
			c.say(j, said{Error: string(why), Offline: !began})
			return
		}
		for len(text) > 0 { // base64, so a character is a byte
			n := min(len(text), maxPiece)
			c.say(j, said{Text: text[:n]})
			text = text[n:]
		}
		c.say(j, said{Done: true, Tokens: &Tokens{}})
		c.log("Made a picture for a friend in %.1f s.", time.Since(start).Seconds())
	})
}

// lentSays is what the log here says. No name, and none of their words.
var lentSays = map[lentNo]string{
	lentTaken: "this computer was busy", lentGame: "something filled the whole screen", lentMemory: "the graphics card had too little room", lentNeeded: "you needed the graphics card",
	lentOff: "nothing is lent", lentDay: "today’s limit is reached", lentPicture: "one of theirs couldn’t be read", lentStopped: "you stopped it", lentFailed: "it failed",
}

// lendOne makes it. began: the program was about to start, so it counts as one of today's.
func (c *client) lendOne(j *job) (text string, began bool, err error) {
	s, err := load()
	if err != nil {
		return "", false, err
	}
	var q lentAsk
	if len(j.request) > maxJoined*2+lentWords*8 || json.Unmarshal(j.request, &q) != nil {
		return "", false, lentFailed
	}
	if !s.lends() || s.Token != c.to.Token || j.what != lentID || q.Term != s.Lend.Term {
		return "", false, lentOff
	}
	m, known := painterCalled(lentModel)
	at, err := painterDir()
	if !known || err != nil || painterThere(m) != "" {
		return "", false, lentOff
	}
	size, ok := lentFrames[q.Frame]
	if q.Words = strings.TrimSpace(q.Words); !ok || q.Words == "" || utf8.RuneCountInString(q.Words) > lentWords || len(q.Pictures) > lentJoins {
		return "", false, lentFailed
	}
	if p, err := loadPlan(); err != nil || p.Lent >= s.lentMost() {
		return "", false, lentDay
	}

	ctx, end := context.WithCancelCause(j.ctx)
	defer end(nil)
	over, ok := c.friends.begin(end)
	if !ok {
		return "", false, lentTaken
	}
	defer over()
	need := m.room(size[0] * size[1] * (len(q.Pictures) + 1))
	if err := lentFree(need); err != nil {
		return "", false, err
	}
	d := drawing{Prompt: q.Words, Width: size[0], Height: size[1], Seed: random.Int32(), Count: 1}
	for _, one := range q.Pictures {
		p, err := friendsPicture(one, d.Width, d.Height)
		if err != nil {
			return "", false, lentPicture
		}
		d.from = append(d.from, p)
	}

	called := calledOf(q.Called)
	c.change(func(s *State) { s.Lent = called })
	defer c.change(func(s *State) { s.Lent = "" })
	watched := make(chan struct{})
	defer func() { <-watched }()
	defer end(nil)
	go func() {
		defer close(watched)
		watchLent(ctx, end, q.Term)
	}()

	var kept string
	picture, err := paintAfter(ctx, at, m, d, func() error {
		if err := lentFree(need); err != nil { // reading the files through took a while
			return err
		}
		if err := countLent(q.Term); err != nil {
			return err
		}
		began = true
		var err error
		kept, err = keepAsked(called, q.Words, d.from)
		return err
	})
	if err == nil {
		if text, err = packed(picture); err == nil {
			err = keepMade(kept, text)
		}
	}
	if ctx.Err() != nil {
		why := lentStopped
		_ = errors.As(context.Cause(ctx), &why)
		return "", began, why
	}
	why := Trouble{}
	if errors.As(err, &why) {
		if why.Text == noRoom {
			return "", began, lentMemory
		}
		c.log("%s", why.Text)
		return "", began, lentFailed
	}
	if err != nil {
		return "", began, err
	}
	return text, began, nil
}

// lentFree: whether the card has room now, and nobody here plays or works with it. Nothing is asked to make room.
func lentFree(need uint64) error {
	if gameOn() {
		return lentGame
	}
	if load, ok := cardLoad(); ok && load >= lentBusy {
		return lentTaken
	}
	if free, ok := cardMemory(); !ok || free < need {
		return lentMemory
	}
	return nil
}

// watchLent ends a friend's picture as soon as someone here needs the card or takes the loan back. That one is read from the disk, so it
// works without the internet and whatever Hetu says.
func watchLent(ctx context.Context, end context.CancelCauseFunc, term string) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(lentLook):
		}
		if s, err := load(); err != nil || !s.lends() || s.Lend.Term != term {
			end(lentOff)
		} else if gameOn() {
			end(lentGame)
		} else if free, ok := cardMemory(); ok && free < lentAlmost {
			end(lentNeeded)
		}
	}
}

// countLent counts one more today for all friends, or says that there were enough. The settings are read again, since they may have changed.
func countLent(term string) error {
	return changePlan(func(p *Plan) error {
		s, err := load()
		if err != nil || !s.lends() || s.Lend.Term != term {
			return lentOff
		}
		if p.Lent >= s.lentMost() {
			return lentDay
		}
		p.Lent++
		return nil
	})
}

// friendsPicture reads one of theirs, and gives it as large as it's used. How large it says it is comes first.
func friendsPicture(text string, wide, high int) (image.Image, error) {
	b, err := base64.StdEncoding.DecodeString(text)
	if err != nil || len(b) > maxStart {
		return nil, lentPicture
	}
	read := make(chan image.Image, 1)
	go func() {
		defer close(read)
		defer func() { _ = recover() }() // a decoder that trips over a stranger's file ends this picture, not the client
		if is, err := saysSize(b); err != nil || is.X > lentSide || is.Y > lentSide || is.X*is.Y > lentPoints {
			return
		}
		p, err := opened(b, "jpeg", "png")
		if err != nil {
			return
		}
		p = turned(p, turnOf(b))
		w, h := near(p, wide, high)
		read <- fitted(p, w, h)
	}()
	select {
	case p := <-read:
		if p == nil {
			return nil, lentPicture
		}
		return p, nil
	case <-time.After(lentRead):
		return nil, lentPicture
	}
}

// calledOf is the name the person here typed for a friend, on one line.
func calledOf(text string) string {
	text = strings.Join(strings.FieldsFunc(text, func(r rune) bool { return unicode.In(r, unicode.C, unicode.Z) || r == utf8.RuneError }), " ")
	if r := []rune(text); len(r) > lentCalled {
		text = string(r[:lentCalled])
	}
	return cmp.Or(text, "a friend")
}

// ---------- what's kept ----------

// openLent opens the folder. make: when there's none yet. It isn't followed if it's a link to somewhere else.
func openLent(make bool) (*os.Root, error) {
	dir, err := lentDir()
	if err != nil {
		return nil, err
	}
	if make {
		if err := os.MkdirAll(filepath.Dir(dir), 0o700); err != nil {
			return nil, err
		}
		if err := ownFolder(dir); err != nil && !errors.Is(err, fs.ErrExist) {
			return nil, err
		}
	}
	if info, err := os.Lstat(dir); err != nil {
		return nil, err
	} else if !info.IsDir() || !mine(info) {
		return nil, errors.New("the folder for friends’ pictures is something else")
	}
	return os.OpenRoot(dir)
}

// keepAsked keeps what a friend asked for, in a folder whose name is made here. The pictures are the client's own copies.
func keepAsked(called, words string, from []image.Image) (string, error) {
	root, err := openLent(true)
	if err != nil {
		return "", err
	}
	defer root.Close()
	at := time.Now()
	dir := at.Format(lentName) + " " + strings.ToLower(rand.Text()[:6])
	if err := root.Mkdir(dir, 0o700); err != nil {
		return "", err
	}
	text := fmt.Sprintf("For %s, %s, with %s\r\n\r\n%s\r\n", called, at.Format("2006-01-02 15:04"), lentModel, plain(strings.ToValidUTF8(words, "")))
	if err := root.WriteFile(filepath.Join(dir, "words.txt"), []byte(text), 0o600); err != nil {
		return dir, err
	}
	for i, p := range from {
		b, err := packed(p)
		if err != nil {
			return dir, err
		}
		if err := putPicture(root, filepath.Join(dir, fmt.Sprintf("added %d.jpg", i+1)), b); err != nil {
			return dir, err
		}
	}
	return dir, nil
}

func keepMade(dir, text string) error {
	root, err := openLent(false)
	if err != nil {
		return err
	}
	defer root.Close()
	return putPicture(root, filepath.Join(dir, "made.jpg"), text)
}

func putPicture(root *os.Root, name, text string) error {
	b, err := base64.StdEncoding.DecodeString(text)
	if err != nil {
		return err
	}
	return root.WriteFile(name, b, 0o600)
}

// lentAt is when a folder was made, by its name. Anything else in there isn't the client's, and stays.
func lentAt(name string) (time.Time, bool) {
	if len(name) != len(lentName)+7 {
		return time.Time{}, false
	}
	at, err := time.ParseInLocation(lentName, name[:len(lentName)], time.Local)
	return at, err == nil
}

// keptLent is what's kept now, the oldest first.
func keptLent() (names []string) {
	root, err := openLent(false)
	if err != nil {
		return nil
	}
	defer root.Close()
	all, _ := fs.ReadDir(root.FS(), ".")
	for _, x := range all {
		if _, ok := lentAt(x.Name()); ok && x.IsDir() {
			names = append(names, x.Name())
		}
	}
	slices.Sort(names)
	return names
}

// sweepLent deletes what is a week old, and the oldest when it's too much. all: everything.
func sweepLent(all bool) error {
	names := keptLent()
	if len(names) == 0 {
		return nil
	}
	root, err := openLent(false)
	if err != nil {
		return err
	}
	defer root.Close()
	size, now := int64(0), time.Now()
	var wrong error
	slices.Reverse(names) // the newest first, until it's too much
	for _, name := range names {
		files, _ := fs.ReadDir(root.FS(), name)
		for _, f := range files {
			if info, err := f.Info(); err == nil {
				size += info.Size()
			}
		}
		at, _ := lentAt(name)
		if age := now.Sub(at); all || age > lentFor || age < -24*time.Hour || size > lentAll { // one from tomorrow: the clock was wrong
			wrong = errors.Join(wrong, root.RemoveAll(name))
		}
	}
	if wrong != nil {
		return fmt.Errorf("Not all of it can be deleted now. If a program has a picture open, close it there: %w", wrong)
	}
	return nil
}

func (c *client) keepLentShort() {
	for c.ctx.Err() == nil {
		if sweepLent(false) != nil {
			c.log("Old pictures of friends can’t be deleted yet. It’s tried again.")
		}
		c.rest(lentSweeps)
	}
}
