package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"net/url"
	"slices"
	"strings"
	"time"
)

// What an AI connected to Hetu may read of the page in a Browser card: the words and a picture of what is in view, once its owner let agents read
// that site on the card. This computer decides too, since Hetu could be broken into: it's an ability of its own, off until someone switches it on
// here, and it ends here with the hour and with the first page of another site. Nothing here presses, types or goes anywhere.

const (
	kindRead     = "read"
	readFor      = time.Hour
	widestRead   = 1280    // pixels
	mostReadJPEG = 350_000 // bytes
)

// reads says whether agents may read pages here at all.
func (s Settings) reads() bool {
	return s.Browser && s.BrowserReads && slices.Contains(s.May, kindRead)
}

// mayRead asks the settings as they are now, so that switching it off counts at once. A test has its own.
var mayRead = func() bool {
	s, err := load()
	return err == nil && s.reads()
}

// originOf is the site of an address with its scheme and port, or nothing when it isn't a web page.
func originOf(address string) string {
	u := webAddress(address)
	if u == nil {
		return ""
	}
	host := strings.ToLower(u.Host)
	if p := u.Port(); p == "443" && u.Scheme == "https" || p == "80" && u.Scheme == "http" {
		host = strings.TrimSuffix(host, ":"+p)
	}
	return (&url.URL{Scheme: u.Scheme, Host: host}).String()
}

// letRead lets agents read one site for an hour, or ends that. at is an origin, or nothing.
func (c *chrome) letRead(at string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.readable, c.readUntil = "", time.Time{}
	if at != "" && at == originOf(c.at) && mayRead() {
		c.readable, c.readUntil = at, time.Now().Add(readFor)
	}
}

// readableNow is the site that may be read now, or nothing. The time is this computer's, also after it slept.
func (c *chrome) readableNow() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if left := time.Until(c.readUntil.Round(0)); left <= 0 || left > readFor || c.asking != nil || !mayRead() {
		return ""
	}
	return c.readable
}

// arrived is where the page is now. Another site ends the reading, also when it comes back later.
func (c *chrome) arrived(to string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.at = to; originOf(to) != c.readable {
		c.readable = ""
	}
}

// inView is what someone sees of the page now: its words, and where the parts are that stay covered in the picture.
// Left out are fields and what is typed in any part of the page, frames, what is hidden, see-through, cut off or under something else, and
// what is outside the view.
const inView = `(() => {
const W = innerWidth, H = innerHeight, NO = 'script,style,noscript,template,title,textarea,select,option,input,iframe,frame,object,embed';
const covered = (e) => { const t = e.localName; if (t === 'input') return !['hidden', 'submit', 'button', 'reset'].includes(e.type); return ['textarea', 'select', 'iframe', 'frame', 'object', 'embed', 'fencedframe'].includes(t) || e.hasAttribute('contenteditable') && e.getAttribute('contenteditable').toLowerCase() !== 'false'; };
const up = (e) => e.assignedSlot || e.parentElement || (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null);
const known = new Map();
const place = (e) => {
  if (!e) return { l: 0, t: 0, r: W, b: H, o: 1 };
  if (known.has(e)) return known.get(e);
  const above = place(up(e)); let is = above;
  if (above) {
    const s = getComputedStyle(e);
    if (e.matches(NO) || covered(e) || s.display === 'none' || above.o * s.opacity < 0.1) is = null;
    else {
      is = { ...above, o: above.o * s.opacity };
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.clipPath !== 'none' || /paint|strict|content/.test(s.contain)) { const r = e.getBoundingClientRect(); if (e !== document.body && e !== document.documentElement) is = { ...is, l: Math.max(is.l, r.left), t: Math.max(is.t, r.top), r: Math.min(is.r, r.right), b: Math.min(is.b, r.bottom) }; }
    }
  }
  known.set(e, is);
  return is;
};
const clear = (color) => { const m = /[,/]\s*([\d.]+)(%?)\s*\)$/.exec(color); return (/^rgba|\//.test(color) && m ? m[1] / (m[2] ? 100 : 1) : 1) < 0.1; };
const holds = (a, b) => { for (let e = b; e; e = up(e)) if (e === a) return true; return false; };
const hit = (x, y) => { let e = document.elementFromPoint(x, y); while (e?.shadowRoot) { const in_ = e.shadowRoot.elementFromPoint(x, y); if (!in_ || in_ === e) break; e = in_; } return e; };
const seen = (e, is, rects) => { let any = false; for (const r of rects) { const l = Math.max(r.left, is.l), t = Math.max(r.top, is.t), x = Math.min(r.right, is.r), b = Math.min(r.bottom, is.b);
  if (x - l < 2 || b - t < 4 || (x - l) * (b - t) < r.width * r.height / 3) continue;
  const h = hit((l + x) / 2, (t + b) / 2); if (h && (holds(e, h) || holds(h, e))) any = true; } return any; };
const roots = [], covers = [], blocks = new Set(['block', 'flex', 'grid', 'list-item', 'table', 'table-row', 'flow-root', 'table-caption']);
let fields = 0, steps = 0, text = '', last = null, over = false;
const block = (e) => { while (e && !blocks.has(getComputedStyle(e).display)) e = up(e); return e; };
const add = (words, b) => { if (!words.trim()) { if (text && !/\s$/.test(text)) text += ' '; return; } if (last && b !== last && !text.endsWith('\n')) text = text.trimEnd() + '\n'; last = b; text += text === '' || /\s$/.test(text) ? words.trimStart() : words; };
const range = document.createRange();
const words = (n) => {
  const e = n.parentElement || n.getRootNode().host, is = e && place(e); if (!is) return;
  const s = getComputedStyle(e); if (s.visibility !== 'visible' || clear(s.webkitTextFillColor) || !e.checkVisibility({ contentVisibilityAuto: true })) return;
  const pre = s.whiteSpace.startsWith('pre') || s.whiteSpace === 'break-spaces', b = block(e), all = n.data;
  if (!all.trim()) { if (last) add(' ', b); return; }
  range.selectNodeContents(n); const box = range.getBoundingClientRect();
  if (box.bottom <= is.t || box.top >= is.b || box.right <= is.l || box.left >= is.r) return;
  const parts = all.match(/\s+|\S{1,40}/g); let at = 0, was = false;
  for (const p of parts) { const from = at; at += p.length;
    if (++steps > 30000) { over = true; return; }
    if (!p.trim()) { if (was) add(pre && p.includes('\n') ? p.replace(/[^\n\t ]/g, '') : ' ', b); continue; }
    range.setStart(n, from); range.setEnd(n, at); was = seen(e, is, range.getClientRects());
    if (was) add(p, b); if (text.length > 20000) { over = true; return; } }
};
const walk = (root) => { roots.push(root); for (let n = root.firstChild; n;) {
  if (n.nodeType === 3 && !over) words(n);
  let skip = false;
  if (n.nodeType === 1) { if (covered(n)) { fields++; skip = false; const rs = [n.getBoundingClientRect()]; if (n.hasAttribute('contenteditable')) for (const d of n.querySelectorAll('*')) rs.push(d.getBoundingClientRect());
      for (const r of rs) if (r.width && r.height && r.right > 0 && r.bottom > 0 && r.left < W && r.top < H) covers.push([r.left, r.top, r.right, r.bottom].map(Math.round)); }
    if (n.shadowRoot && n.shadowRoot !== root) walk(n.shadowRoot); }
  if (n.firstChild && !skip) { n = n.firstChild; continue; }
  while (n && n !== root && !n.nextSibling) n = n.parentNode;
  n = !n || n === root ? null : n.nextSibling; } };
walk(document);
return { origin: location.origin, host: location.hostname, w: W, h: H, zoom: visualViewport?.scale ?? 1, x: scrollX, y: scrollY, fields, covers, text: text.trim().slice(0, 20000), cut: over };
})()`

