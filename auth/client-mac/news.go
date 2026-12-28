package main

import "strings"

// linkIn is the address in a notification's own name, which begins with something random.
func linkIn(id string) string {
	_, link, _ := strings.Cut(id, " ")
	return link
}
