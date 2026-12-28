package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

// Boards for when there is no internet. This keeps copies of the ones chosen in Hetu, only once someone switched that on at this computer.
// It never reads or runs what is on them: the offline program (../home) opens them, writes down what was changed there (back.go), and asks for models over a second line, to
// this computer itself.

const (
	maxBoards = 200
	maxBoard  = 16 << 20
	maxKept   = 200 << 20
)

var boardID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

type keeper struct {
	wake    chan struct{}     // nil on the offline program's line, which keeps nothing
	skipped map[string]string // boards over a limit, by id: the stamp not to fetch again
	late    map[string]bool   // boards whose changes Hetu couldn't take the last time (back.go)
}

// soon has the copies looked at again. Many at once count as one.
func (k *keeper) soon() {
	select {
	case k.wake <- struct{}{}:
	default:
	}
}

func homeDir() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "home"), err
}

func forgetBoards() error {
	d, err := homeDir()
	if err != nil {
		return err
	}
	return os.RemoveAll(d)
}

// keptBoards is how many can be opened offline.
func keptBoards() int {
	d, err := homeDir()
	if err != nil {
		return 0
	}
	files, _ := filepath.Glob(filepath.Join(d, "boards", "*.json"))
	return len(files)
}

// fetch gets one thing from Hetu, up to a limit.
func (c *client) fetch(path string, limit int64) ([]byte, int, error) {
	ctx, stop := context.WithTimeout(c.ctx, time.Minute)
	defer stop()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, c.to.Hetu+path, nil)
	if err != nil {
		return nil, 0, err
	}
	r.Header.Set("authorization", "Bearer "+c.to.Token)
	a, err := hetuWeb.Do(r)
	if err != nil {
		return nil, 0, err
	}
	defer a.Body.Close()
	b, err := io.ReadAll(io.LimitReader(a.Body, limit+1))
	if err == nil && int64(len(b)) > limit {
		err = errTooBig
	}
	return b, a.StatusCode, err
}

var errTooBig = errors.New("too big")

// keepBoards makes the copies here the same as what Hetu lists, each time it's woken.
func (c *client) keepBoards() {
	for {
		select {
		case <-c.kept.wake:
			c.keepOnce()
			c.rest(time.Second) // whatever Hetu says, not all the time
		case <-c.ctx.Done():
			return
		}
	}
}

func (c *client) keepOnce() {
	if !c.keeps() {
		return
	}
	b, status, err := c.fetch("/desk/client/boards", 1<<20)
	if status == http.StatusUnauthorized {
		c.end(errRemoved)
	}
	var list struct {
		Boards *[]struct{ ID, Stamp string }
	}
	// Anything but a list, such as an older Hetu's 404, changes nothing.
	if err != nil || status != http.StatusOK || json.Unmarshal(b, &list) != nil || list.Boards == nil {
		return
	}
	c.handIn(*list.Boards) // first, since a new copy takes the place of the one it's about
	if !c.keeps() || c.ctx.Err() != nil {
		return
	}
	if err := c.copyBoards(*list.Boards); err != nil {
		c.log("The boards can’t be kept here: %v", err)
	}
	c.keeps() // switched off meanwhile
}

// keeps: whether it's still switched on. If not, there are no copies either.
func (c *client) keeps() bool {
	s, err := load()
	if err != nil || s.Boards && s.Token == c.to.Token {
		return err == nil
	}
	if s.Token == "" || s.Token == c.to.Token { // and not paired afresh, which has copies of its own
		_ = forgetBoards()
	}
	return false
}

