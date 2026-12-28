package main

import (
	"context"
	"os"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

const hasFigures = true

var (
	kernel       = syscall.NewLazyDLL("kernel32.dll")
	memoryStatus = kernel.NewProc("GlobalMemoryStatusEx")
	systemTimes  = kernel.NewProc("GetSystemTimes")
	diskFree     = kernel.NewProc("GetDiskFreeSpaceExW")
	loadLibrary  = kernel.NewProc("LoadLibraryExW")
)

func readFigures(ctx context.Context) (f Figures, err error) {
	at, err := os.UserHomeDir()
	if err != nil {
		return f, err
	}
	drive, err := syscall.UTF16PtrFromString(filepath.VolumeName(at) + `\`)
	if err != nil {
		return f, err
	}
	var mine, free uint64 // what this account may still fill, and what's free in all
	if ok, _, err := diskFree.Call(uintptr(unsafe.Pointer(drive)), uintptr(unsafe.Pointer(&mine)), uintptr(unsafe.Pointer(&f.DiskAll)), uintptr(unsafe.Pointer(&free))); ok == 0 {
		return f, err
	}
	f.Disk = f.DiskAll - min(f.DiskAll, free)
	m := struct {
		Size, Load               uint32
		All, Free, _, _, _, _, _ uint64
	}{}
	m.Size = uint32(unsafe.Sizeof(m))
	if ok, _, err := memoryStatus.Call(uintptr(unsafe.Pointer(&m))); ok == 0 {
		return f, err
	}
	f.MemAll, f.Mem = m.All, m.All-min(m.All, m.Free)
	card := findCard()
	defer card.done()
	idle, all := ticks()
	load, times := 0.0, 0
	for range 10 {
		select {
		case <-time.After(time.Second):
		case <-ctx.Done():
			return f, ctx.Err()
		}
		if n, ok := card.load(); ok {
			load, times = load+n, times+1
		}
	}
	if idle2, all2 := ticks(); all2 > all && idle2 >= idle && idle2-idle <= all2-all {
		busy := 1 - float64(idle2-idle)/float64(all2-all)
		f.CPU = &busy
	}
	if used, all, ok := card.memory(); ok && times > 0 {
		load /= float64(times)
		f.GPU, f.GMem, f.GMemAll = &load, used, all
	}
	return f, nil
}

// ticks: what all processors did since the start, idle and in all. Windows counts the idle time in the system's own.
func ticks() (idle, all uint64) {
	var free, system, programs syscall.Filetime
	if ok, _, _ := systemTimes.Call(uintptr(unsafe.Pointer(&free)), uintptr(unsafe.Pointer(&system)), uintptr(unsafe.Pointer(&programs))); ok == 0 {
		return 0, 0
	}
	n := func(t syscall.Filetime) uint64 { return uint64(t.HighDateTime)<<32 | uint64(t.LowDateTime) }
	return n(free), n(system) + n(programs)
}

// graphics is an NVIDIA card, asked through the library that its driver puts in Windows' own folder (nvml.dll), and looked for nowhere else.
// Without one, nothing is said about a card. It's asked only for its load and memory, never which programs use it.
type graphics struct {
	lib  syscall.Handle
	card uintptr
}

// call lets the library write where the addresses in args lead. The line below keeps those places from moving until it returns: Go moves
// what's on its stack when that grows, and the library would write into memory that's already someone else's.
//
//go:uintptrescapes
func (g graphics) call(name string, args ...uintptr) bool {
	at, err := syscall.GetProcAddress(g.lib, name)
	if err != nil {
		return false
	}
	failed, _, _ := syscall.SyscallN(at, args...)
	return uint32(failed) == 0
}

// findCard gives the one with the most memory, if there are several.
func findCard() (g graphics) {
	const system32 = 0x800 // LOAD_LIBRARY_SEARCH_SYSTEM32
	name, _ := syscall.UTF16PtrFromString("nvml.dll")
	lib, _, _ := loadLibrary.Call(uintptr(unsafe.Pointer(name)), 0, system32)
	if lib == 0 {
		return g
	}
	g.lib = syscall.Handle(lib)
	if !g.call("nvmlInit_v2") {
		_ = syscall.FreeLibrary(g.lib)
		return graphics{}
	}
	var count uint32
	most := uint64(0)
	if g.call("nvmlDeviceGetCount_v2", uintptr(unsafe.Pointer(&count))) {
		for i := range min(count, 16) {
			x := graphics{lib: g.lib}
			if x.call("nvmlDeviceGetHandleByIndex_v2", uintptr(i), uintptr(unsafe.Pointer(&x.card))) {
				if _, all, ok := x.memory(); ok && all > most {
					most, g.card = all, x.card
				}
			}
		}
	}
	return g
}

func (g graphics) memory() (used, all uint64, ok bool) {
	var m struct{ All, Free, Used uint64 }
	if g.card == 0 || !g.call("nvmlDeviceGetMemoryInfo", g.card, uintptr(unsafe.Pointer(&m))) {
		return 0, 0, false
	}
	return m.Used, m.All, true
}

func (g graphics) load() (float64, bool) {
	var u struct{ Card, Memory uint32 } // percent
	if g.card == 0 || !g.call("nvmlDeviceGetUtilizationRates", g.card, uintptr(unsafe.Pointer(&u))) || u.Card > 100 {
		return 0, false
	}
	return float64(u.Card) / 100, true
}

// done lets the card sleep again.
func (g graphics) done() {
	if g.lib != 0 {
		g.call("nvmlShutdown")
		_ = syscall.FreeLibrary(g.lib)
	}
}
