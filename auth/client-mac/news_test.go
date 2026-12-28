package main

import "testing"

func TestTheLinkInANotification(t *testing.T) {
	for id, want := range map[string]string{"3 https://hetu.example/?card=p-1": "https://hetu.example/?card=p-1", "3": "", "": ""} {
		if got := linkIn(id); got != want {
			t.Errorf("%q gave %q", id, got)
		}
	}
}
