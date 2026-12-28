//go:build unix

package main

import (
	"errors"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

// A Mac has nothing that ends a program together with the one that started it, as Windows does (tied_windows.go). So Blender is started by
// a watcher: this client's own program once more, "tied", which holds the end of a pipe. When the client ends, however it ends, the pipe
// closes, and the watcher ends Blender. Without a watcher there's no Blender, since the watcher is what starts it. When the watcher itself
// is ended, the client sees that and ends Blender. Both and all that Blender starts are one group of processes. If client and watcher are
// both killed at once, the next client ends what is left: sweepStills.

const tiedWord = "tied"

var kindly = 5 * time.Second // between asking a program to end and ending it. A variable for the tests alone

func startWatched(c *exec.Cmd) (release func(), err error) {
	me, err := os.Executable()
	if err != nil {
		return nil, err
	}
	c.Args = append([]string{me, tiedWord, c.Path}, c.Args[1:]...)
	c.Path = me
	hold, err := c.StdinPipe()
	if err != nil {
		return nil, err
	}
	c.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	c.Cancel = hold.Close // the watcher does the rest
	c.WaitDelay = 2 * kindly
	if err := c.Start(); err != nil {
		return nil, err
	}
	group := c.Process.Pid
	return func() { _ = hold.Close(); _ = syscall.Kill(-group, syscall.SIGKILL) }, nil // whatever is still in it
}

// tied is the watcher. args: a program and what it's started with.
func tied(args []string) error {
	group := os.Getpid()
	if len(args) == 0 || syscall.Getpgrp() != group { // in someone else's group it would end more than its own
		return errors.New("The Hetu client uses this by itself.")
	}
	mine := make(chan os.Signal, 1)
	signal.Notify(mine, syscall.SIGTERM) // it asks the whole group to end, and stays until that is done
	c := exec.Command(args[0], args[1:]...)
	c.Stdout, c.Stderr = os.Stdout, os.Stderr
	if err := c.Start(); err != nil {
		return err
	}
	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		_ = syscall.Kill(-group, syscall.SIGTERM)
		time.Sleep(kindly)
		_ = syscall.Kill(-group, syscall.SIGKILL)
	}()
	err := c.Wait()
	select {
	case <-mine: // others of the group may still be at it
		time.Sleep(kindly)
		_ = syscall.Kill(-group, syscall.SIGKILL)
	default:
	}
	return err
}

func programFiles() string { return "" }

func freeAt(dir string) (uint64, error) {
	var s syscall.Statfs_t
	err := syscall.Statfs(dir, &s)
	return s.Bavail * uint64(s.Bsize), err
}

// leftIn finds the processes that a killed client left behind, in what ps says: a pid and a command in each line. Only one that was
// started as Blender or as our watcher, with a file in this very folder, which has our own folders of random names in it.
func leftIn(all, dir string, programs []string) (pids []string) {
	for line := range strings.Lines(all) {
		pid, command, _ := strings.Cut(strings.TrimSpace(line), " ")
		command = strings.TrimSpace(command)
		for _, p := range programs {
			if strings.HasPrefix(command, p+" ") && strings.Contains(command, dir+"/") {
				pids = append(pids, pid)
				break
			}
		}
	}
	return pids
}
