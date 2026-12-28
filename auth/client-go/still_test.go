//go:build unix

package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

func init() {
	asStill = func() bool {
		if len(os.Args) > 2 && os.Args[1] == tiedWord {
			kindly = 300 * time.Millisecond
			if tied(os.Args[2:]) != nil {
				os.Exit(1)
			}
			return true
		}
		if len(os.Args) > 5 && os.Args[1] == "--background" && os.Getenv("HETU_STILL") != "" {
			pretendStill(os.Args[2:])
		}
		return false
	}
}

// pretendStill is started as Blender is for one picture. The second line of the file says how it does.
func pretendStill(args []string) {
	at := slices.IndexFunc(args, func(a string) bool { return strings.HasSuffix(a, ".blend") })
	b, _ := os.ReadFile(args[at])
	_, does, _ := strings.Cut(string(b), "\n")
	out := strings.Replace(args[slices.Index(args, "--render-output")+1], "####", "0012", 1)
	if told := os.Getenv("HOME"); told != "" {
		_ = os.WriteFile(filepath.Join(told, "told"), []byte(strings.Join(args, "\n")+"\n"+strings.Join(os.Environ(), "\n")), 0o600)
		_ = os.WriteFile(filepath.Join(told, "pid"), []byte(strconv.Itoa(os.Getpid())), 0o600)
	}
	fmt.Println(`hetu:{"no":["a made-up thing"]}`) // a file can't speak for the script
	switch does {
	case "hangs":
		time.Sleep(time.Minute)
	case "refused":
		no, _ := json.Marshal(map[string]any{"no": []string{"a linked file (secret-name.blend)", "a cache on disk (Smoke)", "ask Hetu for more (x)"}})
		fmt.Printf("%s%s\n", os.Getenv("HETU_SIGN"), no)
		os.Exit(1)
	case "fails":
		fmt.Println("secret: /Users/someone")
		os.Exit(1)
	case "nothing":
		os.Exit(0)
	case "link":
		_ = os.Symlink("/etc/hostname", out+".png")
		os.Exit(0)
	}
	p := image.NewRGBA(image.Rect(0, 0, 64, 36))
	f, _ := os.Create(out + ".png")
	_ = png.Encode(f, p)
	_ = f.Close()
	os.Exit(0)
}

func stillBox(t *testing.T, change func(*Settings)) (*fileHetu, *pretendMac, string) {
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	home := t.TempDir()
	t.Setenv("HOME", home)
	me, _ := os.Executable()
	wasHere, wasAt, wasStart, wasKindly, wasFree := stillsHere, blenderAt, startStill, kindly, stillFree
	stillsHere, blenderAt, startStill, stillFree = func() bool { return true }, func(Program) string { return me }, startWatched, 0
	kindly = 300 * time.Millisecond
	t.Cleanup(func() {
		stillsHere, blenderAt, startStill, kindly, stillFree = wasHere, wasAt, wasStart, wasKindly, wasFree
	})
	h, m := fileBoxAt(t, func(s *Settings) {
		s.May = []string{"open", kindRender}
		change(s)
	})
	return h, m, home
}

