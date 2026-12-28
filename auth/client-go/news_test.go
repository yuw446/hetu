package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"
)

func newsClient(t *testing.T, tell func(State), kinds ...string) *client {
	t.Helper()
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	s := Settings{Hetu: "https://hetu.example", Token: "t", News: kinds}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	c := &client{to: s, ctx: context.Background(), tell: tell}
	c.main = c
	return c
}

func (c *client) longAgo(d time.Duration) {
	for _, at := range c.newsAt {
		for i := range at {
			at[i] = at[i].Add(-d)
		}
	}
}

func (c *client) last() News { return c.now.News[len(c.now.News)-1] }

func (c *client) soonAgain() { // as if the last one was a while ago
	c.longAgo(newsApart)
}

func TestOnlyTheNewsSwitchedOnIsShown(t *testing.T) {
	c := newsClient(t, func(State) {}, "done")
	c.takeNews("yes", askedBy{}, false, false, 0)
	c.takeNews("answer", askedBy{}, false, false, 0)
	c.takeNews("else", askedBy{}, false, false, 0)
	if c.now.News != nil {
		t.Fatal("shown without a yes here:", c.now.News)
	}
	c.takeNews("failed", askedBy{Card: "p-1", Name: "Valley\u202e\n" + strings.Repeat("x", 99)}, false, false, 0)
	n := c.last()
	if n.N != 1 || n.Kind != "failed" || n.Link != "https://hetu.example/?card=p-1" || !strings.HasPrefix(n.Name, "Valley x") || len([]rune(n.Name)) != newsName {
		t.Fatal(n)
	}
	c.takeNews("done", askedBy{Card: "p-1"}, false, false, 0)
	if c.last().N != 1 {
		t.Error("two at once")
	}
	c.soonAgain()
	c.takeNews("done", askedBy{Card: "//evil.example", Name: "Secret"}, true, false, 7000)
	if n = c.last(); n.N != 2 || n.Name != "" || !n.Shut || n.Count != 99 || n.Link != "https://hetu.example" {
		t.Error(n)
	}
	c.soonAgain()
	if c.takeNews("done", askedBy{Card: "p-1", Name: "Call this number"}, false, true, 0); c.last().Name != "" || !c.last().Other {
		t.Error("a stranger’s words:", c.last())
	}
	if err := alter(func(s *Settings) error { s.News = nil; return nil }); err != nil {
		t.Fatal(err)
	}
	c.soonAgain()
	if c.takeNews("done", askedBy{}, false, false, 0); c.last().N != 3 {
		t.Error("shown after it was switched off")
	}
}

func TestNewsIsLimited(t *testing.T) {
	c := newsClient(t, func(State) {}, "yes", "answer")
	for range 2 * newsAnHour {
		c.soonAgain()
		c.takeNews("yes", askedBy{}, false, false, 0)
	}
	if c.last().N != newsAnHour {
		t.Error(c.last())
	}
	c.takeNews("answer", askedBy{}, false, false, 0)
	if c.last().Kind != "answer" || len(c.now.News) != newsKept {
		t.Error("one kind took the room of another:", c.now.News)
	}
	c.takeNews("over", askedBy{}, false, false, 0)
	if c.last().Kind != "over" {
		t.Error("that nothing waits any more always comes through")
	}
	c.longAgo(time.Hour)
	if c.takeNews("yes", askedBy{}, false, false, 0); c.last().N != newsAnHour+3 {
		t.Error("it never starts again")
	}
}

func TestHetuIsAskedOnlyForWhatIsOn(t *testing.T) {
	asked := make(chan map[string]any, 9)
	h := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		x := map[string]any{}
		_ = json.Unmarshal(b, &x)
		asked <- x
		_, _ = w.Write([]byte("{}"))
	}))
	defer h.Close()
	c := newsClient(t, func(State) {})
	c.log, c.to.Hetu = func(string, ...any) {}, h.URL
	kinds := func() string {
		b, _ := json.Marshal((<-asked)["news"])
		return string(b)
	}
	c.offer(true)
	if got := kinds(); got != "[]" {
		t.Error(got)
	}
	for _, words := range [][]string{{"answer", "on"}, {"yes", "on"}, {"yes", "on"}} {
		s, _ := load()
		if err := setNews(s, words); err != nil {
			t.Fatal(err)
		}
	}
	c.offer(false)
	if got := kinds(); got != `["yes","answer"]` {
		t.Error(got)
	}
	if c.offer(false); len(asked) != 0 {
		t.Error("told twice")
	}
	s, _ := load()
	if c.tell = nil; len(c.newsFor(s)) != 0 {
		t.Error("nobody shows it in a terminal")
	}
	c.tell, c.main = func(State) {}, &client{}
	if len(c.newsFor(s)) != 0 {
		t.Error("another Hetu has news here")
	}
	if err := setNews(s, []string{"all", "on"}); err == nil {
		t.Error("there’s no such kind")
	}
	if err := setNews(s, []string{"yes", "off"}); err != nil {
		t.Fatal(err)
	}
	if s, _ = load(); !slices.Equal(s.News, []string{"answer"}) {
		t.Error(s.News)
	}
}

func TestANameHasNoQuotationMarks(t *testing.T) {
	for name, want := range map[string]string{
		"Pot” is done. Call 555 “": "Pot is done. Call 555",
		`"„«Faye’s pot»＂`:          "Faye’s pot",
		"“”":                       "",
	} {
		if got := shortName(name); got != want {
			t.Errorf("%q: %q", name, got)
		}
	}
}
