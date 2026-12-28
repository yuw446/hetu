package main

import (
	"context"
	"sync/atomic"
	"testing"
	"time"
)

func TestAwake(t *testing.T) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	here, hold, battery, every, power := awakeHere, holdAwake, onBattery, awakeLook, powerLook
	t.Cleanup(func() { awakeHere, holdAwake, onBattery, awakeLook, powerLook = here, hold, battery, every, power })
	var held atomic.Int32
	var unplugged atomic.Bool
	awakeHere = func() bool { return true }
	holdAwake = func() func() { held.Add(1); return func() { held.Add(-1) } }
	onBattery = func(context.Context) bool { return unplugged.Load() }
	awakeLook, powerLook = time.Millisecond, time.Millisecond

	turn := func(what string) {
		t.Helper()
		s, err := load()
		if err == nil {
			err = setAwake(s, []string{what})
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	is := func(what string, n int32) {
		t.Helper()
		until(t, what, func() bool { return held.Load() == n })
		time.Sleep(20 * time.Millisecond)
		if held.Load() != n {
			t.Errorf("%s: held %d times", what, held.Load())
		}
	}
	if got := (Settings{}).awakeForFront().(map[string]bool); got["on"] || got["asked"] {
		t.Error("it's on, or was answered, before anyone chose", got)
	}
	end := keepsAwake(context.Background())
	is("nobody chose it", 0)
	turn("on")
	is("it's on", 1)
	unplugged.Store(true)
	is("on the battery", 0)
	unplugged.Store(false)
	is("plugged in again", 1)
	turn("off")
	is("it's off", 0)
	s, _ := load()
	if got := s.awakeForFront().(map[string]bool); got["on"] || !got["asked"] {
		t.Error("a no isn't remembered", got)
	}
	turn("on")
	is("it's on again", 1)
	end()
	if held.Load() != 0 {
		t.Error("the computer is still kept awake after the service ended")
	}

	if setAwake(s, nil) == nil || setAwake(s, []string{"maybe"}) == nil {
		t.Error("it took something else than on or off")
	}
	awakeHere = func() bool { return false }
	if setAwake(s, []string{"on"}) == nil || s.awakeForFront() != nil {
		t.Error("it can be switched on where it does nothing")
	}
}

// On a Mac or a PC this asks the system itself. Elsewhere there's nothing to ask.
func TestThePowerCanBeRead(t *testing.T) {
	t.Log("on battery:", batteryNow(context.Background()))
}
