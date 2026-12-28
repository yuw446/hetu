package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// taker is a Hetu that takes changes back, and what it was sent.
type taker struct {
	*pretend
	mu   sync.Mutex
	got  []string // "PUT one {…}"
	says int
	to   map[string]int // what it says about one, such as "PUT one", when that's something else
	in   func()         // called while one is on its way
}

func takesBack(t *testing.T) (*taker, string) {
	k := &taker{pretend: hetu(t), says: 200}
	k.list, k.boards = `{"boards":[{"id":"one","stamp":"1"},{"id":"two","stamp":"1"}]}`, map[string]string{"one": `{}`, "two": `{}`}
	k.pretend.back = func(method, id string, body []byte) int {
		if len(body) > 0 {
			z, err := gzip.NewReader(bytes.NewReader(body))
			if err != nil {
				t.Error("what is sent is packed")
				return 400
			}
			body, _ = io.ReadAll(z)
		}
		k.mu.Lock()
		k.got = append(k.got, strings.TrimSpace(method+" "+id+" "+string(body)))
		in, says := k.in, k.says
		if other := k.to[method+" "+id]; other != 0 {
			says = other
		}
		k.mu.Unlock()
		if in != nil {
			in()
		}
		return says
	}
	home := run(t, Settings{Hetu: k.URL, Name: "Mac", Token: "t", Boards: true})
	until(t, "the copies are here", func() bool { return keptBoards() == 2 })
	return k, home
}

func (k *taker) sent(what string) (n int) {
	k.mu.Lock()
	defer k.mu.Unlock()
	for _, x := range k.got {
		if strings.HasPrefix(x, what) {
			n++
		}
	}
	return n
}

// again has the client look, and waits until it has looked twice, so that anything it was going to send is sent.
func (k *taker) again(t *testing.T) {
	t.Helper()
	for range 2 {
		was := k.asked("/desk/client/boards")
		k.down <- `{"type":"boards"}`
		until(t, "it looks again", func() bool { return k.asked("/desk/client/boards") > was })
	}
}

func leaveBack(t *testing.T, home, id, text string) {
	t.Helper()
	dir := filepath.Join(home, "back")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := write(filepath.Join(dir, id+".json"), []byte(text)); err != nil {
		t.Fatal(err)
	}
}

func TestChangesGoBackOnce(t *testing.T) {
	k, home := takesBack(t)
	k.again(t)
	if k.sent("") != 0 {
		t.Error("nothing was changed, so nothing is sent")
	}
	leaveBack(t, home, "one", `{"a":1}`)
	leaveBack(t, home, "two", `{"b":1}`)
	leaveBack(t, home, "three", `{"c":1}`) // not kept
	if unsent() != 3 {
		t.Errorf("%d are only here", unsent())
	}
	k.down <- `{"type":"boards"}`
	until(t, "both are sent, one after the other", func() bool { return k.sent(`PUT one {"a":1}`) == 1 && k.sent(`PUT two {"b":1}`) == 1 })
	k.again(t)
	if k.sent("PUT") != 2 {
		t.Errorf("each goes once, and only what is kept here: %v", k.got)
	}
	leaveBack(t, home, "one", `{"a":2}`)
	k.down <- `{"type":"boards"}`
	until(t, "a new one is sent", func() bool { return k.sent(`PUT one {"a":2}`) == 1 })
	if err := os.Remove(filepath.Join(home, "back", "one.json")); err != nil {
		t.Fatal(err)
	}
	k.down <- `{"type":"boards"}`
	until(t, "Hetu hears that it was dropped", func() bool { return k.sent("DELETE one") == 1 })
	k.again(t)
	if k.sent("DELETE") != 1 {
		t.Error("and hears it once")
	}
	// A board that only left the list was not dropped.
	k.set(`{"boards":[{"id":"one","stamp":"1"}]}`, map[string]string{"one": `{}`})
	k.again(t)
	if k.sent("DELETE two") != 0 {
		t.Error("a board that isn’t kept any more says nothing about its changes")
	}
}

func TestChangesThatHetuRefuses(t *testing.T) {
	k, home := takesBack(t)
	k.says = 413
	leaveBack(t, home, "one", `{"a":1}`)
	k.down <- `{"type":"boards"}`
	until(t, "it was tried", func() bool { return k.sent("PUT one") == 1 })
	k.again(t)
	if k.sent("PUT one") != 1 {
		t.Error("the same file isn’t sent again")
	}
	k.mu.Lock()
	k.says = 503
	k.mu.Unlock()
	leaveBack(t, home, "one", `{"a":2}`)
	k.again(t)
	until(t, "one that Hetu couldn’t take just now is", func() bool { return k.sent(`PUT one {"a":2}`) >= 2 })
	if unsent() != 1 {
		t.Error("and it’s still only here")
	}
}

func (k *taker) say(to map[string]int) {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.to = to
}