func (c *client) copyBoards(list []struct{ ID, Stamp string }) error {
	home, err := homeDir()
	if err != nil {
		return err
	}
	dir, stampFile := filepath.Join(home, "boards"), filepath.Join(home, "stamps.json")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	had, stamps := map[string]string{}, map[string]string{}
	if b, err := os.ReadFile(stampFile); err == nil {
		_ = json.Unmarshal(b, &had) // unreadable: all are fetched again
	}
	if c.kept.skipped == nil {
		c.kept.skipped = map[string]string{}
	}
	files, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	total := int64(0) // everything here, also what is about to go
	for _, f := range files {
		if info, err := f.Info(); err == nil {
			total += info.Size()
		}
	}
	seen, listed := map[string]bool{}, map[string]bool{}
	for _, x := range list {
		low := strings.ToLower(x.ID) // a Mac takes A.json and a.json for one file
		if len(listed) >= maxBoards || !boardID.MatchString(x.ID) || seen[low] {
			continue
		}
		seen[low], listed[x.ID+".json"] = true, true
		file := filepath.Join(dir, x.ID+".json")
		was, size := had[x.ID], int64(0)
		if info, err := os.Lstat(file); err == nil && info.Mode().IsRegular() {
			size = info.Size()
		} else {
			was = ""
		}
		if was != "" && was == x.Stamp || x.Stamp != "" && c.kept.skipped[x.ID] == x.Stamp {
			if was != "" {
				stamps[x.ID] = was
			}
			continue
		}
		b, status, err := c.fetch("/desk/client/boards/"+x.ID, maxBoard)
		if !c.keeps() {
			return nil
		}
		good := err == nil && status == http.StatusOK && json.Valid(b)
		if errors.Is(err, errTooBig) || good && total-size+int64(len(b)) > maxKept {
			c.log("A board is too big to keep here.")
			c.kept.skipped[x.ID] = x.Stamp
			good = false
		}
		if good {
			if err := write(file, b); err != nil {
				return err
			}
			was, total = x.Stamp, total-size+int64(len(b))
		}
		if was != "" { // the copy from before stays until there's a new one
			stamps[x.ID] = was
		}
	}
	if files, err = os.ReadDir(dir); err != nil {
		return err
	}
	for _, f := range files {
		if !listed[f.Name()] {
			if err := os.Remove(filepath.Join(dir, f.Name())); err != nil && !errors.Is(err, fs.ErrNotExist) {
				return err
			}
		}
	}
	b, err := json.Marshal(stamps)
	if err != nil {
		return err
	}
	return write(stampFile, b)
}

// ---------- the offline program's line ----------

var homeAddress = regexp.MustCompile(`^http://127\.0\.0\.1:[0-9]{1,5}$`)

// lineIn is where the offline program for that folder is, if it's running. It writes the file at each start, with a token made for that time.
func lineIn(dir string) (s Settings, ok bool) {
	file := filepath.Join(dir, "line.json")
	info, err := os.Lstat(file)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 4096 || !mine(info) || runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		return s, false
	}
	b, err := os.ReadFile(file)
	if err != nil {
		return s, false
	}
	var l struct{ Hetu, ID, Name, Token string }
	if json.Unmarshal(b, &l) != nil || !homeAddress.MatchString(l.Hetu) || l.Token == "" {
		return s, false
	}
	return Settings{Hetu: l.Hetu, ID: l.ID, Name: l.Name, Token: l.Token}, true
}

// watchHome holds a line to the offline program for that folder while it runs. What happens to it changes nothing for the line to Hetu.
// own: it has the boards that live here alone (own.go), and not the copies of a Hetu's.
func (c *client) watchHome(folder func() (string, error), own bool) {
	dir, err := folder()
	if err != nil {
		return
	}
	var to Settings
	hangUp := func() {}
	for ; c.ctx.Err() == nil; c.rest(look) {
		s, _ := lineIn(dir)
		if s.Hetu == to.Hetu && s.Token == to.Token {
			continue
		}
		hangUp()
		if to = s; s.Token == "" {
			hangUp = func() {}
			continue
		}
		h := &client{to: s, log: c.log, turns: c.turns, main: c, home: true, own: own}
		h.ctx, h.end = context.WithCancelCause(c.ctx)
		hangUp = func() { h.end(errStopped) }
		go func() { _ = h.connect(); h.end(errStopped) }()
	}
	hangUp()
}

// Claude Code tries for minutes when there's no internet, and that takes one of the day's answers. So a card in the offline copy is told at once.
var (
	claudeAt      = "api.anthropic.com:443" // the tests change it
	errClaudeAway = Trouble{"Claude needs the internet, also through your computer. Choose a model that runs on this computer, or run it again once you’re online.", true}
)

func claudeInReach(ctx context.Context) bool {
	ctx, stop := context.WithTimeout(ctx, 4*time.Second)
	defer stop()
	line, err := (&net.Dialer{}).DialContext(ctx, "tcp", claudeAt) // bareEnv leaves out proxies, so Claude Code goes straight there too
	if err != nil {
		return false
	}
	line.Close()
	return true
}
