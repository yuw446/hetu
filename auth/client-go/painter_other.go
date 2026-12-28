//go:build !windows

package main

import "os/exec"

// Pictures with the graphics card are for Windows. What's here lets the tests run them elsewhere.
func startBound(c *exec.Cmd, _ uint64) (release func(), err error) { return startTied(c) }

func cardMemoryHere() (free uint64, ok bool) { return 0, false }
