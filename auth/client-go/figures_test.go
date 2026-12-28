package main

import (
	"context"
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"
)

// The form is that of the listings in Apple's manual pages and in posts by people with Apple silicon; the numbers are made up.
const vmStat = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               21213.
Pages active:                            812345.
Pages wired down:                        200000.
Pages purgeable:                          10000.
"Translation faults":                1234567890.
File-backed pages:                       400000.
Anonymous pages:                         700000.
Pages stored in compressor:              900000.
Pages occupied by compressor:            300000.
`

func TestWhatAMacPrints(t *testing.T) {
	if n, ok := usedIn(vmStat); !ok || n != (700000-10000+200000+300000)*16384 {
		t.Error(n, ok)
	}
	for _, bad := range []string{"", "page size of x bytes", "(page size of 4096 bytes)\nPages free: 3."} {
		if _, ok := usedIn(bad); ok {
			t.Errorf("%q was taken for memory", bad)
		}
	}
	const heads = "      cpu    load average\n us sy id   1m   5m   15m\n"
	for text, want := range map[string]float64{
		heads + "  5  3 92  1.50 1.60 1.70\n 20  5 75  1.50 1.60 1.70\n":  0.25,
		heads + "  5  3 92  1.50 1.60 1.70\n  0  0 100  1.50 1.60 1.70\n": 0,
		"              disk0       cpu    load average\n    KB/t  tps  MB/s  us sy id   1m   5m   15m\n   20.1   10  0.2   1  0 99  1.5 1.6 1.7\n   20.1   10  0.2   10  0 90  1.5 1.6 1.7\n": 0.1,
	} {
		if got := busyIn(text); got == nil || *got < want-1e-9 || *got > want+1e-9 {
			t.Error(got, want)
		}
	}
	for _, bad := range []string{"", "us sy id", heads + "  5  3 92  1.50 1.60 1.70\n", heads + "  5  3 92  1.5 1.6 1.7\n 20  5\n", heads + "  5  3 92  1.5 1.6 1.7\n 20  5 300  1.5 1.6 1.7\n",
		heads + "  5  3 92  1.5 1.6 1.7\n 20  5 10  1.5 1.6 1.7\n", heads + "  5  3 92  1.5 1.6 1.7\n 20  -5 85  1.5 1.6 1.7\n"} {
		if busyIn(bad) != nil {
			t.Errorf("%q was taken for a processor", bad)
		}
	}
}

func TestThisComputersFigures(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	if !hasFigures {
		t.Skip("not on this system")
	}
	if f, err := readFigures(context.Background()); err != nil || !f.fit() || f.CPU == nil {
		t.Error(f, err)
	}
}

func TestFiguresAreSentOnlyWhileSwitchedOn(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	was, every := measure, figuresEvery
	t.Cleanup(func() { measure, figuresEvery = was, every })
	figuresEvery = time.Millisecond
	busy, measured := 0.5, make(chan struct{}, 99)
	during := func() {}
	var mu sync.Mutex
	measure = func(context.Context) (Figures, error) {
		measured <- struct{}{}
		mu.Lock()
		defer mu.Unlock()
		during()
		return Figures{CPU: &busy, Mem: 1, MemAll: 2, Disk: 3, DiskAll: 4}, nil
	}
	got := make(chan map[string]any, 99)
	h := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		x := map[string]any{}
		_ = json.Unmarshal(b, &x)
		if r.URL.Path != "/desk/client/figures" || r.Header.Get("authorization") != "Bearer t" {
			t.Error(r.URL.Path, r.Header)
		}
		got <- x
		w.WriteHeader(http.StatusNotFound) // an older Hetu: it goes on
	}))
	defer h.Close()
	s := Settings{Hetu: h.URL, Token: "t"}
	if err := save(s); err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancelCause(context.Background())
	c := &client{to: s, ctx: ctx, end: stop}
	c.main = c
	done := make(chan struct{})
	go func() { c.watchFigures(); close(done) }()
	turnTo := func(what string) {
		now, err := load()
		if err == nil {
			err = sendsFigures(now, []string{what})
		}
		if err != nil {
			t.Error(err)
		}
	}
	select {
	case <-measured:
		t.Fatal("it measured before anyone switched it on")
	case <-time.After(look + look/2):
	}
	turnTo("on")
	select {
	case <-measured:
		t.Fatal("it measured without a line")
	case <-time.After(look + look/2):
	}
	c.change(func(s *State) { s.State = "connected" })
	for range 2 {
		select {
		case x := <-got:
			if keys := slices.Sorted(maps.Keys(x)); !slices.Equal(keys, []string{"cpu", "disk", "diskAll", "mem", "memAll"}) {
				t.Error("it sent", keys)
			}
		case <-time.After(5 * look):
			t.Fatal("nothing came")
		}
	}
	mu.Lock()
	during = func() { turnTo("off") }
	mu.Unlock()
	for len(measured) > 0 {
		<-measured
	}
	<-measured // it's switched off during this one
	for len(got) > 0 {
		<-got
	}
	select {
	case <-got:
		t.Error("it sent figures after it was switched off")
	case <-time.After(2 * look):
	}
	stop(errStopped)
	<-done
	if sendsFigures(s, []string{"maybe"}) == nil {
		t.Error("it took maybe")
	}
}

func TestAnotherHetuNeverGetsFigures(t *testing.T) {
	was, every := measure, figuresEvery
	figuresEvery = time.Millisecond
	measure = func(context.Context) (Figures, error) { return Figures{Mem: 1, MemAll: 2, Disk: 3, DiskAll: 4}, nil }
	t.Cleanup(func() { measure, figuresEvery = was, every }) // after the client has ended
	main, other, _, _ := twoHetus(t, 50)
	s, err := load()
	if err == nil {
		err = sendsFigures(s, []string{"on"})
	}
	if err != nil {
		t.Fatal(err)
	}
	until(t, "the main one gets them twice", func() bool { return main.asked("/desk/client/figures") >= 2 })
	if other.asked("/desk/client/figures") != 0 {
		t.Error("the other one got them too")
	}
}
