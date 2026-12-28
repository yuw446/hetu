package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

// Other Hetus beside the one this computer is paired with, such as a second one of the same person. Each has a line of its own, and all
// it ever gets is answers from the models someone picked for it here: ones that write and that run on this computer. No pictures, no
// Claude plan, nothing that acts here, no copies of boards and no updates. That is decided here, for each offer and again for each answer,
// so neither Hetu can widen it.

const (
	maxMore = 3
	// Smaller than the main Hetu's, because an answer under way holds up the main one too.
	moreJobs  = 5
	moreTime  = 5 * time.Minute
	moreText  = 100_000
	moreDaily = 200
)

// Another is one of them. They have a file of their own beside the settings: an older client, which knows nothing of them, leaves it
// alone, and can't take one of their tokens for the main one.
type Another struct {
	Hetu   string   `json:"hetu"`
	ID     string   `json:"id"`
	Name   string   `json:"name"`
	Token  string   `json:"token"`
	Shared []Shared `json:"shared"`
	Off    bool     `json:"off,omitempty"`
	Gone   bool     `json:"gone,omitempty"` // it removed this computer. There is no token any more

	Daily int    `json:"daily"` // the most answers a day
	Day   string `json:"day,omitempty"`
	Used  int    `json:"used,omitempty"` // on that day
}

func (m Another) used() int {
	if m.Day != time.Now().Format(time.DateOnly) {
		return 0
	}
	return m.Used
}

// Other is what a front shows of the line to one.
type Other struct {
	Host  string `json:"host"`
	State string `json:"state"` // as State.State
}

func moreFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "more.json"), err
}

func loadMore() (all []Another, err error) {
	file, err := moreFile()
	if err != nil {
		return nil, err
	}
	b, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err == nil {
		err = json.Unmarshal(b, &all)
	}
	if err != nil {
		return nil, fmt.Errorf("%s can’t be read (%w). Move it away and pair with the other Hetus again.", file, err)
	}
	return all[:min(len(all), maxMore)], nil
}

// alterMore changes them as they are at this moment. f must not wait for anything.
func alterMore(f func([]Another) ([]Another, error)) error {
	return locked(func() error {
		all, err := loadMore()
		if err != nil {
			return err
		}
		if all, err = f(all); err != nil {
			return err
		}
		file, err := moreFile()
		if err != nil {
			return err
		}
		b, err := json.MarshalIndent(all, "", "  ")
		if err != nil {
			return err
		}
		return write(file, append(b, '\n'))
	})
}

// alterOne changes the one at that address.
func alterOne(at string, f func(*Another) error) error {
	return alterMore(func(all []Another) ([]Another, error) {
		i := whichOther(all, at)
		if i < 0 {
			return nil, fmt.Errorf("This computer isn’t paired with %s.", host(at))
		}
		return all, f(&all[i])
	})
}

func whichOther(all []Another, at string) int {
	return slices.IndexFunc(all, func(m Another) bool { return sameHetu(m.Hetu, at) })
}

func sameHetu(a, b string) bool { return tidy(a) == tidy(b) }

func tidy(address string) string {
	return strings.TrimSuffix(strings.TrimSuffix(strings.ToLower(host(address)), ":443"), ".")
}

