package main

import (
	"context"
	"errors"
	"os"
	"strconv"
	"strings"
	"time"
)

const hasFigures = true

func readFigures(ctx context.Context) (f Figures, err error) {
	if f.Disk, f.DiskAll, err = diskHere(); err != nil {
		return f, err
	}
	b, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return f, err
	}
	kb := map[string]uint64{}
	for _, line := range strings.Split(string(b), "\n") {
		if w := strings.Fields(line); len(w) > 1 {
			kb[w[0]], _ = strconv.ParseUint(w[1], 10, 48)
		}
	}
	if f.MemAll = kb["MemTotal:"] << 10; f.MemAll == 0 {
		return f, errors.New("no memory in /proc/meminfo")
	}
	f.Mem = f.MemAll - min(f.MemAll, kb["MemAvailable:"]<<10)
	idle, all := ticks()
	select {
	case <-time.After(10 * time.Second):
	case <-ctx.Done():
		return f, ctx.Err()
	}
	if idle2, all2 := ticks(); all2 > all && idle2 >= idle && idle2-idle <= all2-all {
		busy := 1 - float64(idle2-idle)/float64(all2-all)
		f.CPU = &busy
	}
	return f, nil
}

// ticks: what all processors did since the start, idle or waiting for a disk, and in all.
func ticks() (idle, all uint64) {
	b, _ := os.ReadFile("/proc/stat")
	first, _, _ := strings.Cut(string(b), "\n")
	for i, w := range strings.Fields(first) {
		if n, err := strconv.ParseUint(w, 10, 64); err == nil && i <= 8 { // the ones after are counted in the first two already
			if all += n; i == 4 || i == 5 {
				idle += n
			}
		}
	}
	return idle, all
}
