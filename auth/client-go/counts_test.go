package main

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
)

// slowEngine answers when it's let go.
type slowEngine struct {
	Engine
	begun, free chan struct{}
}

func (e slowEngine) Run(ctx context.Context, _ Settings, _ string, _ json.RawMessage, _ func(string)) (Done, error) {
	e.begun <- struct{}{}
	select {
	case <-e.free:
	case <-ctx.Done():
	}
	return Done{}, ctx.Err()
}

// A front asks before it breaks off answers, so those that wait count too, until Hetu has them.
func TestLineIsCounted(t *testing.T) {
	was := engines[kindPicture]
	e := slowEngine{was, make(chan struct{}, 9), make(chan struct{})}
	engines[kindPicture] = e
	t.Cleanup(func() { engines[kindPicture] = was }) // after the box is closed, so nothing uses it any more
	h, _, _, stop, state := askBox(t, "")
	job := func(n int) {
		h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":%q,"id":"x","request":{}}`, jobNo(n), kindPicture)
	}
	for n := range 3 {
		job(n)
	}
	wait(t, "three", func() bool { return state().Line == 3 })
	<-e.begun
	job(1)                                                      // said again
	h.down <- fmt.Sprintf(`{"type":"stop","job":%q}`, jobNo(2)) // one that waits
	wait(t, "one stopped", func() bool { return state().Line == 2 })
	e.free <- struct{}{}
	<-e.begun
	wait(t, "one done", func() bool { return state().Line == 1 })
	e.free <- struct{}{}
	wait(t, "none left", func() bool { return state().Line == 0 })
	job(4)
	<-e.begun
	stop()
}