func forgetMore() error {
	file, err := moreFile()
	if err == nil {
		err = os.Remove(file)
	}
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

// ---------- the lines ----------

// another: whether this line goes to one of the other Hetus.
func (c *client) another() bool { return c != c.main && !c.home }

// onThis: whether the place is a program on this computer. One that passes questions on without saying so can't be told apart.
func onThis(place string) bool {
	u, err := url.Parse(place)
	return err == nil && u.Scheme == "http" && thisComputer(u)
}

// lends: a model that another Hetu may get at all.
func lends(m Model) bool { return !m.Away && !m.Unsure && !m.Makes && onThis(m.Place) }

// lent is the settings that count for this line now: what was picked for its Hetu, and no more. Without its token there, that's nothing.
func (c *client) lent() (s Settings) {
	all, err := loadMore()
	if err != nil {
		return s
	}
	main, err := load()
	if err != nil {
		return s
	}
	for _, m := range all {
		if m.Token == "" || m.Token != c.to.Token || m.Off {
			continue
		}
		s.Places, s.Keep, s.Quick = main.Places, main.Keep, main.Quick
		s.Shared = slices.DeleteFunc(m.Shared, func(x Shared) bool { return x.Kind != "" || !onThis(x.Place) })
	}
	return s
}

// onlyHere offers the models of a list that run on this computer.
func onlyHere(ctx context.Context, s Settings) []Offer {
	all := slices.DeleteFunc(modelEngine{}.Offers(ctx, s), func(o Offer) bool { return o.Away || o.Plan })
	for i := range all {
		all[i].Engine = "model"
	}
	return all
}

// mayAnswer is the settings to answer another Hetu's job with. A program on this computer may list models that run elsewhere, and that
// can change, so it's asked each time. It counts the answer.
func (c *client) mayAnswer(ctx context.Context, j *job) (Settings, error) {
	if j.engine != "model" {
		return Settings{}, Trouble{onlyModels, true}
	}
	s := c.lent()
	if err := stillHere(ctx, s, j.what); err != nil {
		return Settings{}, err
	}
	return s, alterOne(c.to.Hetu, func(m *Another) error {
		if m.Used = m.used() + 1; m.Used > m.Daily {
			return Trouble{usedUp, true}
		}
		m.Day = time.Now().Format(time.DateOnly)
		return nil
	})
}

// stillHere: whether the model with that id is one of these, and runs on this computer now.
func stillHere(ctx context.Context, s Settings, id string) error {
	i := slices.IndexFunc(s.Shared, func(x Shared) bool { return x.ID == id })
	if i < 0 {
		return Trouble{notShared, true}
	}
	there, up := modelsAt(ctx, s.Shared[i].Place)
	if !up {
		return Trouble{notRunning, true}
	}
	if !slices.ContainsFunc(there, func(m Model) bool { return m.Name == s.Shared[i].Model && lends(m) }) {
		return Trouble{notHere, true}
	}
	return nil
}

// watchMore holds a line to each of them. What happens to one changes nothing for the others, or for the line to the main Hetu.
func (c *client) watchMore() {
	lines := map[string]*client{} // by address. One that ended stays, so it isn't tried again before it's paired again
	for ; c.ctx.Err() == nil; c.rest(look) {
		all, err := loadMore()
		if err != nil {
			continue
		}
		want := map[string]Another{}
		for _, m := range all {
			if !m.Off && m.Token != "" {
				want[m.Hetu] = m
			}
		}
		for at, h := range lines {
			if want[at].Token != h.to.Token {
				h.end(errStopped)
				delete(lines, at)
				c.other(at, "")
			}
		}
		for at, m := range want {
			if lines[at] != nil {
				continue
			}
			name := host(at)
			h := &client{to: Settings{Hetu: m.Hetu, ID: m.ID, Name: m.Name, Token: m.Token}, main: c}
			h.log = func(format string, a ...any) { c.log("%s: %s", name, fmt.Sprintf(format, a...)) }
			h.ctx, h.end = context.WithCancelCause(c.ctx)
			h.tell = func(now State) {
				if h.ctx.Err() == nil {
					c.other(at, now.State)
				}
			}
			lines[at] = h
			c.change(func(s *State) {
				s.Others = append(slices.Clone(s.Others), Other{name, "connecting"})
				slices.SortFunc(s.Others, func(a, b Other) int { return strings.Compare(a.Host, b.Host) })
			})
			go func() {
				why := h.connect()
				h.end(why)
				if errors.Is(why, errRemoved) {
					h.log("This computer was removed in its Settings.")
					_ = alterOne(at, func(x *Another) error {
						if x.Token == m.Token { // and not paired afresh meanwhile
							x.Token, x.Gone = "", true
						}
						return nil
					})
				} else if errors.Is(why, errReplaced) {
					h.log("The client was started again elsewhere, so this line ended.")
				} else {
					return
				}
				c.other(at, why.Error())
			}()
		}
	}
}

// other notes how the line to one of them is, if it's still there. "" takes it off.
func (c *client) other(at, state string) {
	c.change(func(s *State) {
		all := slices.Clone(s.Others)
		i := slices.IndexFunc(all, func(o Other) bool { return o.Host == host(at) })
		if i < 0 {
			return
		}
		if all[i].State = state; state == "" {
			all = slices.Delete(all, i, i+1)
		}
		s.Others = all
	})
}

// needed ends an answer for another Hetu, because the main one asks for something.
func (c *client) needed() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.enough != nil && c.forMore {
		c.enough(Trouble{"That computer was needed elsewhere. Try again.", false})
	}
}

// fixed is what another Hetu hears of an error: no words from a program here. The log on this computer has them.
func (c *client) fixed(err error) error {
	var why Trouble
	if err == nil || errors.As(err, &why) && slices.Contains(fixedWords, why.Text) {
		return err
	}
	c.log("%v", err)
	return Trouble{"The model on that computer couldn’t answer.", why.Offline}
}

const (
	onlyModels = "That computer lends this Hetu only its models."
	notShared  = "That model isn’t shared any more."
	notRunning = "The program for that model isn’t running on that computer. Open it there."
	notHere    = "That model isn’t on that computer."
	usedUp     = "That computer’s limit for this Hetu is reached for today."
)

var fixedWords = []string{onlyModels, notShared, notRunning, notHere, usedUp}

// queue is the jobs from other Hetus that wait. Each Hetu has at most moreJobs in it, and they take turns.
type queue struct {
	mu   sync.Mutex
	jobs []*job
	last *client
	more chan struct{} // there is something in it
}

func (q *queue) add(j *job) {
	q.mu.Lock()
	q.jobs = append(slices.DeleteFunc(q.jobs, func(x *job) bool { return x.ctx.Err() != nil }), j)
	q.mu.Unlock()
	select {
	case q.more <- struct{}{}:
	default:
	}
}

