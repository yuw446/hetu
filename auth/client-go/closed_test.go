package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func (h *fileHetu) ended() (n int, why string) {
	h.with(func() {
		if n = len(h.ends); n > 0 {
			why = h.ends[n-1]
		}
	})
	return n, why
}

// Quitting the program ends the file, and its last save goes first.
func TestQuitEndsTheFile(t *testing.T) {
	h, m := fileBox(t)
	h.end(t, h.job(1, "blender", "hat.blend", blend("one")))
	time.Sleep(200 * time.Millisecond)
	if n, _ := h.ended(); n != 0 || len(h.now().Files) != 1 {
		t.Fatal("ended while Blender runs")
	}
	h.with(func() { h.answer = 502 }) // Hetu is away
	blenderSaves(t, m.files()[0], blend("two"))
	m.with(func() { m.quit = true })
	time.Sleep(300 * time.Millisecond)
	if n, _ := h.ended(); n != 0 {
		t.Fatal("ended with a save that Hetu doesn’t have")
	}
	h.with(func() { h.answer = 0 })
	wait(t, "the end", func() bool { n, _ := h.ended(); return n == 1 && len(h.now().Files) == 0 })
	if got := h.saved(); len(got) != 1 || got[0] != string(blend("two")) || h.now().Unsent != 0 {
		t.Errorf("%d saves, %d not sent", len(got), h.now().Unsent)
	}
}

// It was quit while the client was off, as during an update.
func TestQuitMeanwhile(t *testing.T) {
	h, m := fileBox(t)
	h.end(t, h.job(1, "preview", "a.jpg", []byte("\xff\xd8\xffone")))
	time.Sleep(200 * time.Millisecond)
	h.stop()
	m.with(func() { m.quit = true })
	_ = os.WriteFile(m.files()[0], []byte("\xff\xd8\xfftwo"), 0o600)
	s, _ := load()
	h.begin(t, s)
	wait(t, "the end", func() bool { n, _ := h.ended(); return n == 1 })
	if len(h.saved()) != 1 {
		t.Error("the save from meanwhile didn’t go")
	}
}

// A refused save stays here, and the end says why.
func TestQuitAfterRefused(t *testing.T) {
	h, m := fileBox(t)
	h.end(t, h.job(1, "blender", "hat.blend", blend("one")))
	time.Sleep(200 * time.Millisecond)
	_ = os.WriteFile(m.files()[0], blend("without the sign"), 0o600)
	wait(t, "the note", func() bool { f := h.now().Files; return len(f) == 1 && f[0].Note != "" })
	m.with(func() { m.quit = true })
	wait(t, "the end", func() bool { n, why := h.ended(); return n == 1 && why != "" && h.now().Unsent == 1 })
	if _, err := os.Stat(m.files()[0]); err != nil {
		t.Error("the save is gone")
	}
}

// What can't be seen isn't taken for quit.
func TestQuitUnseen(t *testing.T) {
	h, m := fileBox(t)
	m.with(func() { m.blind = true })
	h.end(t, h.job(1, "blender", "hat.blend", blend("one")))
	time.Sleep(200 * time.Millisecond)
	m.with(func() { m.blind, m.quit = false, true }) // it was never seen running
	time.Sleep(300 * time.Millisecond)
	if n, _ := h.ended(); n != 0 {
		t.Error("ended without having been seen")
	}
}

func TestRuns(t *testing.T) {
	b, _ := programOf("blender")
	v, _ := programOf("preview")
	dir := "ABCDEFGHIJKLMNOP"
	file := filepath.Join("/Users/a b/Library/Application Support/Hetu client/opened", dir, "My hat.blend")
	all := "/sbin/launchd\n/Applications/Blender.app/Contents/MacOS/Blender --python-expr import bpy " + file + "\n"
	if !runs(b, dir, all) || runs(b, "BBCDEFGHIJKLMNOP", all) || runs(v, dir, all) {
		t.Error("Blender has its file in its command")
	}
	if !runs(v, dir, v.App+"/Contents/MacOS/Preview\n") || runs(v, dir, "vim "+v.App+"/Contents/MacOS/Preview\n") {
		t.Error("Preview is known by its place")
	}
}
