//go:build unix

package main

import (
	"io/fs"
	"os"
	"os/exec"
	"syscall"
)

// mine: whether a file belongs to the person who runs this.
func mine(info fs.FileInfo) bool {
	s, ok := info.Sys().(*syscall.Stat_t)
	return ok && int(s.Uid) == os.Getuid()
}

// alone gives a program a group of its own, so that stopping it stops whatever it started too.
func alone(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	c.Cancel = func() error { return syscall.Kill(-c.Process.Pid, syscall.SIGKILL) }
}

// startAlone: here "alone" is all there is to it.
func startAlone(c *exec.Cmd) (release func(), err error) { return func() {}, c.Start() }

// oneName: whether a file has no other name anywhere, under which something else could change it.
func oneName(info fs.FileInfo) bool {
	s, ok := info.Sys().(*syscall.Stat_t)
	return ok && s.Nlink == 1
}
