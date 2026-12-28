package main

import (
	"encoding/json"
	"time"
)

// What a hand did on the other screen, done to the card that is drawn here: draw.go.

// hand takes one thing from the line. It comes from another device by way of a page, so only what is known here is taken from it, and no key.
func (d *drawn) hand(raw []byte) {
	var m struct {
		Line, Do  string
		Over      bool
		ID, Count int
		X, Y      float64
		Dx, Dy    float64
		W, H      float64
		Mods      int
		Button    int
	}
	if json.Unmarshal(raw, &m) != nil {
		return
	}
	if m.Over || m.Line == "failed" || m.Line == "closed" {
		d.say("over")
		return
	}
	if m.Line == "connected" {
		d.say("connected")
	}
	if m.Do == "" {
		return
	}
	if now := time.Now(); now.Sub(d.began) > time.Second { // this is the only one that reads the pipe, so nothing else touches these
		d.began, d.count = now, 0
	}
	if d.count++; d.count > 240 && m.Do != "up" && m.Do != "drop" && m.Do != "rise" {
		return
	}
	d.chrome.mu.Lock()
	x, y := clamp(m.X, 0, float64(d.w)-1), clamp(m.Y, 0, float64(d.h)-1)
	d.chrome.mu.Unlock()
	mods := m.Mods & 15
	mouse := func(kind string, more obj) {
		p := obj{"type": kind, "x": x, "y": y, "modifiers": mods}
		for k, v := range more {
			p[k] = v
		}
		d.tell(d.held, "Input.dispatchMouseEvent", p)
	}
	touch := func(kind string, points ...obj) {
		if points == nil {
			points = []obj{}
		}
		d.tell(d.held, "Input.dispatchTouchEvent", obj{"type": kind, "touchPoints": points, "modifiers": mods})
	}
	switch m.Do {
	case "size":
		go func() { _ = d.resize(drawSize{W: m.W, H: m.H}) }()
		return
	case "over": // a mouse that isn't pressed
		mouse("mouseMoved", nil)
		return
	case "down":
		mouse("mousePressed", obj{"button": buttonOf(m.Button), "buttons": 1, "clickCount": int(clamp(float64(m.Count), 1, 3))})
	case "drag":
		mouse("mouseMoved", obj{"button": buttonOf(m.Button), "buttons": 1})
	case "up":
		mouse("mouseReleased", obj{"button": buttonOf(m.Button), "clickCount": int(clamp(float64(m.Count), 1, 3))})
	case "wheel":
		mouse("mouseWheel", obj{"deltaX": clamp(m.Dx, -5000, 5000), "deltaY": clamp(m.Dy, -5000, 5000)})
	case "land", "slide", "rise":
		if m.ID < 0 || m.ID >= mostTouch || (m.Do == "land") == d.hands[m.ID] {
			return
		}
		d.finger(m.Do, m.ID, x, y, touch)
	case "drop":
		clear(d.hands)
		d.at = [mostTouch][2]float64{}
		touch("touchCancel")
	default:
		return
	}
	d.say("touch")
}

func buttonOf(n int) string {
	if n == 2 {
		return "right"
	}
	return "left"
}

// finger: a browser is told of all fingers that are there each time, and of a lifted one by leaving it out.
func (d *drawn) finger(do string, id int, x, y float64, tell func(string, ...obj)) {
	kind := map[string]string{"land": "touchStart", "slide": "touchMove", "rise": "touchEnd"}[do]
	if do == "rise" {
		delete(d.hands, id)
	} else {
		d.hands[id], d.at[id] = true, [2]float64{x, y}
	}
	all := []obj{}
	for i := range mostTouch {
		if d.hands[i] {
			all = append(all, obj{"x": d.at[i][0], "y": d.at[i][1], "id": i})
		}
	}
	tell(kind, all...)
}