func TestNotesOfTheRestStay(t *testing.T) {
	k, home := takesBack(t)
	k.set(`{"boards":[{"id":"one","stamp":"1"},{"id":"two","stamp":"1"},{"id":"six","stamp":"1"}]}`, map[string]string{"one": `{}`, "two": `{}`, "six": `{}`})
	for _, id := range []string{"one", "two", "six"} {
		leaveBack(t, home, id, `{"a":1}`)
	}
	k.down <- `{"type":"boards"}`
	until(t, "all three are sent", func() bool { return unsent() == 0 })
	leaveBack(t, home, "one", `{"a":2}`)
	leaveBack(t, home, "two", `{"a":2}`)
	if err := os.Remove(filepath.Join(home, "back", "six.json")); err != nil {
		t.Fatal(err)
	}
	k.down <- `{"type":"boards"}`
	until(t, "the two new ones go, and that the third was dropped", func() bool {
		return k.sent(`PUT one {"a":2}`) == 1 && k.sent(`PUT two {"a":2}`) == 1 && k.sent("DELETE six") == 1
	})
	k.again(t)
	if k.sent("PUT six") != 1 || k.sent("") != 6 {
		t.Errorf("nothing goes twice: %v", k.got)
	}
}

func TestOneDoesNotHoldUpTheRest(t *testing.T) {
	k, home := takesBack(t)
	k.say(map[string]int{"PUT one": 503})
	leaveBack(t, home, "one", `{"a":1}`)
	leaveBack(t, home, "two", `{"b":1}`)
	k.down <- `{"type":"boards"}`
	until(t, "the second goes", func() bool { return k.sent("PUT two") == 1 })
	k.say(nil)
	k.down <- `{"type":"boards"}`
	until(t, "and the first at a later look", func() bool { return unsent() == 0 })
}

func TestDroppedOnesThatHetuRefuses(t *testing.T) {
	k, home := takesBack(t)
	leaveBack(t, home, "one", `{"a":1}`)
	leaveBack(t, home, "two", `{"b":1}`)
	k.down <- `{"type":"boards"}`
	until(t, "Hetu has both", func() bool { return unsent() == 0 })
	k.say(map[string]int{"DELETE one": 400, "DELETE two": 503})
	for _, id := range []string{"one", "two"} {
		if err := os.Remove(filepath.Join(home, "back", id+".json")); err != nil {
			t.Fatal(err)
		}
	}
	k.again(t)
	k.again(t)
	if one, two := k.sent("DELETE one"), k.sent("DELETE two"); one != 1 || two < 2 {
		t.Errorf("a no for good is heard once (%d), another is asked again (%d)", one, two)
	}
}

func TestRemovedWhileSayingItWasDropped(t *testing.T) {
	k, home := takesBack(t)
	leaveBack(t, home, "one", `{"a":1}`)
	k.down <- `{"type":"boards"}`
	until(t, "Hetu has it", func() bool { return unsent() == 0 })
	k.say(map[string]int{"DELETE one": 401})
	if err := os.Remove(filepath.Join(home, "back", "one.json")); err != nil {
		t.Fatal(err)
	}
	s, err := load()
	if err != nil {
		t.Fatal(err)
	}
	c := &client{to: s, log: t.Logf}
	c.ctx, c.end = context.WithCancelCause(context.Background())
	c.handIn([]struct{ ID, Stamp string }{{"one", "1"}})
	if !errors.Is(context.Cause(c.ctx), errRemoved) {
		t.Error("the line ends, as with anything else a removed computer asks")
	}
}

func TestChangedWhileSending(t *testing.T) {
	k, home := takesBack(t)
	leaveBack(t, home, "one", `{"a":1}`)
	var once sync.Once
	k.in = func() { once.Do(func() { leaveBack(t, home, "one", `{"a":2}`) }) }
	k.again(t)
	until(t, "the newer file goes too", func() bool { return k.sent(`PUT one {"a":2}`) == 1 })
}

func TestSwitchedOffWhileSending(t *testing.T) {
	k, home := takesBack(t)
	s, err := load()
	if err != nil {
		t.Fatal(err)
	}
	k.in = func() {
		s.Boards = false
		if err := save(s); err != nil {
			t.Error(err)
		}
	}
	leaveBack(t, home, "one", `{"a":1}`)
	k.down <- `{"type":"boards"}`
	until(t, "it was on its way", func() bool { return k.sent("PUT one") == 1 })
	until(t, "everything here goes", func() bool { _, err := os.Stat(home); return os.IsNotExist(err) })
	time.Sleep(200 * time.Millisecond)
	if _, err := os.Stat(home); !os.IsNotExist(err) {
		t.Error("and nothing is written there again")
	}
}

func TestStartedAgainSendsNothingTwice(t *testing.T) {
	k, home := takesBack(t)
	leaveBack(t, home, "one", `{"a":1}`)
	k.down <- `{"type":"boards"}`
	until(t, "Hetu has it", func() bool { return unsent() == 0 })
	b, err := os.ReadFile(filepath.Join(home, "back.json"))
	notes := map[string]handedIn{}
	if err != nil || json.Unmarshal(b, &notes) != nil || !notes["one"].Took {
		t.Fatalf("what was sent is kept: %s", b)
	}
	if err := os.Symlink(filepath.Join(home, "stamps.json"), filepath.Join(home, "back", "two.json")); err == nil {
		k.again(t)
		if k.sent("PUT two") != 0 {
			t.Error("only a file of its own is sent")
		}
	}
}
