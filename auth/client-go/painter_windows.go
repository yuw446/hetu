package main

import (
	"os/exec"
	"syscall"
)

const (
	oneProcess    = 0x0008 // JOB_OBJECT_LIMIT_ACTIVE_PROCESS
	jobMemory     = 0x0200 // JOB_OBJECT_LIMIT_JOB_MEMORY
	withoutWindow = 0x0008 // DETACHED_PROCESS: no window, and no helper of Windows' own for one, which would count as a second process
)

// startBound is startTied for a program that may start no other, and may have so many bytes of memory.
func startBound(c *exec.Cmd, memory uint64) (release func(), err error) {
	c.SysProcAttr = &syscall.SysProcAttr{CreationFlags: withoutWindow}
	return startIn(c, jobLimits{LimitFlags: killOnClose | oneProcess | jobMemory, ActiveProcessLimit: 1, JobMemoryLimit: uintptr(memory)})
}

// cardMemoryHere is how much of the NVIDIA card's memory is free.
func cardMemoryHere() (free uint64, ok bool) {
	card := findCard()
	defer card.done()
	used, all, ok := card.memory()
	return all - min(all, used), ok
}
