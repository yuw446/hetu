//go:build app

package main

import "hetu-client-front/win"

// The Windows app: this same program, with an icon and windows around it. See ../client-front/README.md.
func init() {
	thisSystem = appSystem // only the app can put an update in place
	front = func() error {
		folder, err := settingsDir()
		if err != nil {
			return err
		}
		return win.Run(version, folder)
	}
}
