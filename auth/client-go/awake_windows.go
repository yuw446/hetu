package main

import (
	"context"
	"unsafe"
)

var powerStatus = kernel32.NewProc("GetSystemPowerStatus")

// batteryNow: whether this PC runs on its battery. One without a battery says it's plugged in, and so does one that doesn't know.
func batteryNow(context.Context) bool {
	var p struct { // SYSTEM_POWER_STATUS
		Line, Battery, Percent, Saver byte
		Left, Full                    uint32
	}
	ok, _, _ := powerStatus.Call(uintptr(unsafe.Pointer(&p)))
	return ok != 0 && p.Line == 0
}
