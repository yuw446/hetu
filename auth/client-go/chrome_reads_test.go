package main

import (
	"bytes"
	"encoding/base64"
	"image/color"
	"image/jpeg"
	"strings"
	"testing"
	"time"
)

type gotRead struct {
	host, text, why string
	picture         []byte
	over            bool
}

func (h *heard) readAs(n int) (g gotRead) {
	h.mu.Lock()
	defer h.mu.Unlock()
	pic := ""
	for _, e := range h.events {
		if e.N != n {
			continue
		}
		if e.Kind == "pictured" {
			pic += e.Text
		}
		if e.Kind == "read" {
			g.host, g.text, g.why, g.over = e.Host, g.text+e.Text, e.Why, !e.On
		}
	}
	g.picture, _ = base64.StdEncoding.DecodeString(pic)
	return
}

func grey(t *testing.T, pic []byte, x, y int) bool {
	t.Helper()
	m, err := jpeg.Decode(bytes.NewReader(pic))
	if err != nil {
		t.Fatal(err)
	}
	c := color.GrayModel.Convert(m.At(x, y)).(color.Gray).Y
	return c > 118 && c < 138
}

func TestReads(t *testing.T) {
	may := true
	was := mayRead
	mayRead = func() bool { return may }
	t.Cleanup(func() { mayRead = was })
	o := openBrowser(t, map[string]string{
		"/plain": `<h1>Lantern</h1><p>One <b>two</b></p><p style="display:none">gone</p><p style="visibility:hidden">unseen</p><p style="opacity:.02">faint</p><p style="color:transparent">clear</p>
			<p style="font-size:1px">tiny</p><p style="position:absolute;left:-900px">aside</p><p style="position:absolute;top:900px">below</p><div style="height:20px;overflow:hidden">cut<br><br><br>cutoff</div>
			<a href="https://x.example/secret-link" title="tip">link</a><img alt="alternative">`,
		"/under":  `<p style="position:absolute;top:50px;margin:0">under</p><div style="position:absolute;top:0;left:0;width:600px;height:200px;background:#fff">over</div>`,
		"/fields": `<p>Name</p><input style="position:absolute;left:100px;top:100px;width:200px;height:60px" value="typed"><div contenteditable style="position:absolute;left:100px;top:200px;width:200px;height:60px">draft</div><iframe srcdoc="framed" style="position:absolute;left:350px;top:100px;width:100px;height:60px"></iframe>`,
		"/pass":   `<p>Sign in</p><input type=password>`,
		"/hidden": `<p>Sign in</p><div style="display:none"><input type=password></div>`,
		"/code":   `<p>Code</p><input autocomplete="section-a one-time-code">`,
		"/closed": `<p>Closed</p><div id=a></div><script>a.attachShadow({mode:'closed'}).innerHTML='<input type=password>'</script>`,
		"/secret": `<p>Closed</p><div id=a></div><script>a.attachShadow({mode:'closed'}).innerHTML='<input value=typed>'</script>`,
		"/open":   `<div id=a></div><script>a.attachShadow({mode:'open'}).innerHTML='<p>Shadow</p>'</script>`,
		"/moves":  `<p>Moving</p><input id=i style="position:absolute;left:0"><script>let x=0;setInterval(()=>{i.style.left=(x=(x+7)%300)+'px'},1)</script>`,
		"/ask":    `<p>Asks</p><script>setTimeout(()=>confirm('Sure?'),300)</script>`,
		"/liar":   `<p>True</p><script>Range.prototype.getClientRects=()=>[];JSON.stringify=()=>'lies'</script>`,
		"/long":   `<div style="font:4px/4px monospace">` + strings.Repeat("&lt;月 ", 20_000) + `</div>`,
	}, nil)
	n := 0
	read := func() gotRead {
		t.Helper()
		n++
		o.say(`{"type":"input","event":{"type":"read","n":%d}}`, n)
		o.until("an answer", func() bool { return o.readAs(n).over })
		return o.readAs(n)
	}
	let := func(at string) {
		o.say(`{"type":"input","event":{"type":"let","at":%q}}`, at)
		time.Sleep(100 * time.Millisecond)
	}
	const here = "https://one.example"

	o.open("/plain")
	if g := read(); g.why != "off" || g.text != "" || len(g.picture) > 0 {
		t.Errorf("read without a yes: %+v", g)
	}
	let("https://other.example")
	if g := read(); g.why != "off" {
		t.Errorf("another site's yes counted: %+v", g)
	}
	let(here)
	g := read()
	for _, w := range []string{"Lantern", "One two", "link", "cut"} {
		if !strings.Contains(g.text, w) {
			t.Errorf("%q isn't in %q", w, g.text)
		}
	}
	for _, w := range []string{"gone", "unseen", "faint", "clear", "tiny", "aside", "below", "cutoff", "secret-link", "tip", "alternative"} {
		if strings.Contains(g.text, w) {
			t.Errorf("%q is in %q", w, g.text)
		}
	}
	if g.host != "one.example" || len(g.picture) == 0 {
		t.Errorf("%q %d", g.host, len(g.picture))
	}
	o.open("/under")
	if g := read(); g.text != "over" {
		t.Errorf("%q", g.text)
	}
	o.open("/fields")
	time.Sleep(200 * time.Millisecond)
	g = read()
	if g.text != "Name" || len(g.picture) == 0 {
		t.Fatalf("%q %q %d", g.text, g.why, len(g.picture))
	}
	for _, p := range [][2]int{{110, 130}, {200, 130}, {110, 230}, {400, 130}} {
		if !grey(t, g.picture, p[0], p[1]) {
			t.Errorf("not covered at %v", p)
		}
	}
	if grey(t, g.picture, 500, 350) {
		t.Error("all of it is covered")
	}
	for _, p := range []string{"/pass", "/hidden", "/code", "/closed"} {
		o.open(p)
		if g := read(); g.why != "secret" || g.text != "" || len(g.picture) > 0 {
			t.Errorf("%s: %+v", p, g)
		}
	}
	for p, want := range map[string]string{"/secret": "Closed", "/moves": "Moving"} { // the cover isn't sure
		o.open(p)
		if g := read(); g.text != want || len(g.picture) > 0 {
			t.Errorf("%s: %q %q %d", p, g.text, g.why, len(g.picture))
		}
	}
	for p, want := range map[string]string{"/open": "Shadow", "/liar": "True"} {
		o.open(p)
		if g := read(); g.text != want {
			t.Errorf("%s: %q %q", p, g.text, g.why)
		}
	}
	o.open("/long")
	if g := read(); len([]rune(g.text)) != mostTaken || g.why != "cut" {
		t.Error(len([]rune(g.text)), g.why)
	}
	o.open("/ask")
	o.until("the question", func() bool { return o.asked("confirm") > 0 })
	if g := read(); g.why != "off" {
		t.Errorf("read during a question: %+v", g)
	}
	o.answer(o.asked("confirm"), `,"yes":true`)

	o.open("/plain")
	may = false
	if g := read(); g.why != "off" {
		t.Errorf("read while it's off here: %+v", g)
	}
	may = true
	if g := read(); g.why != "" {
		t.Errorf("%+v", g)
	}
	let("")
	if g := read(); g.why != "off" {
		t.Errorf("read after it was ended: %+v", g)
	}
}

func TestReadingEnds(t *testing.T) {
	was := mayRead
	mayRead = func() bool { return true }
	t.Cleanup(func() { mayRead = was })
	c := &chrome{}
	c.arrived("https://one.example/a")
	c.letRead("https://one.example")
	c.arrived("https://one.example:443/b#c")
	if c.readableNow() != "https://one.example" {
		t.Error("it ended on its own site")
	}
	c.readUntil = time.Now().Add(-time.Second)
	if c.readableNow() != "" {
		t.Error("it went on after its hour")
	}
	for _, to := range []string{"https://two.example/", "http://one.example/", "https://one.example:8443/", "https://sub.one.example/", "about:blank", "chrome-error://x"} {
		c.arrived("https://one.example/a")
		c.letRead("https://one.example")
		c.arrived(to)
		c.arrived("https://one.example/a")
		if c.readableNow() != "" {
			t.Errorf("%s didn't end it", to)
		}
	}
	if (Settings{Browser: true, BrowserReads: true}).reads() || !(Settings{Browser: true, BrowserReads: true, May: []string{"read"}}).reads() {
		t.Error("the ability")
	}
}
