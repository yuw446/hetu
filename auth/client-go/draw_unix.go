//go:build unix

package main

import (
	"os"
	"os/exec"
)

// startOn starts a browser that hears on one pipe and answers on the other. It ends by itself when this client does, since they close then.
func startOn(c *exec.Cmd, in, out *os.File) (release func(), err error) {
	c.ExtraFiles = []*os.File{in, out} // 3 and 4
	return func() {}, c.Start()
}

func programDirs() []string { return nil }
