package main

import (
	"errors"
	"net/textproto"
	"net/url"
	"time"
)

// A page that crashed, or that is stuck in a loop: it opens again by its address, once, until someone does something in it.

// Variables for the tests alone.
var (
	checkEvery = 5 * time.Second
	stuckAfter = 8 * time.Second // without an answer to a question that costs a page nothing
	leaveAfter = 2 * time.Second // the same, when the page is about to be left anyway
)

// tend asks the page now and then whether it's still there, until the browser is gone.
func (c *chrome) tend() {
	tick := time.NewTicker(checkEvery)
	defer tick.Stop()
	for {
		select {
		case <-c.gone:
			return
		case <-tick.C:
		}
		if c.standsStill() {
			continue
		}
		c.mu.Lock()
		page := c.page
		c.mu.Unlock()
		if _, err := c.callFor(stuckAfter, page, "Runtime.evaluate", obj{"expression": "1", "returnByValue": true}); errors.Is(err, errPageSilent) && !c.standsStill() {
			c.tell(page, "Page.crash", nil) // Chrome does this one even for a page in a loop, and says that it crashed
		}
	}
}

// crashed opens the page again. Never by sending a form again: an address is all that's kept.
func (c *chrome) crashed() {
	c.unask(false)
	c.mu.Lock()
	page, to, again, left := c.page, c.wants, !c.reopened, c.leaving
	c.leaving = false
	c.reopened = !left
	c.mu.Unlock()
	if left {
		c.tell(page, "Page.navigate", obj{"url": to})
		return
	}
	if !again || webAddress(to) == nil {
		c.stop(Trouble{"That page keeps stopping, so it was closed.", false})
		return
	}
	c.l.Tell(Event{Kind: "said", Why: "again"})
	go func() {
		c.tell(page, "Page.navigate", obj{"url": to})
		_ = c.look()
	}()
}

// stuck ends a page in a loop that is about to be left for another address, which then opens by itself (crashed). Chrome would let the new page
// wait for the old one to go, and once it waits, nothing reaches either of them any more, Page.crash neither.
func (c *chrome) stuck(page, to string) bool {
	if _, err := c.callFor(leaveAfter, page, "Runtime.evaluate", obj{"expression": "1", "returnByValue": true}); !errors.Is(err, errPageSilent) || c.standsStill() {
		return false
	}
	c.mu.Lock()
	c.wants, c.leaving = to, true
	c.mu.Unlock()
	c.tell(page, "Page.crash", nil)
	return true
}

func (c *chrome) stop(why Trouble) {
	select {
	case c.ends <- why:
	default:
	}
}

// used: someone did something, so a page that stops may be opened again, and a question isn't one more in a row.
func (c *chrome) used() {
	c.mu.Lock()
	c.reopened, c.row = false, 0
	c.mu.Unlock()
}

// wayOut says whether an answer leads the page to something that isn't a web page, such as a meeting's program. Chrome would ask about it in
// a window that nobody sees, and the page would take no press any more.
func wayOut(from string, status int, headers []header) bool {
	if status < 300 || status > 399 {
		return false
	}
	base, err := url.Parse(from)
	if err != nil {
		return true
	}
	for _, h := range headers {
		if textproto.CanonicalMIMEHeaderKey(h.Name) != "Location" {
			continue
		}
		to, err := base.Parse(h.Value)
		if err != nil || webAddress(to.String()) == nil {
			return true
		}
	}
	return false
}

type header struct{ Name, Value string }

// inPlace is an address as the page there is may open it: without a name and password, and not endless. "" when it isn't one.
func inPlace(address string) string {
	u := webAddress(address)
	if u == nil || len(address) > 2000 {
		return ""
	}
	u.User = nil
	return u.String()
}
