package main

import (
	"math"
	"testing"
	"time"
)

// flashesIn counts on its own way, not by the code under test: the most jumps in any second, a jump being a part whose light goes the
// other way by a tenth or more. Jumps of several parts in one picture are one, and two jumps are a flash.
func flashesIn(pictures [][]float64, beat time.Duration) float64 {
	n, most := len(pictures[0]), 0
	far, up := append([]float64{}, pictures[0]...), make([]bool, n)
	var at []time.Duration
	for k, p := range pictures {
		jumped, now := false, time.Duration(k)*beat
		for i, v := range p {
			if up[i] && v > far[i] || !up[i] && v < far[i] {
				far[i] = v
			} else if math.Abs(v-far[i]) >= 0.1 {
				up[i], far[i], jumped = !up[i], v, true
			}
		}
		if jumped {
			at = append(at, now)
		}
		for len(at) > 0 && now-at[0] >= time.Second {
			at = at[1:]
		}
		most = max(most, len(at))
	}
	return float64(most) / 2
}

// Parts of a strip that light up in turn are one flash after another for whoever sees it, however many parts there are.
func TestPartsTakingTurnsAreCalm(t *testing.T) {
	const blocks, beat = 80, 40 * time.Millisecond
	for _, parts := range []int{2, 3, 4, 5, 8} {
		for _, dark := range []float64{0, 0.5} { // how much of each part's time is dark
			c := newCalm(blocks)
			var pictures [][]float64
			for k := 0; k < 500; k++ {
				at, want := time.Duration(k)*beat, make([]led, blocks)
				for b := range want {
					part, level := float64(b*parts/blocks)/float64(parts), 0.02
					if math.Mod(at.Seconds()-part+10, 1) < (1-dark)/float64(parts) {
						level = 0.8
					}
					want[b][3] = byte(math.Round(255 * level))
				}
				shown, _ := c.pass(want, 1, time.Unix(1000, 0).Add(at))
				picture := make([]float64, parts)
				for b, l := range shown {
					picture[b*parts/blocks] += float64(l[3]) / 255 * float64(parts) / blocks
				}
				pictures = append(pictures, picture)
			}
			if f := flashesIn(pictures, beat); f > 1 {
				t.Errorf("%d parts, dark for %v: %v flashes a second", parts, dark, f)
			}
		}
	}
}
