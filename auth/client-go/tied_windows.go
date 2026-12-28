package main

import (
	"errors"
	"os/exec"
	"runtime"
	"syscall"
	"unsafe"
)

var (
	kernel32            = syscall.NewLazyDLL("kernel32.dll")
	createJobObject     = kernel32.NewProc("CreateJobObjectW")
	setJobInformation   = kernel32.NewProc("SetInformationJobObject")
	assignToJob         = kernel32.NewProc("AssignProcessToJobObject")
	terminateJob        = kernel32.NewProc("TerminateJobObject")
	getDiskFreeSpace    = kernel32.NewProc("GetDiskFreeSpaceExW")
	setThreadExecution  = kernel32.NewProc("SetThreadExecutionState")
	shell32             = syscall.NewLazyDLL("shell32.dll")
	getKnownFolder      = shell32.NewProc("SHGetKnownFolderPath")
	freeKnownFolderText = syscall.NewLazyDLL("ole32.dll").NewProc("CoTaskMemFree")
)

// jobLimits is JOBOBJECT_EXTENDED_LIMIT_INFORMATION.
type jobLimits struct {
	PerProcessUserTimeLimit, PerJobUserTimeLimit int64
	LimitFlags                                   uint32
	MinimumWorkingSetSize, MaximumWorkingSetSize uintptr
	ActiveProcessLimit                           uint32
	Affinity                                     uintptr
	PriorityClass, SchedulingClass               uint32
	IO                                           [6]uint64
	ProcessMemoryLimit, JobMemoryLimit           uintptr
	PeakProcessMemoryUsed, PeakJobMemoryUsed     uintptr
}

const (
	extendedLimits = 9
	killOnClose    = 0x2000
	setQuota       = 0x0100
	mayTerminate   = 0x0001
)

// startTied starts a program in a job object that Windows ends together with this client, however this client ends: closed, crashed or
// ended in Task Manager. A program that can't be put in one doesn't get to run.
func startTied(c *exec.Cmd) (release func(), err error) {
	return startIn(c, jobLimits{LimitFlags: killOnClose})
}

func startIn(c *exec.Cmd, limits jobLimits) (release func(), err error) {
	job, _, err := createJobObject.Call(0, 0)
	if job == 0 {
		return nil, err
	}
	shut := func() { _ = syscall.CloseHandle(syscall.Handle(job)) }
	if ok, _, err := setJobInformation.Call(job, extendedLimits, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits)); ok == 0 {
		shut()
		return nil, err
	}
	c.Cancel = func() error {
		if ok, _, err := terminateJob.Call(job, 1); ok == 0 {
			return errors.Join(err, c.Process.Kill())
		}
		return nil
	}
	if err := c.Start(); err != nil {
		shut()
		return nil, err
	}
	p, err := syscall.OpenProcess(setQuota|mayTerminate, false, uint32(c.Process.Pid))
	if err == nil {
		var ok uintptr
		if ok, _, err = assignToJob.Call(job, uintptr(p)); ok != 0 {
			err = nil
		}
		_ = syscall.CloseHandle(p)
	}
	if err != nil {
		_ = c.Process.Kill()
		_ = c.Wait()
		shut()
		return nil, err
	}
	return shut, nil
}

// stayAwake keeps the computer from going to sleep by itself until it's called back. The screen may go dark.
func stayAwake() func() {
	end := make(chan struct{})
	go func() {
		runtime.LockOSThread() // Windows keeps this by thread. The thread ends with this, unlocked by nobody
		_, _, _ = setThreadExecution.Call(0x80000001)
		<-end
		_, _, _ = setThreadExecution.Call(0x80000000)
	}()
	return func() { close(end) }
}

// programFiles asks Windows itself: a variable of that name could have been set to another place.
func programFiles() string {
	return knownFolder(syscall.GUID{Data1: 0x905e63b6, Data2: 0xc1bf, Data3: 0x494e, Data4: [8]byte{0xb2, 0x9c, 0x65, 0xb7, 0x32, 0xd3, 0xd2, 0x1a}}, `C:\Program Files`)
}

func knownFolder(id syscall.GUID, usual string) string {
	var at *uint16
	if failed, _, _ := getKnownFolder.Call(uintptr(unsafe.Pointer(&id)), 0, 0, uintptr(unsafe.Pointer(&at))); failed != 0 || at == nil {
		return usual
	}
	defer freeKnownFolderText.Call(uintptr(unsafe.Pointer(at)))
	return syscall.UTF16ToString(unsafe.Slice(at, 260))
}

func freeAt(dir string) (uint64, error) {
	p, err := syscall.UTF16PtrFromString(dir)
	if err != nil {
		return 0, err
	}
	var free uint64
	if ok, _, err := getDiskFreeSpace.Call(uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(&free)), 0, 0); ok == 0 {
		return 0, err
	}
	return free, nil
}

const tiedWord = "tied"

// tied is for a Mac alone: tied_unix.go.
func tied([]string) error { return errors.New("There’s no command called tied.") }