type viewed struct {
	Origin, Host, Text string
	W, H, Zoom, X, Y   float64
	Fields             int
	Covers             [][4]float64
	Cut                bool
}

func (v viewed) sameCover(o viewed) bool {
	return v.Origin == o.Origin && v.W == o.W && v.H == o.H && v.X == o.X && v.Y == o.Y && v.Zoom == o.Zoom && v.Fields == o.Fields && slices.Equal(v.Covers, o.Covers)
}

// domNode is the page as Chrome has it, with the parts that a script can't see.
type domNode struct {
	NodeName        string
	Attributes      []string
	Children        []domNode
	ShadowRoots     []domNode
	ShadowRootType  string
	ContentDocument *domNode
}

// look finds out whether there's a field for a password or a one-time code anywhere, and how many parts have to be covered.
func (n *domNode) look(inFrame bool) (secret bool, fields int) {
	if n.ShadowRootType == "user-agent" { // what a field or a player is made of
		return false, 0
	}
	at := map[string]string{}
	for i := 0; i+1 < len(n.Attributes); i += 2 {
		at[strings.ToLower(n.Attributes[i])] = strings.ToLower(n.Attributes[i+1])
	}
	name, kind := strings.ToLower(n.NodeName), strings.TrimSpace(at["type"])
	auto := at["autocomplete"]
	if name == "input" || name == "textarea" {
		secret = kind == "password" || strings.Contains(auto, "password") || strings.Contains(auto, "one-time-code")
	}
	edits, editable := at["contenteditable"]
	switch {
	case inFrame: // the frame is covered as a whole
	case name == "input" && !slices.Contains([]string{"hidden", "submit", "button", "reset"}, kind),
		slices.Contains([]string{"textarea", "select", "iframe", "frame", "object", "embed", "fencedframe"}, name),
		editable && edits != "false" && name != "input":
		fields = 1
	}
	in := func(all []domNode, frame bool) {
		for i := range all {
			s, f := all[i].look(frame)
			secret, fields = secret || s, fields+f
		}
	}
	in(n.Children, inFrame)
	in(n.ShadowRoots, inFrame)
	if n.ContentDocument != nil {
		in([]domNode{*n.ContentDocument}, true)
	}
	return
}

