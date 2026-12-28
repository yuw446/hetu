//go:build !darwin && !windows

package main

import "context"

func batteryNow(context.Context) bool { return false }
