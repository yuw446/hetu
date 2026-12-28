package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"time"
)

// How this computer is doing, for the Performance page in Hetu's Settings: five numbers, or eight with a graphics card, every 5 minutes, only once someone switched that on
// here, and only to the main Hetu. Nothing here looks at which programs, files or windows there are, and nothing Hetu sends starts it.

// Figures is all that is ever sent. Sizes are in bytes.
type Figures struct {
	CPU     *float64 `json:"cpu,omitempty"` // 0 to 1, over a few seconds. Left out if it can't be read
	Mem     uint64   `json:"mem"`
	MemAll  uint64   `json:"memAll"`
	Disk    uint64   `json:"disk"`
	DiskAll uint64   `json:"diskAll"`

	// The graphics card, where it can be read: on Windows, one by NVIDIA.
	GPU     *float64 `json:"gpu,omitempty"` // 0 to 1, as CPU
	GMem    uint64   `json:"gmem,omitempty"`
	GMemAll uint64   `json:"gmemAll,omitempty"`
}

var (
	figuresEvery = 5 * time.Minute
	measure      = readFigures // the tests put their own here
	errNoFigures = errors.New("This computer’s figures can’t be read on this system yet. It works on a Mac, on Windows and on Linux.")
)

func (f Figures) fit() bool {
	return f.MemAll > 0 && f.Mem <= f.MemAll && f.DiskAll > 0 && f.Disk <= f.DiskAll && (f.CPU == nil || *f.CPU >= 0 && *f.CPU <= 1) &&
		(f.GPU == nil || *f.GPU >= 0 && *f.GPU <= 1 && f.GMemAll > 0 && f.GMem <= f.GMemAll)
}

// sendsFigures switches it on or off.
func sendsFigures(s Settings, args []string) error {
	if len(args) != 1 || args[0] != "on" && args[0] != "off" {
		return errors.New("Say figures on, or figures off.")
	}
	if args[0] == "on" && !hasFigures {
		return errNoFigures
	}
	s.Figures = args[0] == "on"
	if err := save(s); err != nil {
		return err
	}
	if s.Figures {
		show("Hetu gets this computer’s processor, memory and disk use, and an NVIDIA graphics card’s on Windows, every 5 minutes, as numbers. Never which programs, files or windows are open.")
	} else {
		show("Hetu gets no more figures from this computer. It keeps the ones it has.")
	}
	return nil
}

// figuresOn: whether it's switched on now, for the Hetu this line goes to.
func (c *client) figuresOn() bool {
	s, err := load()
	return err == nil && s.Figures && s.Token == c.to.Token
}

// watchFigures sends them for as long as the main line is there.
func (c *client) watchFigures() {
	var last time.Time
	for c.ctx.Err() == nil {
		c.rest(look)
		if !c.figuresOn() {
			last = time.Time{} // so it's sent at once when it's switched on again
			continue
		}
		c.mu.Lock()
		up := c.now.State == "connected"
		c.mu.Unlock()
		if !up || lights.asleep.Load() { // nobody to tell, or this Mac sleeps
			continue
		}
		if !last.IsZero() && time.Since(last) < figuresEvery {
			continue
		}
		last = time.Now()
		f, err := measure(c.ctx)
		if err != nil || !f.fit() || !c.figuresOn() { // it may have been switched off while it was measured
			continue
		}
		body, _ := json.Marshal(f)
		// An older Hetu says 404, and one that was just told says 429. Both only mean: not this time.
		if status, _ := post(c.ctx, c.to.Hetu+"/desk/client/figures", c.to.Token, body, &struct{}{}); status == http.StatusUnauthorized {
			c.end(errRemoved)
		}
	}
}

// says runs one of the system's own programs, by its full path, and gives what it prints.
func says(ctx context.Context, program string, args ...string) (string, error) {
	ctx, stop := context.WithTimeout(ctx, 30*time.Second)
	defer stop()
	run := exec.CommandContext(ctx, program, args...)
	run.Env = []string{"LC_ALL=C", "PATH=/usr/bin:/bin:/usr/sbin:/sbin"}
	run.Dir = os.TempDir()
	b, err := run.Output()
	return string(b), err
}

// busyIn finds how busy the processor was in what a Mac's iostat -c 2 prints. Under its two headings are two lines: the first is about
// the time since the Mac started, so it's the second that counts. Anything that looks different gives nothing.
func busyIn(text string) *float64 {
	lines := strings.Split(strings.TrimSpace(text), "\n")
	if len(lines) != 4 {
		return nil
	}
	heading, row := strings.Fields(lines[1]), strings.Fields(lines[3])
	at := slices.Index(heading, "us")
	if at < 0 || len(row) != len(heading) || len(heading) < at+3 || heading[at+1] != "sy" || heading[at+2] != "id" {
		return nil
	}
	sum := 0.0
	for _, word := range row[at : at+3] {
		n, err := strconv.ParseUint(word, 10, 8)
		if err != nil || n > 100 {
			return nil
		}
		sum += float64(n)
	}
	idle, _ := strconv.ParseFloat(row[at+2], 64)
	if sum < 97 || sum > 103 { // each is rounded by itself
		return nil
	}
	busy := 1 - idle/100
	return &busy
}

// usedIn adds up the memory in use from what a Mac's vm_stat prints, as Activity Monitor does: what programs hold and can't be
// thrown away, what the system holds, and what is compressed. Files kept in memory only to be quick don't count.
func usedIn(text string) (uint64, bool) {
	_, after, _ := strings.Cut(text, "page size of ")
	size, _, _ := strings.Cut(after, " ")
	page, err := strconv.ParseUint(size, 10, 32)
	if err != nil || page == 0 {
		return 0, false
	}
	pages := map[string]uint64{}
	for _, line := range strings.Split(text, "\n") {
		if name, n, ok := strings.Cut(line, ":"); ok {
			if v, err := strconv.ParseUint(strings.TrimSuffix(strings.TrimSpace(n), "."), 10, 48); err == nil {
				pages[strings.Trim(name, `"`)] = v
			}
		}
	}
	held, a := pages["Anonymous pages"]
	wired, b := pages["Pages wired down"]
	packed, c := pages["Pages occupied by compressor"]
	if !a || !b || !c {
		return 0, false
	}
	held -= min(held, pages["Pages purgeable"])
	return (held + wired + packed) * page, true
}