func (h *fileHetu) still(n int, name string, b []byte) string {
	h.with(func() { h.files[jobNo(n)] = b })
	r, _ := json.Marshal(map[string]any{"name": name, "size": len(b), "sum": sum(b)[:32]})
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"still","id":"blender","request":%s}`, jobNo(n), r)
	return jobNo(n)
}

// text is all that was said of a job in words.
func (h *fileHetu) text(job string) (text string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, s := range h.says {
		if s.Job == job {
			text += s.Text
		}
	}
	return text
}

func alive(pid int) bool {
	b, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid)) // one that ended and that nobody asked after is a Z
	if err != nil {
		return syscall.Kill(pid, 0) == nil && os.IsNotExist(err) && !dirThere("/proc/1")
	}
	return !bytes.Contains(b, []byte(") Z "))
}

func dirThere(at string) bool { _, err := os.Stat(at); return err == nil }

func pidIn(t *testing.T, home string) (pid int) {
	t.Helper()
	wait(t, "Blender", func() bool {
		b, _ := os.ReadFile(filepath.Join(home, "pid"))
		pid, _ = strconv.Atoi(string(b))
		return pid > 1
	})
	return pid
}

func TestStill(t *testing.T) {
	h, _, home := stillBox(t, func(*Settings) {})
	job := h.still(1, "../River/Chart.blend", blend("\nfine"))
	if s := h.end(t, job); !s.Done {
		t.Fatalf("%+v", s)
	}
	b, err := base64.StdEncoding.DecodeString(h.text(job))
	if err != nil {
		t.Fatal(err)
	}
	if p, err := jpeg.Decode(bytes.NewReader(b)); err != nil || p.Bounds().Dx() != 64 || p.Bounds().Dy() != 36 {
		t.Fatal(err)
	}
	q := h.asked[0]
	if !q.Still || q.File != "RiverChart.blend" || q.In != "Blender" {
		t.Errorf("%+v", q)
	}
	if now := h.now(); now.Still || now.File != "" || now.Rendering != "" {
		t.Errorf("%+v", now)
	}
	told, _ := os.ReadFile(filepath.Join(home, "told"))
	for _, want := range []string{"--factory-startup", "--offline-mode", "--disable-autoexec", "METAL", "HETU_STILL=1"} {
		if !strings.Contains(string(told), want) {
			t.Errorf("without %s", want)
		}
	}
	if strings.Contains(string(told), "hetu_pc_x") || strings.Contains(string(told), "HETU_CLIENT_HOME") {
		t.Error("it was told too much")
	}
	dir, _ := stillsDir()
	if left, _ := os.ReadDir(dir); len(left) != 0 {
		t.Errorf("%d folders stayed", len(left))
	}
}

func TestStillEnds(t *testing.T) {
	for does, want := range map[string]string{
		"refused": "doesn’t allow: a linked file, a cache on disk.",
		"fails":   "Its own words are in render.log",
		"nothing": "without a picture",
		"link":    "ordinary file",
	} {
		t.Run(does, func(t *testing.T) {
			h, _, _ := stillBox(t, func(*Settings) {})
			job := h.still(1, "a.blend", blend("\n"+does))
			if s := h.end(t, job); !strings.Contains(s.Error, want) || strings.Contains(s.Error, "secret") || h.text(job) != "" {
				t.Errorf("%q", s.Error)
			}
		})
	}
}

func TestStillNeedsAll(t *testing.T) {
	for name, x := range map[string]struct {
		change func(*Settings)
		mac    func(*pretendMac)
		reply  string
		file   string
		want   string
		asks   int
	}{
		"a no":            {reply: "no", file: "a.blend", want: "", asks: 1},
		"not switched on": {change: func(s *Settings) { delete(s.Open, "blender") }, file: "a.blend", want: "isn’t switched on"},
		"not paired":      {change: func(s *Settings) { s.May = []string{"open"} }, file: "a.blend", want: "isn’t switched on"},
		"another maker":   {mac: func(m *pretendMac) { m.broken = errNoFile }, file: "a.blend", want: "isn’t the one"},
		"old Blender":     {mac: func(m *pretendMac) { m.version = "5.2.9" }, file: "a.blend", want: "5.3.1"},
		"another kind":    {file: "a.png", want: "Only .blend"},
	} {
		t.Run(name, func(t *testing.T) {
			change := x.change
			if change == nil {
				change = func(*Settings) {}
			}
			h, m, home := stillBox(t, change)
			if x.reply != "" {
				h.with(func() { h.reply = x.reply })
			}
			if x.mac != nil {
				m.with(func() { x.mac(m) })
			}
			s := h.end(t, h.still(1, x.file, blend("\nfine")))
			if s.Error == "" || !strings.Contains(s.Error, x.want) {
				t.Errorf("%+v", s)
			}
			h.mu.Lock()
			defer h.mu.Unlock()
			if len(h.asked) != x.asks || h.gets != 0 || dirThere(filepath.Join(home, "told")) {
				t.Errorf("%d questions, %d files", len(h.asked), h.gets)
			}
		})
	}
}

var errNoFile = os.ErrNotExist

func TestStillStops(t *testing.T) {
	for name, stop := range map[string]func(h *fileHetu, job string){
		"at the computer": func(h *fileHetu, _ string) { h.halt <- "render" },
		"through Hetu":    func(h *fileHetu, job string) { h.down <- fmt.Sprintf(`{"type":"stop","job":%q}`, job) },
		"switched off":    func(*fileHetu, string) { _ = alter(func(s *Settings) error { delete(s.Open, "blender"); return nil }) },
		"the client ends": func(h *fileHetu, _ string) { h.stop(); h.stop = func() {} },
	} {
		t.Run(name, func(t *testing.T) {
			h, _, home := stillBox(t, func(*Settings) {})
			job := h.still(1, "a.blend", blend("\nhangs"))
			pid := pidIn(t, home)
			if name != "the client ends" && h.now().Rendering != "a.blend" {
				t.Errorf("%+v", h.now())
			}
			stop(h, job)
			wait(t, "Blender’s end", func() bool { return !alive(pid) })
		})
	}
}

func TestStillAlone(t *testing.T) {
	h, _, home := stillBox(t, func(*Settings) {})
	first := h.still(1, "a.blend", blend("\nhangs"))
	pidIn(t, home)
	if s := h.end(t, h.still(2, "b.blend", blend("\nfine"))); !strings.Contains(s.Error, "under way") {
		t.Errorf("%+v", s)
	}
	h.halt <- "render"
	if s := h.end(t, first); s.Error != "Stopped at that computer." {
		t.Errorf("%+v", s)
	}
}

// While the question waits, pictures can be made. Once Blender renders, they're told so.
func TestStillAndPictures(t *testing.T) {
	h, _, home := stillBox(t, func(*Settings) {})
	h.with(func() { h.reply = "" })
	picture := func(n int) string {
		h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"picture","id":"x","request":{}}`, jobNo(n))
		return h.end(t, jobNo(n)).Error
	}
	job := h.still(1, "a.blend", blend("\nhangs"))
	wait(t, "the question", func() bool { return h.now().Ask != 0 })
	if s := picture(2); !strings.Contains(s, "aren’t shared") { // it got as far as looking for who makes it
		t.Error(s)
	}
	h.halt <- fmt.Sprintf("once %d", h.now().Ask)
	pidIn(t, home)
	if s := picture(3); !strings.Contains(s, "Blender is rendering") {
		t.Error(s)
	}
	h.halt <- "render"
	h.end(t, job)
}

