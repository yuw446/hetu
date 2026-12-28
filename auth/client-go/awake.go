package main

import (
	"context"
	"errors"
	"runtime"
	"time"
)

// Keeping this computer from going to sleep by itself, so that Hetu can reach it. Someone here switches that on; Hetu can't, and isn't told.
//
// It changes none of the system's own power settings: the system is only asked to stay awake, for as long as the service runs and the computer is
// plugged in, and it forgets that when the service ends, however it ends. The screen may go dark. A closed lid still puts a laptop to sleep, and so
// does whoever chooses Sleep.

// Awake is what was answered here. None at all in the settings: nobody was asked yet.
type Awake struct {
	On bool `json:"on"`
}

// Variables for the tests alone.
var (
	awakeHere = func() bool { return runtime.GOOS == "darwin" || runtime.GOOS == "windows" }
	holdAwake = stayAwake
	onBattery = batteryNow
	awakeLook = look
	powerLook = 30 * time.Second // on a Mac, each look runs a small program
)

func setAwake(s Settings, args []string) error {
	if len(args) != 1 || args[0] != "on" && args[0] != "off" {
		return errors.New("Say awake on, or awake off.")
	}
	on := args[0] == "on"
	if on && !awakeHere() {
		return errors.New("Keeping the computer awake works on a Mac and on Windows so far.")
	}
	s.Awake = &Awake{On: on}
	if err := save(s); err != nil {
		return err
	}
	if on {
		show("This computer doesn’t go to sleep by itself while the client runs and it’s plugged in. The screen can still turn off, and a closed lid still puts a laptop to sleep.")
	} else {
		show("This computer goes to sleep as its own settings say.")
	}
	return nil
}

// awakeForFront is for "models --json": nil where this can't be done. asked: someone here chose already.
func (s Settings) awakeForFront() any {
	if !awakeHere() {
		return nil
	}
	return map[string]bool{"on": s.Awake != nil && s.Awake.On, "asked": s.Awake != nil}
}

// watchAwake keeps the computer awake while that's switched on and it's plugged in, until ctx ends. It reads the settings again and again, so a
// change counts within seconds.
func watchAwake(ctx context.Context) {
	var free func()
	let := func() {
		if free != nil {
			free()
			free = nil
		}
	}
	defer let()
	var asked time.Time // when the power was looked at last
	for {
		s, err := load()
		switch {
		case err != nil: // it stays as it is until they can be read
		case s.Awake == nil || !s.Awake.On:
			let()
			asked = time.Time{}
		case asked.IsZero() || time.Since(asked) >= powerLook:
			asked = time.Now()
			if onBattery(ctx) {
				let()
			} else if free == nil && ctx.Err() == nil {
				free = holdAwake()
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(awakeLook):
		}
	}
}

// keepsAwake does that beside the service. What it gives ends it, and waits until the computer may sleep again.
func keepsAwake(ctx context.Context) (end func()) {
	if !awakeHere() {
		return func() {}
	}
	ctx, stop := context.WithCancel(ctx)
	over := make(chan struct{})
	go func() { defer close(over); watchAwake(ctx) }()
	return func() { stop(); <-over }
}
