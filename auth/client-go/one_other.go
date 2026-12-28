//go:build !windows

package main

import (
	"context"
	"errors"
)

var errRunning = errors.New("The Hetu client runs already on this computer.")

// onlyOne: elsewhere, Hetu itself tells the older of two to stop.
func onlyOne(ctx context.Context, _ bool) (context.Context, func(), error) {
	return ctx, func() {}, nil
}
