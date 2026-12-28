//go:build darwin || linux

package main

import (
	"errors"
	"syscall"
)

// diskHere is the disk the settings are on. On a Mac that's all of it, because its volumes share their room.
func diskHere() (used, all uint64, err error) {
	dir, err := settingsDir()
	if err != nil {
		return 0, 0, err
	}
	var s syscall.Statfs_t
	if err := syscall.Statfs(dir, &s); err != nil {
		return 0, 0, err
	}
	if s.Blocks < s.Bfree {
		return 0, 0, errors.New("that disk can’t be measured")
	}
	used = (s.Blocks - s.Bfree) * uint64(s.Bsize)
	return used, used + s.Bavail*uint64(s.Bsize), nil
}
