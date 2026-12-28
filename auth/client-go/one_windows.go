package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// Only one client at a time answers for a settings folder, whether it runs in a window or in the app: two would take each other's place in
// Hetu, and a render ends with its client. It holds the file "running" open. Whoever takes over asks the holder, through an event with a name
// only that folder has, and nothing is ever ended by its name.

var (
	createEvent = kernel32.NewProc("CreateEventW")
	openEvent   = kernel32.NewProc("OpenEventW")
	setEvent    = kernel32.NewProc("SetEvent")
	resetEvent  = kernel32.NewProc("ResetEvent")
)

var errRunning = errors.New("The Hetu client runs already on this computer, in its app or in another window.")

const yieldFor = 20 * time.Second // lamps may have to be given back first

// onlyOne makes this the client that runs. Its context ends when another takes over.
func onlyOne(ctx context.Context, take bool) (context.Context, func(), error) {
	dir, err := settingsDir()
	if err != nil {
		return ctx, nil, err
	}
	if dir, err = filepath.Abs(dir); err != nil {
		return ctx, nil, err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return ctx, nil, err
	}
	file, err := syscall.UTF16PtrFromString(filepath.Join(dir, "running"))
	if err != nil {
		return ctx, nil, err
	}
	sum := sha256.Sum256([]byte(strings.ToLower(dir)))
	name, err := syscall.UTF16PtrFromString(`Local\hetu-client-` + hex.EncodeToString(sum[:8]))
	if err != nil {
		return ctx, nil, err
	}
	hold := func() (syscall.Handle, error) {
		return syscall.CreateFile(file, syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	}
	const inUse = syscall.Errno(32) // ERROR_SHARING_VIOLATION
	held, err := hold()
	if err == inUse && !take {
		return ctx, nil, errRunning
	}
	if err == inUse {
		const modify = 0x0002
		if e, _, _ := openEvent.Call(modify, 0, uintptr(unsafe.Pointer(name))); e != 0 {
			_, _, _ = setEvent.Call(e)
			_ = syscall.CloseHandle(syscall.Handle(e))
		}
		for until := time.Now().Add(yieldFor); err == inUse && time.Now().Before(until); time.Sleep(50 * time.Millisecond) {
			held, err = hold()
		}
		if err == inUse {
			return ctx, nil, errRunning
		}
	}
	if err != nil {
		return ctx, nil, err
	}
	asked, _, why := createEvent.Call(0, 1, 0, uintptr(unsafe.Pointer(name)))
	if asked == 0 {
		_ = syscall.CloseHandle(held)
		return ctx, nil, why
	}
	_, _, _ = resetEvent.Call(asked) // it's this one's now
	ctx, end := context.WithCancelCause(ctx)
	over := make(chan struct{})
	go func() {
		defer close(over)
		for ctx.Err() == nil {
			if got, _ := syscall.WaitForSingleObject(syscall.Handle(asked), 200); got == syscall.WAIT_OBJECT_0 {
				end(errReplaced)
			}
		}
	}()
	return ctx, func() {
		end(nil)
		<-over
		_ = syscall.CloseHandle(syscall.Handle(asked))
		_ = syscall.CloseHandle(held)
	}, nil
}
