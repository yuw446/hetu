package main

import (
	"cmp"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// pretendPainter takes whatever is in the painter's folder for the right files, and a free graphics card, to rehearse the try below without them.
func pretendPainter(t *testing.T, dir string) {
	program, model, memory, load := painterProgram, painterModels, cardMemory, cardLoad
	t.Cleanup(func() { painterProgram, painterModels, cardMemory, cardLoad = program, model, memory, load })
	all := func(folder string) (files []painterFile) {
		there, _ := os.ReadDir(filepath.Join(dir, folder))
		for _, x := range there {
			info, _ := x.Info()
			sum, _ := sumOf(filepath.Join(dir, folder, x.Name()))
			files = append(files, painterFile{x.Name(), info.Size(), sum})
		}
		return files
	}
	painterProgram = all(programFolder)
	painterModels = []painterModel{{Name: lentModel, Steps: 4, Takes: 9 << 30, Files: all(modelsFolder)}}
	cardMemory = func() (uint64, bool) { return 24 << 30, true }
	cardLoad = func() (float64, bool) { return 0, true }
}

// TestLendForReal lends the real program to a pretend friend, through a pretend Hetu in this same process. Its settings, and what it keeps of a
// friend's, lie in a folder of its own that goes at the end. The painter's files are only read. The installed client isn't touched.
//
//	GOOS=windows go test -c -o try.exe . and there, with HETU_LENT_TRY set to a folder for the pictures: try.exe -test.v -test.run LendForReal
//
// HETU_LENT_PAINTER is the painter's folder, if it isn't the usual one. HETU_LENT_FULL=1 asks for something full screen as well.
func TestLendForReal(t *testing.T) {
	to := os.Getenv("HETU_LENT_TRY")
	if to == "" {
		t.Skip("only by hand")
	}
	base, err := os.UserCacheDir()
	if err != nil {
		t.Fatal(err)
	}
	painter := cmp.Or(os.Getenv("HETU_LENT_PAINTER"), filepath.Join(base, "Hetu client", "painter"))
	usual := painterDir
	painterDir = func() (string, error) { return painter, nil }
	t.Cleanup(func() { painterDir = usual })
	if os.Getenv("HETU_LENT_PRETEND") != "" {
		pretendPainter(t, painter)
	}
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	m, _ := painterCalled(lentModel)
	if why := painterThere(m); why != "" {
		t.Fatal(why)
	}
	if gameOn() {
		t.Fatal("something fills the screen, so nothing was tried")
	}
	free := func() float64 { b, _ := cardMemory(); return float64(b) / (1 << 30) }
	load, known := cardLoad()
	before := free()
	t.Logf("The card: %.1f GB free, %.0f%% at work (known: %v)", before, load*100, known)
	running := func() string {
		b, err := exec.Command("tasklist", "/fi", "imagename eq sd-cli.exe", "/fo", "csv", "/nh").Output()
		if err != nil {
			return err.Error()
		}
		if strings.Contains(string(b), "sd-cli") {
			return "sd-cli runs"
		}
		return ""
	}
	if x := running(); x != "" {
		t.Logf("before anything: %s", x)
	}

	h, _ := fileBoxAt(t, func(s *Settings) {
		s.Lend = &Lend{Term: oneTerm}
		s.Shared = []Shared{{ID: "klein", Place: painterPlace, Model: lentModel, Kind: kindPicture}}
	})
	n := 0
	lend := func(change func(map[string]any)) string { n++; return h.lend(n, change) }
	until := func(what string, f func() bool) {
		t.Helper()
		for end := time.Now().Add(6 * time.Minute); !f(); time.Sleep(20 * time.Millisecond) {
			if time.Now().After(end) {
				t.Fatalf("never: %s", what)
			}
		}
	}
	over := func(job string) (s said) {
		t.Helper()
		until("the end of "+job, func() bool {
			h.with(func() {
				for _, x := range h.says {
					if x.Job == job && x.last() {
						s = x
					}
				}
			})
			return s.last()
		})
		return s
	}
	made := func(name, job string) string {
		t.Helper()
		began := time.Now()
		if s := over(job); s.Error != "" {
			t.Fatalf("%s: %+v", name, s)
		}
		text := h.gotText(job)
		t.Logf("%s: %.1f s", name, time.Since(began).Seconds())
		b, _ := base64.StdEncoding.DecodeString(text)
		if _, err := opened(b, "jpeg"); err != nil {
			t.Errorf("%s: %v", name, err)
		}
		if err := os.WriteFile(filepath.Join(to, name+".jpg"), b, 0o600); err != nil {
			t.Error(err)
		}
		return text
	}
	underWay := func() {
		t.Helper()
		dir, _ := paintingsDir()
		until("a friend's picture to begin", func() bool {
			all, _ := os.ReadDir(dir)
			return len(all) > 0 && h.now().Lent == "Mei"
		})
		time.Sleep(1500 * time.Millisecond) // well inside the program's work
	}
	ends := func(what, job string, want lentNo, since time.Time) {
		t.Helper()
		s := over(job)
		t.Logf("%s: ended after %.1f s", what, time.Since(since).Seconds())
		if s.Error != string(want) {
			t.Errorf("%s: %+v", what, s)
		}
		until("the program to go", func() bool { return running() == "" })
		until("the memory to come back", func() bool { return free() > before-1.5 })
	}

	first := made("words", lend(func(q map[string]any) { q["words"] = "A red teapot on a white table, plain grey background. Photo." }))
	made("words again", lend(func(q map[string]any) { q["words"] = "A red teapot on a white table, plain grey background. Photo." })) // the files are known now
	made("with a picture", lend(func(q map[string]any) {
		q["words"], q["pictures"] = "The red teapot from image 1 in a green garden. Photo.", []string{first, pngOf(plainPicture(300, 200))}
	}))

	kept, dir := keptLent(), ""
	if len(kept) != 3 {
		t.Fatal(kept)
	}
	dir, _ = lentDir()
	for _, at := range []string{dir, filepath.Join(dir, kept[0]), filepath.Join(dir, kept[0], "made.jpg")} {
		b, err := exec.Command("icacls", at).CombinedOutput()
		text := strings.TrimSpace(strings.ReplaceAll(string(b), at, filepath.Base(at)))
		who := strings.Count(text, ":(")
		if name := os.Getenv("USERNAME"); name != "" { // the result may be shown to others
			text = strings.ReplaceAll(text, name, "<me>")
		}
		t.Logf("who may open it:\n%s", text)
		if err != nil || who != 2 || !strings.Contains(text, "SYSTEM:") {
			t.Errorf("not only this account and Windows: %d, %v", who, err)
		}
	}
	if words := inFolder(t, kept[0], "words.txt"); !strings.HasPrefix(words, "For Mei") {
		t.Errorf("%q", words)
	}

	up := filepath.Dir(dir)
	slashed := strings.ReplaceAll(up, `\`, "/")
	linux := slashed
	if drive, rest, ok := strings.Cut(slashed, ":"); ok {
		linux = "/mnt/" + strings.ToLower(drive) + rest
	}
	for _, at := range []string{up, dir, "file:///" + strings.TrimPrefix(slashed, "/"), linux, "/" + strings.TrimPrefix(linux, "/mnt/"), up + ":/data:ro"} {
		if _, err := startServer(t.Context(), []string{"cmd", "/c", "echo", at}); err == nil || !holdsLent([]string{"cmd", at}) {
			t.Error("a tool's server would get it: " + at)
		}
	}
	if holdsLent([]string{"cmd", "/c", "npx", "-y", "some-server"}) {
		t.Error("an ordinary server is refused")
	}

	job := lend(nil)
	underWay()
	n++
	own, _ := json.Marshal(map[string]any{"prompt": "A plain wooden chair, plain grey background. Photo.", "width": 1024, "height": 1024, "images": []string{}})
	since := time.Now()
	h.down <- fmt.Sprintf(`{"type":"job","job":%q,"engine":"picture","id":"klein","request":%s}`, jobNo(n), own)
	mine := jobNo(n)
	if s := over(job); s.Error != string(lentNeeded) {
		t.Errorf("my own first: %+v", s)
	}
	t.Logf("my own first: the friend's ended after %.1f s", time.Since(since).Seconds())
	made("my own", mine)

	job = lend(nil)
	underWay()
	since = time.Now()
	h.halt <- "lent"
	ends("Stop This Picture", job, lentStopped, since)

	if os.Getenv("HETU_LENT_FULL") != "" {
		job = lend(nil)
		underWay()
		t.Log("NOW: something full screen, please")
		until("something full screen", func() bool { return gameOn() || over1(h, job) })
		ends("Something full screen", job, lentGame, time.Now())
		if s := over(lend(nil)); s.Error != string(lentGame) || !s.Offline {
			t.Errorf("one more, during it: %+v", s)
		}
		until("the screen to be free", func() bool { return !gameOn() })
	}

	job = lend(nil)
	underWay()
	since = time.Now()
	if err := alter(func(s *Settings) error { s.Lend.Term = ""; return nil }); err != nil {
		t.Fatal(err)
	}
	ends("Stop Lending", job, lentOff, since)
	if s := over(lend(nil)); s.Error != string(lentOff) || !s.Offline {
		t.Errorf("after Stop Lending: %+v", s)
	}

	if err := sweepLent(true); err != nil || len(keptLent()) != 0 {
		t.Error("Delete them now: ", err, keptLent())
	}
	t.Logf("The card: %.1f GB free at the end", free())
}

func over1(h *fileHetu, job string) (is bool) {
	h.with(func() {
		for _, x := range h.says {
			is = is || x.Job == job && x.last()
		}
	})
	return is
}
