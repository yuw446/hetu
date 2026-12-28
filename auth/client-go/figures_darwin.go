package main

import (
	"context"
	"encoding/binary"
	"errors"
	"syscall"
)

const hasFigures = true

func readFigures(ctx context.Context) (f Figures, err error) {
	if f.Disk, f.DiskAll, err = diskHere(); err != nil {
		return f, err
	}
	// The size comes as 8 bytes that Go takes for text, so it loses a zero at the end.
	size, err := syscall.Sysctl("hw.memsize")
	if err != nil {
		return f, err
	}
	b := make([]byte, 8)
	copy(b, size)
	f.MemAll = binary.LittleEndian.Uint64(b)
	text, err := says(ctx, "/usr/bin/vm_stat")
	if err != nil {
		return f, err
	}
	used, ok := usedIn(text)
	if !ok {
		return f, errors.New("vm_stat said something else")
	}
	f.Mem = min(used, f.MemAll)
	// No disks, and two lines: the first is since the Mac started, the second is these ten seconds.
	if text, err := says(ctx, "/usr/sbin/iostat", "-n", "0", "-c", "2", "-w", "10"); err == nil {
		f.CPU = busyIn(text)
	}
	return f, nil
}
