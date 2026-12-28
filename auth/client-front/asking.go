package front

import (
	"crypto/rand"
	"encoding/json"
	"math"
	"time"
)

// Asking is a question while its page shows it, the same on every system. The page is only believed about which button was pressed: a press counts
// once, with the random word this question was given, and a yes only after the window was in front for a second by the app's own clock, and
// after the end of a long text was in sight. The look helps to recognise it and proves nothing: anyone can draw such a window. So it never asks for a
// password or a code.
type Asking struct {
	Ask
	key          string
	front, shown bool
	drawn        bool      // the page is on the screen, and not only made
	read         bool      // its end was in sight
	at           time.Time // when it was shown
	since        time.Time // a yes waits from then on
	may, over    bool
}

const (
	Dead  = time.Second     // a click meant for something else may be on its way
	Waits = 3 * time.Second // for the page, and then for the system to draw it
)

func NewAsking(q Ask) *Asking { return &Asking{Ask: q, key: rand.Text()} }

// Heard is what the page's message meant.
type Heard struct {
	Ready  bool // it can take the question: run Script
	High   int  // it shows it, and needs so many of the screen's own points
	Link   bool // show what the link leads to. The question stays
	Done   bool
	Answer int // 0 is no
}

// Script puts the question in the page.
func (a *Asking) Script() string {
	b, err := json.Marshal(struct {
		Key string `json:"key"`
		Ask
	}{a.key, a.Ask}) // with every < and > written out
	if err != nil {
		return ""
	}
	return "hetu.ask(" + string(b) + ")"
}

func (a *Asking) Hear(text string, now time.Time) (h Heard) {
	var said struct {
		Key, Do string
		At      int
		High    float64
	}
	if a.over || json.Unmarshal([]byte(text), &said) != nil {
		return
	}
	if said.Do == "ready" {
		h.Ready = !a.shown
		return
	}
	if said.Key != a.key {
		return
	}
	switch said.Do {
	case "shown":
		if !a.shown && said.High > 0 {
			a.shown, a.since, a.at = true, now, now
			h.High = int(math.Min(said.High, 10_000))
		}
	case "drawn":
		a.drawn = a.drawn || a.shown
	case "read":
		a.read = a.read || a.drawn
	case "link":
		h.Link = a.shown && a.Link != ""
	case "answer":
		if said.At == 0 || said.At > 0 && said.At <= len(a.Yes) && a.ripe(now) {
			a.over, h.Done, h.Answer = true, true, said.At
		}
	}
	return
}

// Blank says that the window is there but nothing was drawn in it. Nobody can read it, so the system's own dialog has to ask.
func (a *Asking) Blank(now time.Time) bool { return a.shown && !a.drawn && now.Sub(a.at) > Waits }

func (a *Asking) ripe(now time.Time) bool {
	return a.shown && a.read && a.front && now.Sub(a.since) >= Dead
}

// Front says whether the window is the one in front, where nothing covers it. Each time it comes there, a yes waits again.
func (a *Asking) Front(is bool, now time.Time) {
	if is && !a.front {
		a.since = now
	}
	a.front = is
}

// Early: a key counts for nothing yet, not even as a no. It was likely meant for the window that was in front before.
func (a *Asking) Early(now time.Time) bool { return !a.front || now.Sub(a.since) < Dead }

// Again makes a yes wait again: the window moved or has another size, so another thing may be under the pointer.
func (a *Asking) Again(now time.Time) { a.since = now }

// Tick gives what to run in the page when the yes begins to count, or stops to.
func (a *Asking) Tick(now time.Time) string {
	if may := a.ripe(now); may != a.may {
		if a.may = may; may {
			return "hetu.let(true)"
		}
		return "hetu.let(false)"
	}
	return ""
}
