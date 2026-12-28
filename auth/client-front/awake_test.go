package front

import (
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

const awakeAsked = "Keep this PC awake for Hetu?"

// settle does what the app gave to the main goroutine, until the service was told what ends with last. Without one, until nothing comes for a moment.
func settle(t *testing.T, a *App, u *fakeUI, last string) {
	t.Helper()
	for end := time.After(20 * time.Second); ; {
		quiet := time.After(300 * time.Millisecond)
		select {
		case f := <-u.work:
			f()
		case <-quiet:
			if strings.HasSuffix(toldTo(a), last) {
				return
			}
		case <-end:
			t.Fatalf("told %q, and not %q. Asked %v", toldTo(a), last, u.asked)
		}
	}
}

// toldFile is where this app's service writes down what it was told.
func toldFile(a *App) string {
	c := a.Service.command()
	return strings.TrimPrefix(c.Env[len(c.Env)-1], toldAt+"=")
}

func toldTo(a *App) string {
	b, _ := os.ReadFile(toldFile(a))
	return string(b)
}

func TestAwakeIsOfferedOnce(t *testing.T) {
	for _, yes := range []bool{true, false} {
		a, u, _ := anApp(t)
		a.Service.list.Awake = &Awake{}
		u.yes = yes
		a.Draw()
		settle(t, a, u, "")
		if len(u.asked) != 0 {
			t.Error("it came by itself:", u.asked)
		}
		answer := map[bool]string{true: "awake on\n", false: "awake off\n"}[yes]
		a.Do("settings")
		settle(t, a, u, answer)
		a.Do("settings") // the service in this test forgets the answer, and the app doesn't
		settle(t, a, u, answer)
		if !slices.Equal(u.asked, []string{awakeAsked}) {
			t.Error("asked", u.asked)
		}
		if toldTo(a) != answer {
			t.Errorf("told %q, not %q", toldTo(a), answer)
		}
	}
}

func TestAwakeIsOfferedWhenWorkBegins(t *testing.T) {
	a, u, _ := anApp(t)
	idle := List{Paired: true, Awake: &Awake{}, Models: []Model{{Place: "Ollama", Model: "gemma", On: true}}}
	a.Service.list = idle
	a.Draw()
	a.Do("settings")
	settle(t, a, u, "")
	if len(u.asked) != 0 {
		t.Error("asked while Hetu uses nothing here:", u.asked)
	}
	// What the service lists after the press: one that is shared, and nobody asked yet.
	_ = os.WriteFile(toldFile(a)+".list", []byte(`{"paired":true,"awake":{},"models":[{"place":"Ollama","model":"gemma","on":true,"shared":true}]}`), 0o600)
	a.FromPage(a.page.N, "share gemma", -1)
	settle(t, a, u, "awake on\n")
	if !slices.Equal(u.asked, []string{awakeAsked}) {
		t.Error("asked", u.asked)
	}
}

func TestAwakeIsntOffered(t *testing.T) {
	for name, set := range map[string]*Awake{"answered": {Asked: true}, "not on this system": nil} {
		a, u, _ := anApp(t)
		a.Service.list.Awake = set
		a.Do("settings")
		settle(t, a, u, "")
		if len(u.asked) != 0 {
			t.Errorf("%s: asked %v", name, u.asked)
		}
	}
}
