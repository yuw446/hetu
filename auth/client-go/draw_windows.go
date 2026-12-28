package main

import (
	"fmt"
	"os"
	"os/exec"
	"syscall"
)

// startOn starts a browser that hears on one pipe and answers on the other. Windows has no numbered files to hand on, so it's told the
// two handles, and gets those and no others of this client's.
func startOn(c *exec.Cmd, in, out *os.File) (release func(), err error) {
	pipes := []syscall.Handle{syscall.Handle(in.Fd()), syscall.Handle(out.Fd())}
	for _, h := range pipes {
		if err := syscall.SetHandleInformation(h, syscall.HANDLE_FLAG_INHERIT, syscall.HANDLE_FLAG_INHERIT); err != nil {
			return nil, err
		}
	}
	c.Args = append(c.Args, "")
	copy(c.Args[2:], c.Args[1:])
	c.Args[1] = fmt.Sprintf("--remote-debugging-io-pipes=%d,%d", pipes[0], pipes[1])
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, AdditionalInheritedHandles: pipes}
	return startTied(c)
}

// programDirs asks Windows itself where programs are put for everyone here: a variable of that name could have been set to another place.
func programDirs() []string {
	return []string{programFiles(), knownFolder(syscall.GUID{Data1: 0x7c5a40ef, Data2: 0xa0fb, Data3: 0x4bfc, Data4: [8]byte{0x87, 0x4a, 0xc0, 0xf2, 0xe0, 0xb9, 0xfa, 0x8e}}, `C:\Program Files (x86)`)}
}