func (q *queue) next() *job {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.jobs = slices.DeleteFunc(q.jobs, func(x *job) bool { return x.ctx.Err() != nil })
	if len(q.jobs) == 0 {
		return nil
	}
	i := max(0, slices.IndexFunc(q.jobs, func(x *job) bool { return x.from != q.last }))
	j := q.jobs[i]
	q.jobs, q.last = slices.Delete(q.jobs, i, i+1), j.from
	return j
}

// ---------- the commands ----------

// setOther is what someone here lets one of them have.
func setOther(ctx context.Context, s Settings, args []string) error {
	all, err := loadMore()
	if err != nil {
		return err
	}
	if len(args) == 0 {
		if len(all) == 0 {
			show("This computer is paired with one Hetu at most. To add another, press Add a computer in its Settings, and give the code with its address:\n  %s pair <code> --at <address>", me())
		}
		for _, m := range all {
			on := ""
			if m.Off {
				on = ", switched off"
			}
			if m.Gone {
				on = ", removed in its Settings: pair again, or forget it"
			}
			show("%s (%d of %d answers today%s)", m.Hetu, m.used(), m.Daily, on)
			for _, x := range m.Shared {
				show("  [shared] %s", x.Model)
			}
			if at := host(m.Hetu); len(m.Shared) == 0 {
				show("  gets no models yet. To let it use one:\n    %s other %s share <model>", me(), at)
			}
		}
		return nil
	}
	at, err := hetuAddress(args[0])
	if err != nil {
		return err
	}
	what, with := "", ""
	if len(args) > 1 {
		what, with = args[1], strings.Join(args[2:], " ")
	}
	switch what {
	case "on", "off":
		return alterOne(at, func(m *Another) error { m.Off = what == "off"; return nil })
	case "daily":
		n, err := aDay(args[2:], "answers")
		if err != nil {
			return err
		}
		return alterOne(at, func(m *Another) error { m.Daily = n; return nil })
	case "unshare":
		return alterOne(at, func(m *Another) error {
			had := len(m.Shared)
			m.Shared = slices.DeleteFunc(m.Shared, func(x Shared) bool { return x.Model == with || x.Model == with+":latest" })
			if len(m.Shared) == had {
				return fmt.Errorf("%s isn’t shared with %s.", with, host(at))
			}
			return nil
		})
	case "share":
		found, err := onThisComputer(ctx, s, with)
		if err != nil {
			return err
		}
		return alterOne(at, func(m *Another) error {
			m.Shared = withModels(m.Shared, found)
			show("%s may use %s, %d answers a day at most. Anyone who can use AI cards there can use it.", host(at), found[0].Name, m.Daily)
			return nil
		})
	}
	return errors.New("Say what to change: share <model>, unshare <model>, daily <number>, on or off.")
}

// onThisComputer finds the models of that name that write and that run here.
func onThisComputer(ctx context.Context, s Settings, name string) ([]Model, error) {
	found := []Model{}
	for _, p := range everywhere(ctx, s) {
		for _, m := range p.models {
			if m.Name == name || m.Name == name+":latest" {
				found = append(found, m)
			}
		}
	}
	if len(found) == 0 {
		return nil, fmt.Errorf("There’s no model called %s here. \"models\" lists them.", name)
	}
	if found = slices.DeleteFunc(found, func(m Model) bool { return !lends(m) }); len(found) == 0 {
		return nil, errors.New("Only models that write and that run on this computer can be used there.")
	}
	return found, nil
}

func withModels(all []Shared, found []Model) []Shared {
	for _, x := range found {
		if !slices.ContainsFunc(all, func(y Shared) bool { return y.Place == x.Place && y.Model == x.Name }) {
			all = append(all, Shared{idFor(x.Name, all), x.Place, x.Name, x.Sees, ""})
		}
	}
	return all
}

// pick is a model that can be ticked in a list like these.
type pick struct {
	Model string `json:"model"`
	On    bool   `json:"on"`
}

func picksOf(shared []Shared, there []at) []pick {
	picks, listed := []pick{}, map[string]bool{}
	add := func(name string, on bool) {
		if !listed[name] {
			listed[name] = true
			picks = append(picks, pick{plain(name), on})
		}
	}
	for _, x := range shared {
		add(x.Model, true)
	}
	for _, p := range there {
		for _, x := range p.models {
			if lends(x) {
				add(x.Name, false)
			}
		}
	}
	slices.SortFunc(picks, func(a, b pick) int { return strings.Compare(a.Model, b.Model) })
	return picks
}

// othersForFront is what a menu needs of them. It holds no token.
func othersForFront(all []Another, there []at) []map[string]any {
	rows := []map[string]any{}
	for _, m := range all {
		rows = append(rows, map[string]any{"host": host(m.Hetu), "address": m.Hetu, "on": !m.Off, "gone": m.Gone, "used": m.used(), "daily": m.Daily, "models": picksOf(m.Shared, there)})
	}
	return rows
}