func TestStillFull(t *testing.T) {
	c := &client{ctx: t.Context(), jobs: map[string]*job{}}
	for i := range maxJobs {
		c.jobs[jobNo(100+i)] = &job{}
	}
	j := &job{id: jobNo(1)}
	c.takeStill(j)
	c.busy.Wait()
	if says, _ := c.next(); len(says) != 1 || !strings.Contains(says[0].Error, "things to do already") {
		t.Errorf("%+v", says)
	}
}

func TestStillDaily(t *testing.T) {
	h, _, _ := stillBox(t, func(*Settings) {})
	_ = changePlan(func(p *Plan) error { p.Stills = stillsDaily; return nil })
	if s := h.end(t, h.still(1, "a.blend", blend("\nfine"))); !strings.Contains(s.Error, "a day") || len(h.asked) != 0 {
		t.Errorf("%+v", s)
	}
}

// A client that is killed takes Blender along, by the watcher. A watcher that is killed is seen by the client.
func TestWatcher(t *testing.T) {
	was := kindly
	kindly = 300 * time.Millisecond
	defer func() { kindly = was }()
	start := func(t *testing.T) (c *exec.Cmd, release func(), pid int) {
		home := t.TempDir()
		c = exec.CommandContext(t.Context(), "/bin/sh", "-c", `trap "" TERM; echo $$ > "$0/pid"; while :; do sleep 0.1; done`, home)
		release, err := startWatched(c)
		if err != nil {
			t.Fatal(err)
		}
		wait(t, "the program", func() bool {
			b, _ := os.ReadFile(filepath.Join(home, "pid"))
			pid, _ = strconv.Atoi(strings.TrimSpace(string(b)))
			return pid > 1
		})
		return c, release, pid
	}
	t.Run("the pipe closes", func(t *testing.T) { // which is all the system does for a client killed with -9
		c, release, pid := start(t)
		defer release()
		_ = c.Cancel()
		wait(t, "its end", func() bool { return !alive(pid) })
		_ = c.Wait()
	})
	t.Run("the watcher is killed", func(t *testing.T) {
		c, release, pid := start(t)
		_ = syscall.Kill(c.Process.Pid, syscall.SIGKILL)
		_ = c.Wait()
		release()
		wait(t, "its end", func() bool { return !alive(pid) })
	})
	t.Run("in another's group", func(t *testing.T) {
		if syscall.Getpgrp() != os.Getpid() && tied([]string{"/bin/true"}) == nil {
			t.Error("it would end more than its own")
		}
	})
}

func TestLeftIn(t *testing.T) {
	all := "  12 /Applications/Blender.app/Contents/MacOS/Blender --background /U/me/Library/Hetu client/stills/ABC/a.blend\n" +
		"13 /Applications/Blender.app/Contents/MacOS/Blender /U/me/a.blend\n" +
		"14 /usr/bin/vim /U/me/Library/Hetu client/stills/ABC/a.blend\n" +
		"15 /App/hetu tied /Applications/Blender.app/Contents/MacOS/Blender /U/me/Library/Hetu client/stills/ABC/a.blend\n"
	got := leftIn(all, "/U/me/Library/Hetu client/stills", []string{"/Applications/Blender.app/Contents/MacOS/Blender", "/App/hetu tied"})
	if !slices.Equal(got, []string{"12", "15"}) {
		t.Error(got)
	}
}
