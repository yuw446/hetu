package main

import (
	"encoding/json"
	"strings"
	"unicode"
	"unicode/utf8"
)

// What a mouse and a keyboard do in a page besides pressing and typing: resting somewhere, the right button, and copying what is marked.

const (
	mostCopied = 10_000 // characters. What is said to Hetu at once is 64 KB at most
	mostTaken  = 20_000 // characters, said in pieces of what fits
	mostPiece  = 40_000 // bytes of one piece as it's sent, where a < or an emoji takes several
)

// marked is what is marked in the page, as Copy would take it. Never from a password field, also one that shows its letters, and not from a frame of another site.
const marked = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
if (e && ['INPUT', 'TEXTAREA'].includes(e.tagName)) { if (e.type === 'password' || /password|one-time-code/.test(e.autocomplete)) return '';
try { if (e.selectionStart !== e.selectionEnd) return e.value.slice(e.selectionStart, e.selectionEnd).slice(0, 10000); } catch {} }
return String(getSelection() ?? '').slice(0, 10000); })()`

// ownWorld is a world of the page's document that its scripts can't reach, so they can't change what is found there.
func (c *chrome) ownWorld() (page string, world int, err error) {
	c.mu.Lock()
	page, target := c.page, c.target
	c.mu.Unlock()
	r, err := c.call(page, "Page.createIsolatedWorld", obj{"frameId": target, "worldName": "hetu"})
	var w struct{ ExecutionContextID int }
	if err == nil {
		err = json.Unmarshal(r, &w)
	}
	return page, w.ExecutionContextID, err
}

// copied tells the card what is marked now. n is the card's own number for having asked.
func (c *chrome) copied(n int) {
	page, world, err := c.ownWorld()
	if err != nil {
		return
	}
	r, err := c.call(page, "Runtime.evaluate", obj{"expression": marked, "contextId": world, "returnByValue": true})
	var v struct{ Result struct{ Value string } }
	if err == nil && json.Unmarshal(r, &v) == nil {
		text, _ := piece(asRead(v.Result.Value))
		c.l.Tell(Event{Kind: "copied", N: n, Text: text})
	}
}

// asRead is a text from a page without the characters nobody sees there, but with its lines, its indents and the joiners that emoji and some scripts need.
func asRead(text string) string {
	return strings.Map(func(r rune) rune {
		if unicode.Is(unicode.C, r) && !strings.ContainsRune("\n\t\u200c\u200d", r) {
			return -1
		}
		return r
	}, text)
}

// piece is as much of the start of a text as can be said at once, and what is left.
func piece(text string) (first, rest string) {
	first = cut(text, mostCopied)
	for {
		b, _ := json.Marshal(first)
		if len(b) <= mostPiece {
			return first, text[len(first):]
		}
		first = cut(first, utf8.RuneCountInString(first)*mostPiece/len(b))
	}
}

// shown is the words of the page as someone reads them: what its main part holds, where it says which that is. Not what is typed in fields, and
// not a frame of another site. With them the site, so that they can't be taken for another's.
const shown = `(() => { const main = [...document.querySelectorAll('main, [role=main], article')].filter((e) => !e.parentElement.closest('main, [role=main], article'));
const words = main.length === 1 ? main[0].innerText.trim() : ''; const all = words.length > 400 ? words : (document.body?.innerText ?? '').trim();
return { host: location.hostname, text: all.slice(0, 20001) }; })()`

// taken tells the card the words on the page now, in pieces: On while more follow. n is the card's own number for having asked.
func (c *chrome) taken(n int) {
	page, world, err := c.ownWorld()
	if err != nil {
		return
	}
	r, err := c.call(page, "Runtime.evaluate", obj{"expression": shown, "contextId": world, "returnByValue": true})
	var v struct {
		Result struct{ Value struct{ Host, Text string } }
	}
	if err != nil || json.Unmarshal(r, &v) != nil {
		return
	}
	is := v.Result.Value
	why := ""
	if utf8.RuneCountInString(is.Text) > mostTaken {
		why = "cut"
	}
	for rest, more := asRead(cut(is.Text, mostTaken)), true; more; {
		var text string
		text, rest = piece(rest)
		more = rest != ""
		c.l.Tell(Event{Kind: "taken", N: n, Host: is.Host, Text: text, On: more, Why: why})
	}
}
