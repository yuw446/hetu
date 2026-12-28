//go:build !windows

package main

import "runtime"

// markHere marks a file as one from elsewhere, where the system has a way to.
func markHere(file string) error {
	if runtime.GOOS == "darwin" {
		return here.Mark(file)
	}
	return nil
}
