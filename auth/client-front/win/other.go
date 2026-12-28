//go:build !windows

package win

import (
	"errors"
	"os"
)

// Run is only for Windows.
func Run(_, _ string) error { return errors.New("This app is for Windows.") }

// openToRead has more to it on Windows.
func openToRead(file string) (*os.File, error) { return os.Open(file) }
