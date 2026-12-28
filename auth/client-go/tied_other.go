//go:build unix && !darwin

package main

import "os/exec"

// Renders are for Windows and the Mac. What's here lets the tests run them elsewhere.
func startTied(c *exec.Cmd) (release func(), err error) { return func() {}, c.Start() }

func stayAwake() func() { return func() {} }