// pageRead answers one reading: the picture first, then the words, or why there's nothing.
func (c *chrome) pageRead(n int) {
	no := func(why string) { c.l.Tell(Event{Kind: "read", N: n, Why: why}) }
	allowed := c.readableNow()
	if allowed == "" {
		no("off")
		return
	}
	page, world, err := c.ownWorld()
	if err != nil {
		no("failed")
		return
	}
	view := func() (v viewed, ok bool) { // the world goes with its document, so a page that came meanwhile gives nothing
		r, err := c.call(page, "Runtime.evaluate", obj{"expression": inView, "contextId": world, "returnByValue": true})
		var is struct {
			Result           struct{ Value viewed }
			ExceptionDetails *struct{ Text string }
		}
		ok = err == nil && json.Unmarshal(r, &is) == nil && is.ExceptionDetails == nil && is.Result.Value.W > 0
		return is.Result.Value, ok
	}
	fields := func() (secret bool, n int, ok bool) {
		r, err := c.call(page, "DOM.getDocument", obj{"depth": -1, "pierce": true})
		c.tell(page, "DOM.disable", nil) // asking switched on that it tells of every change
		var d struct{ Root domNode }
		if err != nil || json.Unmarshal(r, &d) != nil || d.Root.NodeName == "" {
			return false, 0, false
		}
		secret, n = d.Root.look(false)
		return secret, n, true
	}
	var is viewed
	var picture []byte
	for range 2 { // once more when something moved meanwhile
		first, ok := view()
		if !ok {
			no("failed")
			return
		}
		if first.Origin != allowed {
			no("moved")
			return
		}
		secret, count, ok := fields()
		if !ok {
			no("failed")
			return
		}
		if secret {
			no("secret")
			return
		}
		var shot []byte
		if count == first.Fields && first.Zoom == 1 {
			shot = c.shot(page)
		}
		last, ok := view()
		if !ok {
			no("moved")
			return
		}
		if secret, again, ok := fields(); !ok || secret {
			no("secret")
			return
		} else if is = last; shot != nil && again == count && first.sameCover(last) {
			if picture = coverUp(shot, last); picture != nil {
				break
			}
		}
	}
	if is.Origin != allowed || c.readableNow() != allowed { // a question came, it went on, or it was switched off
		no("moved")
		return
	}
	for rest := base64.StdEncoding.EncodeToString(picture); rest != ""; {
		some := rest[:min(len(rest), mostPiece)]
		rest = rest[len(some):]
		c.l.Tell(Event{Kind: "pictured", N: n, Text: some})
	}
	why := ""
	if is.Cut {
		why = "cut"
	}
	for rest, more := asRead(cut(is.Text, mostTaken)), true; more; {
		var text string
		text, rest = piece(rest)
		more = rest != ""
		c.l.Tell(Event{Kind: "read", N: n, Host: is.Host, Text: text, On: more, Why: why})
	}
}

func (c *chrome) shot(page string) []byte {
	r, err := c.call(page, "Page.captureScreenshot", obj{"format": "jpeg", "quality": 85})
	var v struct{ Data []byte }
	if err != nil || json.Unmarshal(r, &v) != nil {
		return nil
	}
	return v.Data
}

// coverUp paints over what stays covered, and makes the picture small enough. Nothing comes back when it can't.
func coverUp(shot []byte, v viewed) []byte {
	whole, err := jpeg.Decode(bytes.NewReader(shot))
	if err != nil || v.W < 1 || v.H < 1 {
		return nil
	}
	size := whole.Bounds()
	kx, ky := float64(size.Dx())/v.W, float64(size.Dy())/v.H
	if d := kx - ky; d > 0.02 || d < -0.02 { // it isn't of this view
		return nil
	}
	by := max(1, (size.Dx()+widestRead-1)/widestRead)
	in := image.NewRGBA(size)
	draw.Draw(in, size, whole, size.Min, draw.Src)
	grey := image.NewUniform(color.RGBA{128, 128, 128, 255})
	const edge = 3 // for what is drawn just outside a box
	for _, r := range v.Covers {
		box := image.Rect(int((r[0]-edge)*kx), int((r[1]-edge)*ky), int((r[2]+edge)*kx)+1, int((r[3]+edge)*ky)+1)
		draw.Draw(in, box.Intersect(size), grey, image.Point{}, draw.Src)
	}
	out := image.NewRGBA(image.Rect(0, 0, size.Dx()/by, size.Dy()/by))
	for y := range out.Rect.Dy() {
		for x := range out.Rect.Dx() {
			var sum [3]int
			for dy := range by {
				i := in.PixOffset(x*by, y*by+dy)
				for dx := range by {
					for k := range sum {
						sum[k] += int(in.Pix[i+4*dx+k])
					}
				}
			}
			i := out.PixOffset(x, y)
			for k := range sum {
				out.Pix[i+k] = uint8(sum[k] / (by * by))
			}
			out.Pix[i+3] = 255
		}
	}
	for _, q := range []int{75, 55, 35} {
		var b bytes.Buffer
		if jpeg.Encode(&b, out, &jpeg.Options{Quality: q}) == nil && b.Len() <= mostReadJPEG {
			return b.Bytes()
		}
	}
	return nil
}
