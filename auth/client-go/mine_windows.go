package main

import (
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
)

// mine: on Windows the settings are in the person's own profile, which others can't write to.
func mine(fs.FileInfo) bool { return true }

// alone has a program stopped together with whatever it started, and opens no window for it.
func alone(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	c.Cancel = func() error {
		end := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "taskkill.exe"), "/T", "/F", "/PID", strconv.Itoa(c.Process.Pid))
		end.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
		_ = end.Run()
		return c.Process.Kill()
	}
}

// startAlone starts such a program so that Windows ends it and all it started together with this client too, however this client ends.
func startAlone(c *exec.Cmd) (release func(), err error) { return startTied(c) }

// oneName: no program gets a file on Windows yet (programs.go).
func oneName(fs.FileInfo) bool { return true }
