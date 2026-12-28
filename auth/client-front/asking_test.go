package front

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"regexp"
	"strings"
	"testing"
	"time"
)

func TestAsking(t *testing.T) {
	now := time.Now()
	later := func(d time.Duration) time.Time { now = now.Add(d); return now }
	begin := func() (*Asking, func(string) Heard) {
		a := NewAsking(Ask{Title: "</script>?", No: "No", Yes: []Yes{{Title: "Do It"}, {Title: "Always"}}, Link: "https://a.example/?card=b"})
		return a, func(more string) Heard { return a.Hear(fmt.Sprintf(`{"key":%q,%s}`, a.key, more), now) }
	}
	a, say := begin()
	if s := a.Script(); strings.Contains(s, "</script") || strings.Contains(s, "a.example") || !strings.Contains(s, a.key) {
		t.Errorf("the page gets %s", s)
	}
	if !a.Hear(`{"key":"","do":"ready"}`, now).Ready {
		t.Error("ready wasn’t heard")
	}
	a.Front(true, now)
	later(5 * time.Second)
	if say(`"do":"answer","at":1`).Done {
		t.Error("a yes counted before the question was seen")
	}
	if h := say(`"do":"shown","high":431.5`); h.High != 431 {
		t.Errorf("%+v", h)
	}
	if a.Hear(`{"key":"","do":"ready"}`, now).Ready {
		t.Error("a page that began anew got the question again")
	}
	later(5 * time.Second)
	if a.Tick(now) != "" || say(`"do":"answer","at":1`).Done {
		t.Error("a yes counted before the end of the text was seen")
	}
	if say(`"do":"read"`); a.read {
		t.Error("it was read before it was drawn")
	}
	if !a.Blank(now) {
		t.Error("an empty window goes on asking")
	}
	say(`"do":"drawn"`)
	if a.Blank(now) {
		t.Error("a drawn page counts as empty")
	}
	say(`"do":"read"`)
	a.Again(now)
	if later(900 * time.Millisecond); !a.Early(now) {
		t.Error("a key counted within a second")
	}
	if a.Tick(now) != "" || say(`"do":"answer","at":2`).Done {
		t.Error("a yes counted within a second")
	}
	later(200 * time.Millisecond)
	if a.Tick(now) != "hetu.let(true)" || a.Tick(now) != "" {
		t.Error("the yes didn’t come alive once")
	}
	if a.Early(now) {
		t.Error("a key doesn’t count after a second")
	}
	a.Front(false, now) // something else came in front
	if a.Tick(now) != "hetu.let(false)" || say(`"do":"answer","at":1`).Done {
		t.Error("a yes counted from behind")
	}
	a.Front(true, later(time.Hour))
	if say(`"do":"answer","at":1`).Done {
		t.Error("a yes counted as soon as it was back in front")
	}
	later(Dead)
	a.Front(true, now) // said again, which changes nothing
	for _, bad := range []string{`"do":"answer","at":3`, `"do":"answer","at":-1`, `"do":"yes"`, `"do":1`} {
		if say(bad).Done {
			t.Errorf("%s counted", bad)
		}
	}
	if a.Hear(`{"key":"x","do":"answer","at":1}`, now).Done || a.Hear(`{"do":"answer","at":0}`, now).Done {
		t.Error("an answer without the question’s word counted")
	}
	if h := say(`"do":"link"`); !h.Link || h.Done {
		t.Errorf("the link: %+v", h)
	}
	if h := say(`"do":"answer","at":2`); !h.Done || h.Answer != 2 {
		t.Errorf("%+v", h)
	}
	if say(`"do":"answer","at":0`).Done {
		t.Error("a second answer counted")
	}
	if _, say = begin(); !say(`"do":"answer","at":0`).Done {
		t.Error("a no has to wait")
	}
}

func TestAskPages(t *testing.T) {
	for _, no := range []string{"/*page", "/*icons*/", "http-equiv=\"refresh", "innerHTML", "eval("} {
		if strings.Contains(AskHTML(), no) {
			t.Errorf("a question’s page has %q", no)
		}
	}
	if !strings.Contains(AskHTML(), "default-src 'none'") {
		t.Error("a question’s page has no rules")
	}
}

func TestWhoAsks(t *testing.T) {
	sys := System{Here: "this PC"}
	q := Question(State{By: "Research", Link: "https://a.example/?card=b", File: "a.stl", In: "Blender"}, sys)
	if q.Link == "" || q.Facts[0] != (Fact{"Asked by", "Research", "Open the Card", true}) {
		t.Errorf("%+v", q)
	}
	if q = Question(State{By: "Claude", Tool: "read"}, sys); q.Link != "" || q.Facts[0].Link != "" || q.Facts[0].Is != "Claude" {
		t.Errorf("%+v", q)
	}
	if q = Question(State{}, sys); q.Facts[0].Name == "Asked by" {
		t.Error("nobody is named, and it says so")
	}
}

// A page whose sums are wrong shows nothing at all, and only on a real screen.
func TestPagesMayRunTheirOwnScript(t *testing.T) {
	for name, html := range map[string]string{"settings": HTML(), "ask": AskHTML(), "with spaces": whole("<meta charset=\"utf-8\" /><style>\n  /*page.css*/\n</style><script>\n  /*page.js*/\n</script>", "a{}", "b()")} {
		for _, tag := range []string{"style", "script"} {
			parts := regexp.MustCompile(`(?s)<`+tag+`>(.*?)</`+tag+`>`).FindAllStringSubmatch(html, -1)
			if len(parts) != 1 || strings.TrimSpace(parts[0][1]) == "" {
				t.Fatalf("%s: %d of <%s>, or an empty one", name, len(parts), tag)
			}
			sum := sha256.Sum256([]byte(parts[0][1]))
			if want := tag + "-src 'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'"; !strings.Contains(html, want) {
				t.Errorf("%s: its <%s> isn't let through", name, tag)
			}
		}
	}
}
