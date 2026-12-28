//go:build !darwin

package main

import "fmt"

func main() { fmt.Println("This front is for a Mac. Elsewhere, run hetu-client by itself.") }
