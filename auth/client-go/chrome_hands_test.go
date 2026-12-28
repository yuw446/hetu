package main

import (
	"strings"
	"testing"
	"time"
)

func (h *heard) copiedAs(n int) (text string, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, e := range h.events {
		if e.Kind == "copied" && e.N == n {
			text, ok = e.Text, true
		}
	}
	return
}

func TestHands(t *testing.T) {
	o := openBrowser(t, map[string]string{
		"/rest":  `<div class=b onmouseenter="fetch('/rested')">x</div>`,
		"/right": `<div class=b onclick="fetch('/left')" oncontextmenu="fetch('/right-one')">x</div>`,
		"/words": `<p>One<br>two</p>`,
		"/field": `<input class=b value="Lantern no. 3">`,
		"/pass":  `<input class=b type=password value="secret">`,
		"/code":  "<pre>if a:\n\tb\u202e</pre>",
		"/shown": `<input class=b autocomplete=current-password value="secret">`,
		"/long":  `<p>` + strings.Repeat("月", 30_000) + `</p>`,
		"/liar":  `<p>One</p><script>window.getSelection = () => 'lies'; String = () => 'lies'</script>`,
	}, nil)
	n := 0
	copies := func(path string) string {
		o.open(path)
		if path == "/field" || path == "/pass" || path == "/shown" {
			o.press(100, 100)
			time.Sleep(150 * time.Millisecond)
		}
		o.say(`{"type":"input","event":{"type":"all"}}`)
		time.Sleep(150 * time.Millisecond)
		n++
		o.say(`{"type":"input","event":{"type":"copy","n":%d}}`, n)
		o.until("an answer to the copy on "+path, func() bool { _, ok := o.copiedAs(n); return ok })
		text, _ := o.copiedAs(n)
		return text
	}
	o.open("/rest")
	o.say(`{"type":"input","event":{"type":"move","x":100,"y":100}}`)
	o.until("the page hears where the mouse rests", func() bool { return o.hit("GET /rested") })
	o.open("/right")
	o.say(`{"type":"input","event":{"type":"right","x":100,"y":100}}`)
	o.until("the right button", func() bool { return o.hit("GET /right-one") })
	time.Sleep(200 * time.Millisecond)
	if o.hit("GET /left") {
		t.Error("the right button pressed the left one")
	}
	for path, want := range map[string]string{"/words": "One\ntwo", "/code": "if a:\n\tb", "/field": "Lantern no. 3", "/pass": "", "/shown": "", "/liar": "One"} {
		if got := strings.TrimSpace(copies(path)); got != want {
			t.Errorf("%s: %q", path, got)
		}
	}
	if got := copies("/long"); len([]rune(got)) != mostCopied {
		t.Error(len([]rune(got)))
	}
}

func (h *heard) takenAs(n int) (text, host, why string, pieces int, over bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, e := range h.events {
		if e.Kind == "taken" && e.N == n {
			text, host, why, pieces, over = text+e.Text, e.Host, e.Why, pieces+1, !e.On
		}
	}
	return
}

func TestTake(t *testing.T) {
	long := strings.Repeat("月", 25_000)
	o := openBrowser(t, map[string]string{
		"/plain":  `<p>One</p><p style="display:none">hidden</p><input value="typed"><input type=password value="secret">`,
		"/main":   `<nav>Menu</nav><main>` + strings.Repeat("A lantern. ", 60) + `</main>`,
		"/two":    `<nav>Menu</nav><article>First</article><article>Second</article>`,
		"/long":   `<p>` + long + `</p>`,
		"/angles": `<p>` + strings.Repeat("&lt;", 15_000) + `</p>`,
	}, nil)
	n := 0
	take := func(path string) (string, string, int) {
		o.open(path)
		n++
		o.say(`{"type":"input","event":{"type":"take","n":%d}}`, n)
		o.until("the words of "+path, func() bool { _, _, _, _, over := o.takenAs(n); return over })
		text, host, why, pieces, _ := o.takenAs(n)
		if host == "" || strings.Contains(host, "/") {
			t.Errorf("%s: from %q", path, host)
		}
		return text, why, pieces
	}
	if text, why, _ := take("/plain"); strings.TrimSpace(text) != "One" || why != "" {
		t.Errorf("%q %q", text, why)
	}
	if text, _, _ := take("/main"); !strings.HasPrefix(text, "A lantern.") || strings.Contains(text, "Menu") {
		t.Errorf("%.80q", text)
	}
	if text, _, _ := take("/two"); !strings.Contains(text, "First") || !strings.Contains(text, "Second") {
		t.Errorf("%q", text)
	}
	if text, why, pieces := take("/long"); len([]rune(text)) != mostTaken || why != "cut" || pieces < 2 {
		t.Error(len([]rune(text)), why, pieces)
	}
	if text, _, pieces := take("/angles"); len(text) != 15_000 || pieces < 2 {
		t.Error(len(text), pieces)
	}
}
