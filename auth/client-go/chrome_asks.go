package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// What the page wants an answer to, and Chrome would show outside the page's picture: a list to choose from, and the questions of alert, confirm
// and prompt. Each goes to the card with a number made here, and an answer counts only for the one with that number. Page text all of it.

const (
	pageLines = 300
	askInPage = time.Minute // a question without an answer by then is cancelled: the page stands still until then
	pageSays  = 1000
	pageHears = 2000
	inARow    = 3 // questions with nothing done in the page between them: from then on the card offers to close it
)

// asked is the one thing that waits.
type asked struct {
	n     int
	list  bool
	where int // for a list: the world of the page's document it's in
	timer *time.Timer
}

// Choice is one line of a list. No: it can't be chosen.
type Choice struct {
	Text string `json:"text"`
	No   bool   `json:"no,omitempty"`
}

// ownLists runs in the page's document before its own scripts, in a world they can't reach. A list that is pressed doesn't open, since nobody would see
// it: it's remembered for theList. One that the page opens itself, or draws in the page, is left alone, and so are those in a frame.
const ownLists = `if (window === window.top) { const mine = (e) => { const s = e.composedPath()[0]?.closest?.('select');
if (!e.isTrusted || !s || s.multiple || s.size > 1 || s.disabled || getComputedStyle(s).appearance === 'base-select') return;
if (e.type === 'keydown' ? !['ArrowUp', 'ArrowDown', ' '].includes(e.key) : e.button) return;
addEventListener(e.type, (b) => { if (b !== e || e.defaultPrevented) return; e.preventDefault(); s.focus(); globalThis.hetuList = s; }, { once: true }); };
addEventListener('mousedown', mine, true); addEventListener('keydown', mine, true); }`

// theList gives the list that was just pressed, once.
const theList = `(() => { const s = globalThis.hetuList; globalThis.hetuList = null; if (!s?.isConnected) return null;
const all = [...s.options].slice(0, 300).map((o) => ({ text: (o.label || o.text).trim().slice(0, 200), no: o.disabled || !!o.parentElement.disabled }));
globalThis.hetuPick = { s, all }; return { at: s.selectedIndex, all }; })()`

// pickIt chooses, if that list is still there and still says the same.
const pickIt = `(() => { const p = globalThis.hetuPick, i = %d; globalThis.hetuPick = null; const s = p?.s, o = s?.options[i], had = p?.all[i];
if (!s?.isConnected || s.disabled || !o || !had || o.disabled || o.parentElement.disabled || (o.label || o.text).trim().slice(0, 200) !== had.text) return;
if (s.selectedIndex === i) return; s.selectedIndex = i; s.dispatchEvent(new Event('input', { bubbles: true, composed: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()`

// ask puts something to the card, in place of what waited.
func (c *chrome) ask(a *asked, e Event) {
	c.mu.Lock()
	c.asks++
	a.n = c.asks
	was := c.asking
	c.asking = a
	if !a.list {
		c.row++
		e.On = c.row >= inARow
		a.timer = time.AfterFunc(askInPage, func() { c.answer(a.n, false, "", 0) })
	}
	c.mu.Unlock()
	if was != nil && was.timer != nil {
		was.timer.Stop()
	}
	e.Kind, e.N = "ask", a.n
	c.l.Tell(e)
}

// unask forgets what waits. listOnly: a question stays, since the page stands still for it.
func (c *chrome) unask(listOnly bool) {
	c.mu.Lock()
	a := c.asking
	if a == nil || listOnly && !a.list {
		c.mu.Unlock()
		return
	}
	c.asking = nil
	c.mu.Unlock()
	if a.timer != nil {
		a.timer.Stop()
	}
	c.l.Tell(Event{Kind: "asked", N: a.n})
}

// standsStill: a question holds the page, so nothing else gets an answer from it.
func (c *chrome) standsStill() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.asking != nil && !c.asking.list
}

// question is a dialog that a page opened.
func (c *chrome) question(session, kind, host, text, first string) {
	c.mu.Lock()
	page := c.page
	c.mu.Unlock()
	if session != page || kind == "beforeunload" { // leaving is what was asked for
		c.tell(session, "Page.handleJavaScriptDialog", obj{"accept": kind == "beforeunload"})
		return
	}
	if kind != "confirm" && kind != "prompt" {
		kind = "alert"
	}
	c.ask(&asked{}, Event{Why: kind, Host: host, Text: plain(cut(text, pageSays)), First: plain(cut(first, pageHears))})
}

// offerList tells the card about the list in this world, if one was pressed.
func (c *chrome) offerList(page string, world int, host string) {
	r, err := c.call(page, "Runtime.evaluate", obj{"expression": theList, "contextId": world, "returnByValue": true})
	var v struct {
		Result struct {
			Value *struct {
				At  int
				All []Choice
			}
		}
	}
	if err != nil || json.Unmarshal(r, &v) != nil || v.Result.Value == nil || len(v.Result.Value.All) == 0 {
		return
	}
	all := v.Result.Value.All[:min(len(v.Result.Value.All), pageLines)]
	room := 40_000 // bytes. What is said to Hetu at once is 64 KB at most, so of a very long list the end is left out
	for i := range all {
		all[i].Text = strings.ReplaceAll(plain(cut(all[i].Text, 200)), "\n", " ")
		b, _ := json.Marshal(all[i].Text)
		if room -= len(b) + 30; room < 0 {
			all = all[:i]
			break
		}
	}
	c.ask(&asked{list: true, where: world}, Event{Why: "list", Host: host, Choices: all, At: v.Result.Value.At})
}

// answer is what someone pressed on the card. Only the one that waits can be answered, and only once.
func (c *chrome) answer(n int, yes bool, text string, pick int) {
	c.mu.Lock()
	a, page := c.asking, c.page
	if a == nil || a.n != n {
		c.mu.Unlock()
		return
	}
	c.mu.Unlock()
	c.unask(false)
	if !a.list {
		c.tell(page, "Page.handleJavaScriptDialog", obj{"accept": yes, "promptText": cut(text, pageHears)})
		c.lookLater()
	} else if yes && pick >= 0 && pick < pageLines {
		c.tell(page, "Runtime.evaluate", obj{"expression": fmt.Sprintf(pickIt, pick), "contextId": a.where, "userGesture": true})
	}
}
