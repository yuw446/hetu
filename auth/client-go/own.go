package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// Boards that live on this computer alone, without an account (../home, started with --mine). They have a folder of their own, and a list of
// their own of the models they may use: what is on it is never offered to a Hetu, and what a Hetu may use isn't on it. Neither goes when this computer leaves
// its Hetu. No Hetu can read or change any of it, because nothing that comes down a line to one leads here.

const newsEvery = time.Hour // how often to see whether a day has gone by

// newsFrom is where an app that isn't paired asks for a newer version. It's fixed, and a file it gives counts only if it's signed.
var newsFrom = "https://hetu.faye.run"

var errPaired = errors.New("paired") // the service ran without a Hetu, and now there is one

// Own has a file of its own beside the settings, so forget leaves it.
type Own struct {
	On     bool     `json:"on"` // someone chose to use this computer without a Hetu
	Shared []Shared `json:"shared"`

	Asked string `json:"asked,omitempty"` // the day it last asked for a newer version
	Newer string `json:"newer,omitempty"` // the one it heard of then
}

// mineDir is where those boards are. Only "mine delete" removes it.
func mineDir() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "mine"), err
}

func ownFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "own.json"), err
}

func loadOwn() (o Own, err error) {
	file, err := ownFile()
	if err != nil {
		return o, err
	}
	b, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return o, nil
	}
	if err == nil {
		err = json.Unmarshal(b, &o)
	}
	if err != nil {
		return Own{}, fmt.Errorf("%s can’t be read (%w). Move it away, and choose the models for this computer’s boards again.", file, err)
	}
	return o, nil
}

// alterOwn changes it as it is at this moment. f must not wait for anything.
func alterOwn(f func(*Own) error) error {
	return locked(func() error {
		o, err := loadOwn()
		if err != nil {
			return err
		}
		if err := f(&o); err != nil {
			return err
		}
		file, err := ownFile()
		if err != nil {
			return err
		}
		b, err := json.MarshalIndent(o, "", "  ")
		if err != nil {
			return err
		}
		return write(file, append(b, '\n'))
	})
}

// ---------- the line to the program that opens them ----------

// ownSettings is all that counts for that line: the models picked for these boards.
func ownSettings() (s Settings) {
	o, err := loadOwn()
	if err != nil {
		return s
	}
	main, err := load()
	if err != nil {
		return s
	}
	s.Places, s.Keep, s.Quick = main.Places, main.Keep, main.Quick
	s.Shared = slices.DeleteFunc(o.Shared, func(x Shared) bool { return x.Kind != "" || !onThis(x.Place) })
	return s
}

// ownAnswer is the settings to do one of its jobs with. As for another Hetu, a model has to run on this computer each time it's asked.
func ownAnswer(ctx context.Context, j *job) (Settings, error) {
	if j.engine != "model" {
		return Settings{}, Trouble{"Boards on this computer can use only its models.", true}
	}
	s := ownSettings()
	return s, stillHere(ctx, s, j.what)
}

// ---------- the service without a Hetu ----------

// stayAlone answers these boards and nothing else, and calls no Hetu but to ask for a newer version. It ends when told to, or with errPaired
// once there is another token than was.
func stayAlone(ctx context.Context, was string, log func(format string, a ...any), tell func(State), halt <-chan string) error {
	c := &client{log: log, tell: tell, turns: make(chan *job, 3*maxJobs), others: queue{more: make(chan struct{}, 1)}}
	c.main = c
	c.ctx, c.end = context.WithCancelCause(ctx)
	defer c.end(errStopped)
	c.change(func(s *State) { s.State = "alone" })
	c.busy.Go(c.work)
	c.busy.Go(func() { c.watchHome(mineDir, true) })
	c.busy.Go(c.watchNews)
	c.busy.Go(func() {
		for {
			select {
			case what := <-halt:
				if what == "stop" {
					c.halt()
				}
			case <-c.ctx.Done():
				return
			}
		}
	})
	for c.ctx.Err() == nil {
		if s, err := load(); err == nil && s.Token != "" && s.Token != was {
			c.end(errPaired)
			break
		}
		c.rest(look)
	}
	c.busy.Wait()
	c.mu.Lock()
	c.over = true
	c.mu.Unlock()
	if errors.Is(context.Cause(c.ctx), errPaired) {
		return errPaired
	}
	return errStopped
}

