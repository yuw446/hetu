package main

import (
	"os"
	"os/exec"
	"strconv"
)

func startTied(c *exec.Cmd) (release func(), err error) { return startWatched(c) }

// stayAwake keeps the Mac from going to sleep by itself until it's called back, or until this client ends. The screen may go dark.
func stayAwake() func() {
	c := exec.Command("/usr/bin/caffeinate", "-i", "-w", strconv.Itoa(os.Getpid()))
	if c.Start() != nil {
		return func() {}
	}
	return func() { _ = c.Process.Kill(); _ = c.Wait() }
}
