package main

import (
	"context"
	"strings"
)

// batteryNow: whether this Mac runs on its battery. One without a battery says AC Power, and if it can't be read, it counts as plugged in.
func batteryNow(ctx context.Context) bool {
	text, err := says(ctx, "/usr/bin/pmset", "-g", "ps")
	return err == nil && strings.Contains(text, "'Battery Power'")
}
