package front

import (
	"strings"
	"testing"
)

func ticks(d *Drawing, n int, seen bool) (slow, broke bool) {
	for range n {
		slow, broke = d.Tick(seen)
	}
	return
}

func TestAPageThatNeverRuns(t *testing.T) {
	d := &Drawing{}
	if slow, broke := ticks(d, 5, false); !slow || broke {
		t.Error("after five seconds it should say that it's on its way, and no more")
	}
	if _, broke := d.Tick(false); !broke {
		t.Error("it waits for ever")
	}
}

func TestAPageThatRunsAndIsntDrawn(t *testing.T) {
	d := &Drawing{}
	if !d.Hear("ready") || d.Hear("login") {
		t.Fatal("a press was taken for the page's own word, or the other way round")
	}
	if slow, broke := ticks(d, 60, false); slow || broke {
		t.Error("a window behind others isn't drawn, and nothing is wrong")
	}
	if _, broke := ticks(d, 6, true); !broke {
		t.Error("an empty window stays empty")
	}
}

func TestADrawnPageIsLeftAlone(t *testing.T) {
	d := &Drawing{}
	d.Hear("drawn") // before it's ready: not from this page's script
	if d.Drawn() {
		t.Error("drawn before it ran")
	}
	d.Hear("ready")
	ticks(d, 2, true)
	d.Hear("drawn")
	if slow, broke := ticks(d, 60, true); slow || broke || !d.Drawn() {
		t.Error("it's drawn, and still waits")
	}
	if !strings.Contains(HTML(), "send('drawn')") {
		t.Error("the page never says that it's drawn")
	}
}

func TestDrawnLateIsntBelieved(t *testing.T) {
	d := &Drawing{}
	d.Hear("ready")
	ticks(d, 10, false) // hidden
	ticks(d, 4, true)
	if d.Hear("drawn"); d.Drawn() || !d.Late {
		t.Error("WebKit gave its helper up, and the page counts as drawn")
	}
}
