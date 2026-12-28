package main

import "os"

// markHere marks a file as one from the internet, in the second stream where browsers do. Windows asks before it runs one, and Office opens it to read only.
func markHere(file string) error {
	return os.WriteFile(file+":Zone.Identifier", []byte("[ZoneTransfer]\r\nZoneId=3\r\n"), 0o600)
}
