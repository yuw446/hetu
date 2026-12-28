package front

import "strings"

// Hetu may have the Settings window opened at the number of answers in chats, after a press in a chat that ran out of them. Nobody here pressed for it, so
// the window comes up without the keyboard: what someone types elsewhere can't land in the number. How often it may is counted in ../client-go/day.go.

// Aside is a UI that can do that. The Mac's can.
type Aside interface {
	Free() bool // someone may see it now, and nobody is busy in that window
	Aside()     // opens the window, or shows it, without taking the keyboard
}

// Lead is where the page goes when it first sees this N.
type Lead struct {
	N     int    `json:"n"`
	Group string `json:"group"`
	Row   string `json:"row"` // part/row, which is unfolded
	from  string
}

const (
	claudePart = "Claude, on your plan"
	chatsRow   = "In your cards’ chats"
)

func (a *App) aside(n int) {
	ui, ok := a.UI.(Aside)
	now, l, _ := a.Service.Look()
	if !ok || now.Show != n || a.UI.Busy() || !ui.Free() {
		return // it doesn't wait for a better moment
	}
	a.lead = &Lead{N: n, Group: "ai", Row: claudePart + "/" + chatsRow, from: name(strings.TrimPrefix(l.Hetu, "https://"))}
	a.Draw()
	a.Calm()
	ui.Aside()
}

// Closed is for the UI to call when the Settings window went.
func (a *App) Closed() {
	if a.lead != nil {
		a.lead = nil
		a.Service.Press("shut")
		a.UI.Main(a.Draw)
	}
}

// lead puts in the window why it's there. The number is the one of now, as always, and Hetu can't suggest another.
func (p *Page) lead(to *Lead) {
	if to == nil {
		return
	}
	for _, g := range p.Groups {
		for _, part := range g.Parts {
			for i := range part.Rows {
				if r := &part.Rows[i]; g.ID == to.Group && part.Title+"/"+r.Title == to.Row {
					why := Row{Kind: "words", Icon: "bell", Title: "Opened from a chat", Note: to.from + " asked for this window. The limit changes only if you change it here."}
					r.Inside = append([]Row{why}, r.Inside...)
					p.Lead = to
				}
			}
		}
	}
}
