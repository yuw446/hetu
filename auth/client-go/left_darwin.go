package main

import (
	"strconv"
	"syscall"
)

// endLeft ends what a killed client left running with a file in this folder.
func endLeft(dir string, programs []string) {
	all, err := tool("/bin/ps", "-xww", "-o", "pid=,command=")
	if err != nil {
		return
	}
	for _, x := range leftIn(all, dir, programs) {
		if pid, err := strconv.Atoi(x); err == nil && pid > 1 {
			_ = syscall.Kill(pid, syscall.SIGKILL)
		}
	}
}
