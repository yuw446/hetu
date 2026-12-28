//go:build !windows

package main

import "os"

// Lending is for Windows so far. What's here lets the tests run it elsewhere.
func gameHere() bool { return false }

func cardLoadHere() (float64, bool) { return 0, false }

func ownFolder(dir string) error { return os.Mkdir(dir, 0o700) }
