package main

import (
	"syscall"
	"time"
)

// lock waits until nobody else has this file open. The system closes it if this program dies.
func lock(file string) (unlock func(), err error) {
	name, err := syscall.UTF16PtrFromString(file)
	if err != nil {
		return nil, err
	}
	const inUse = syscall.Errno(32) // ERROR_SHARING_VIOLATION
	for until := time.Now().Add(10 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		h, err := syscall.CreateFile(name, syscall.GENERIC_READ|syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_ATTRIBUTE_NORMAL, 0)
		if err == nil {
			return func() { _ = syscall.CloseHandle(h) }, nil
		}
		if err != inUse || time.Now().After(until) {
			return nil, err
		}
	}
}