// watchNews asks for a newer version, once a day at most.
func (c *client) watchNews() {
	for ; takesUpdates() && c.ctx.Err() == nil; c.rest(newsEvery) {
		c.askNews()
		o, err := loadOwn()
		if err != nil {
			continue
		}
		c.change(func(s *State) {
			if s.Newer = ""; later(o.Newer, version) {
				s.Newer = o.Newer
			}
			s.Ready = s.Newer != ""
		})
	}
}

// askNews: a day counts as asked once anything answered. Without internet it's tried again, and nobody has heard of it then.
func (c *client) askNews() {
	s, err := load()
	if err != nil {
		return
	}
	o, err := loadOwn()
	today := time.Now().Format(time.DateOnly)
	if err != nil || o.Asked == today {
		return
	}
	u, _, err := findUpdate(c.ctx, unpaired(s))
	if errors.Is(err, errNoAnswer) {
		return
	}
	_ = alterOwn(func(o *Own) error {
		if o.Asked = today; err == nil {
			o.Newer = u.Version // it's signed, and later than this one
		}
		return nil
	})
}

// unpaired is what to ask for an update with when there's no Hetu to ask: no token, and nothing about this computer.
func unpaired(s Settings) Settings { return Settings{Hetu: newsFrom, Retired: s.Retired} }

// ---------- the command ----------

func setOwn(ctx context.Context, s Settings, args []string) error {
	what, with := "", ""
	if len(args) > 0 {
		what, with = args[0], strings.Join(args[1:], " ")
	}
	switch what {
	case "":
		o, err := loadOwn()
		if err != nil {
			return err
		}
		if !o.On {
			show("Boards can live on this computer without an account. The Mac app opens them. To let this client answer them:\n  %s mine on", me())
			return nil
		}
		show("Boards that live on this computer may use these models:")
		for _, x := range o.Shared {
			show("  %s", x.Model)
		}
		if len(o.Shared) == 0 {
			show("  none yet. To let them use one:\n    %s mine share <model>", me())
		}
		return nil
	case "on":
		return alterOwn(func(o *Own) error { o.On = true; return nil })
	case "share":
		found, err := onThisComputer(ctx, s, with)
		if err != nil {
			return err
		}
		return alterOwn(func(o *Own) error {
			o.Shared = withModels(o.Shared, found)
			show("The boards that live on this computer may use %s.", found[0].Name)
			return nil
		})
	case "unshare":
		return alterOwn(func(o *Own) error {
			had := len(o.Shared)
			o.Shared = slices.DeleteFunc(o.Shared, func(x Shared) bool { return x.Model == with || x.Model == with+":latest" })
			if len(o.Shared) == had {
				return fmt.Errorf("The boards on this computer don’t use %s.", with)
			}
			return nil
		})
	case "delete":
		return deleteOwn()
	}
	return errors.New("Say what to change: on, share <model>, unshare <model> or delete.")
}

// deleteOwn removes these boards and their list of models. The program that has them open must have ended.
func deleteOwn() error {
	dir, err := mineDir()
	if err != nil {
		return err
	}
	if l, ok := lineIn(dir); ok { // one that crashed leaves its file, but nothing answers there
		if a, err := net.DialTimeout("tcp", host(l.Hetu), time.Second); err == nil {
			a.Close()
			return errors.New("These boards are open. Close them first, then delete them.")
		}
	}
	if err := os.RemoveAll(dir); err != nil {
		return err
	}
	return alterOwn(func(o *Own) error {
		o.On, o.Shared = false, []Shared{}
		return nil
	})
}

// ownForFront is what a menu needs of them.
func ownForFront(there []at) (map[string]any, error) {
	o, err := loadOwn()
	if err != nil {
		return nil, err
	}
	dir, err := mineDir()
	if err != nil {
		return nil, err
	}
	_, gone := os.Lstat(dir)
	return map[string]any{"on": o.On, "home": dir, "here": gone == nil, "models": picksOf(o.Shared, there)}, nil
}

// errNoAnswer: whoever was asked for an update never answered.
var errNoAnswer = errors.New("Hetu can’t be reached just now. Try again later.")
