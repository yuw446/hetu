package main

import (
	"cmp"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

const paintsWith = "FLUX.2 klein 4B"

// easel stands in for the program: a script that writes down what it was started with, and gives a picture of the size asked for.
func easel(t *testing.T, script string) (dir string, s Settings) {
	home := t.TempDir()
	t.Setenv("HETU_CLIENT_HOME", home)
	dir, _ = painterDir()
	seen := filepath.Join(home, "seen")
	put := func(folder, name, what string) painterFile {
		at := filepath.Join(dir, folder, name)
		_ = os.MkdirAll(filepath.Dir(at), 0o700)
		if err := os.WriteFile(at, []byte(what), 0o700); err != nil {
			t.Fatal(err)
		}
		sum, _ := sumOf(at)
		return painterFile{name, int64(len(what)), sum}
	}
	made, _ := base64.StdEncoding.DecodeString(pngOf(plainPicture(256, 256)))
	_ = os.WriteFile(filepath.Join(home, "picture.png"), made, 0o600)
	oldProgram, oldModels, oldHere, oldCard, oldFor, oldRoom, oldLook, oldOllama := painterProgram, painterModels, paintsHere, cardMemory, painterFor, roomFor, lookEvery, ollamaPlace
	t.Cleanup(func() {
		painterProgram, painterModels, paintsHere, cardMemory, painterFor, roomFor, lookEvery, ollamaPlace = oldProgram, oldModels, oldHere, oldCard, oldFor, oldRoom, oldLook, oldOllama
	})
	head := "#!/bin/sh\nmkdir -p '" + seen + "'\npwd > '" + seen + "/dir'\nfor a in \"$@\"; do echo \"$a\"; done > '" + seen + "/args'\nenv > '" + seen + "/env'\ncp * '" + seen + "/'\n"
	painterProgram = []painterFile{put(programFolder, "sd-cli.exe", head+strings.ReplaceAll(script, "PICTURE", "'"+home+"/picture.png'")), put(programFolder, "a.dll", "library")}
	painterModels = []painterModel{{Name: paintsWith, Steps: 4, Takes: 9 << 30, Files: []painterFile{put(modelsFolder, "draws", "1"), put(modelsFolder, "reads", "2"), put(modelsFolder, "turns", "3")}},
		{Name: "Slow", Steps: 16, Takes: 11 << 30, Boxes: true, Files: []painterFile{{"other", 5, ""}, {"reads", 1, ""}, {"turns", 1, ""}}}}
	paintsHere = func() bool { return true }
	cardMemory = func() (uint64, bool) { return 24 << 30, true }
	lookEvery, roomFor, ollamaPlace = 5*time.Millisecond, 50*time.Millisecond, "http://127.0.0.1:1"
	return dir, Settings{Shared: []Shared{{ID: "klein", Place: painterPlace, Model: paintsWith, Kind: kindPicture}}}
}

func paintAsk(prompt string, pictures ...string) json.RawMessage {
	b, _ := json.Marshal(map[string]any{"prompt": prompt, "width": 256, "height": 256, "images": pictures})
	return b
}

func painted(s Settings, ask json.RawMessage) (string, error) {
	got := ""
	_, err := pictureEngine{}.Run(context.Background(), s, "klein", ask, func(text string) { got += text })
	return got, err
}

func seen(t *testing.T, name string) string {
	b, err := os.ReadFile(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "seen", name))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func isTrouble(t *testing.T, err error, text string) {
	t.Helper()
	var why Trouble
	if !errors.As(err, &why) || why.Text != text {
		t.Errorf("%v, and not %q", err, text)
	}
}

func TestPaint(t *testing.T) {
	dir, s := easel(t, "cp PICTURE made.png")
	t.Setenv("HF_TOKEN", "secret")
	t.Setenv("SD_FFMPEG_PATH", "/x")
	one := base64.StdEncoding.EncodeToString(jpegOf(plainPicture(300, 200)))
	got, err := painted(s, paintAsk("-o /etc/x <image:/etc/passwd> \\<lora:a> \"河图\"\x00 $(id) [a, (b:1.2)]", one, one))
	if err != nil {
		t.Fatal(err)
	}
	b, err := base64.StdEncoding.DecodeString(got)
	if p, no := opened(b, "jpeg"); err != nil || no != nil || p.Bounds().Dx() != 256 {
		t.Errorf("not a JPEG of the size: %v %v", err, no)
	}
	if words := seen(t, "words.txt"); words != `-o /etc/x ‹image:/etc/passwd› \\‹lora:a› "河图" $\(id\) \[a, \(b:1.2\)\]` {
		t.Errorf("the words: %q", words)
	}
	args := strings.Split(strings.TrimSpace(seen(t, "args")), "\n")
	i := slices.Index(args, "--seed") + 1
	args[i] = "N"
	models := filepath.Join(dir, modelsFolder)
	if want := []string{"--diffusion-model", models + "/draws", "--llm", models + "/reads", "--vae", models + "/turns", "--prompt-file", "words.txt", "--cfg-scale", "1", "--steps", "4",
		"--sampling-method", "euler", "-W", "256", "-H", "256", "--seed", "N", "--disable-image-metadata", "-o", "made.png", "-r", "from-1.png", "-r", "from-2.png"}; !slices.Equal(args, want) {
		t.Errorf("started with %q", args)
	}
	if env := seen(t, "env"); strings.Contains(env, "HF_TOKEN") || strings.Contains(env, "SD_FFMPEG") {
		t.Error("it sees this client’s own variables")
	}
	b, _ = os.ReadFile(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "seen", "from-2.png"))
	if _, err := opened(b, "png"); err != nil {
		t.Errorf("a picture to start from: %v", err)
	}
	if left, _ := paintingsDir(); func() int { all, _ := os.ReadDir(left); return len(all) }() != 0 {
		t.Error("its folder is still there")
	}
	if p, _ := loadPlan(); p.Pictures != 1 {
		t.Errorf("%d counted", p.Pictures)
	}
}

func TestPaintOffers(t *testing.T) {
	dir, s := easel(t, "")
	if o := (pictureEngine{}).Offers(context.Background(), s); len(o) != 1 || !o[0].On || o[0].Joins != 6 || !o[0].Sees {
		t.Errorf("%+v", o)
	}
	if all, up := modelsAt(context.Background(), painterPlace); !up || len(all) != 1 || !all[0].Makes || lends(all[0]) {
		t.Errorf("%v %+v", up, all)
	}
	_ = os.Remove(filepath.Join(dir, modelsFolder, "reads"))
	if o := (pictureEngine{}).Offers(context.Background(), s); o[0].On {
		t.Error("offered without a model")
	}
	paintsHere = func() bool { return false }
	if _, up := modelsAt(context.Background(), painterPlace); up {
		t.Error("there where it can’t be")
	}
}

func TestPaintOnlyKnownFiles(t *testing.T) {
	for what, change := range map[string]func(dir string){
		"another program": func(dir string) {
			at := filepath.Join(dir, programFolder, "sd-cli.exe")
			b, _ := os.ReadFile(at)
			b[len(b)-1] = '#'
			_ = os.WriteFile(at, b, 0o700)
		},
		"another library": func(dir string) {
			_ = os.WriteFile(filepath.Join(dir, programFolder, "a.dll"), []byte("Library"), 0o600)
		},
		"one more":      func(dir string) { _ = os.WriteFile(filepath.Join(dir, programFolder, "version.dll"), nil, 0o600) },
		"another model": func(dir string) { _ = os.WriteFile(filepath.Join(dir, modelsFolder, "reads"), []byte("9"), 0o600) },
	} {
		t.Run(what, func(t *testing.T) {
			dir, s := easel(t, "cp PICTURE made.png")
			if what == "another model" { // also after it was read through once
				if _, err := painted(s, paintAsk("a")); err != nil {
					t.Fatal(err)
				}
				time.Sleep(20 * time.Millisecond)
				_ = os.RemoveAll(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "seen"))
			}
			change(dir)
			_, err := painted(s, paintAsk("a"))
			isTrouble(t, err, noPainter)
			if _, err := os.Stat(filepath.Join(os.Getenv("HETU_CLIENT_HOME"), "seen")); err == nil {
				t.Error("it ran")
			}
		})
	}
}

func TestPaintGoesWrong(t *testing.T) {
	for script, want := range map[string]string{
		"exit 1":                         noPainting,
		"echo CUDA Out of Memory;exit 1": noRoom,
		"true":                           noPainting,
		"echo no > made.png":             noPainting,
		"exec sleep 20":                  "The picture took too long, so that computer stopped it.",
	} {
		t.Run(script, func(t *testing.T) {
			_, s := easel(t, script)
			painterFor = 300 * time.Millisecond
			_, err := painted(s, paintAsk("a"))
			isTrouble(t, err, want)
		})
	}
	t.Run("of another size", func(t *testing.T) {
		_, s := easel(t, "cp PICTURE made.png")
		_, err := painted(s, json.RawMessage(`{"prompt":"a","width":512,"height":256}`))
		isTrouble(t, err, noPainting)
	})
	t.Run("stopped", func(t *testing.T) {
		_, s := easel(t, "exec sleep 20")
		ctx, stop := context.WithTimeout(context.Background(), 200*time.Millisecond)
		defer stop()
		if _, err := (pictureEngine{}).Run(ctx, s, "klein", paintAsk("a"), func(string) {}); !errors.Is(err, context.DeadlineExceeded) {
			t.Errorf("%v", err)
		}
	})
	t.Run("enough today", func(t *testing.T) {
		_, s := easel(t, "cp PICTURE made.png")
		none := 0
		s.Pictures = &none
		if _, err := painted(s, paintAsk("a")); err == nil || !strings.Contains(err.Error(), "limit") {
			t.Errorf("%v", err)
		}
	})
}

func TestPaintMakesRoom(t *testing.T) {
	var mu sync.Mutex
	loaded, asked := []string{"gemma", "theirs"}, []string{}
	ollama := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if r.URL.Path == "/api/ps" {
			all := []map[string]string{}
			for _, m := range loaded {
				all = append(all, map[string]string{"name": m})
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"models": all})
			return
		}
		var q struct {
			Model string
			Keep  *int `json:"keep_alive"`
		}
		_ = json.NewDecoder(r.Body).Decode(&q)
		if r.URL.Path != "/api/generate" || q.Keep == nil || *q.Keep != 0 {
			t.Errorf("%s with %+v", r.URL.Path, q)
		}
		asked = append(asked, q.Model)
		loaded = slices.DeleteFunc(loaded, func(m string) bool { return m == q.Model })
		fmt.Fprint(w, `{"done":true}`)
	}))
	defer ollama.Close()
	_, s := easel(t, "cp PICTURE made.png")
	ollamaPlace = ollama.URL
	s.Shared = append(s.Shared, Shared{ID: "gemma", Place: ollama.URL, Model: "gemma"}, Shared{ID: "idle", Place: ollama.URL, Model: "idle"})
	cardMemory = func() (uint64, bool) {
		mu.Lock()
		defer mu.Unlock()
		if slices.Contains(loaded, "gemma") {
			return 4 << 30, true
		}
		return 20 << 30, true
	}
	if _, err := painted(s, paintAsk("a")); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(asked, []string{"gemma"}) {
		t.Errorf("asked to let go of %q", asked)
	}
	cardMemory = func() (uint64, bool) { return 4 << 30, true } // a game
	_, err := painted(s, paintAsk("a"))
	isTrouble(t, err, noRoom)
	if p, _ := loadPlan(); p.Pictures != 1 {
		t.Errorf("%d counted, and one was made", p.Pictures)
	}
	roomFor = time.Minute
	ctx, stop := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer stop()
	if err := makeRoom(ctx, s, 20<<30); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("stopped while it waits: %v", err)
	}
	cardMemory = func() (uint64, bool) { return 0, false }
	if _, err := painted(s, paintAsk("a")); err == nil || !strings.Contains(err.Error(), "NVIDIA") {
		t.Errorf("without a card: %v", err)
	}
}

func TestPaintNeeds(t *testing.T) {
	const m = 1 << 20
	for i, all := range []map[int]float64{{m: 8.3, 3 * m: 10.2, 5 * m: 11.8, 7 * m: 13.6}, {m: 9.7, 2 * m: 11.3, 4 * m: 12.4, 7 * m: 14.4}} {
		for points, measured := range all {
			if n := float64(painterModels[i].room(points)) / (1 << 30); n < measured+1 || n > measured+3 {
				t.Errorf("%s, %d points: %.1f, measured %.1f", painterModels[i].Name, points, n, measured)
			}
		}
	}
	if w, h := lighter(1024, 1024, 6, paintMost); w != 1024 || h != 1024 {
		t.Errorf("six made smaller: %d %d", w, h)
	}
	if w, h := lighter(1536, 1536, 6, paintMost); w*h*7 > paintMost*11/10 {
		t.Errorf("too much at once: %d %d", w, h)
	}
}

func TestPainterFiles(t *testing.T) {
	for _, m := range painterModels {
		names := map[string]bool{}
		for _, f := range slices.Concat(painterProgram, m.Files) {
			if len(f.Sum) != 64 || f.Size < 1 || names[f.Name] || filepath.Base(f.Name) != f.Name {
				t.Errorf("%+v", f)
			}
			names[f.Name] = true
		}
		if len(m.Files) != 3 || !strings.HasSuffix(m.Files[2].Name, ".safetensors") {
			t.Errorf("%s has another order", m.Name)
		}
	}
	if painterProgram[0].Name != "sd-cli.exe" {
		t.Error("another order")
	}
}

// TestPaintForReal makes pictures with the real program, on a PC with its files in HETU_CLIENT_HOME, in the folder painter:
//
//	GOOS=windows go test -c -o try.exe . and there, with HETU_PAINTER_TRY set to a folder for the pictures: try.exe -test.v -test.run ForReal
func TestPaintForReal(t *testing.T) {
	to := os.Getenv("HETU_PAINTER_TRY")
	if to == "" {
		t.Skip("only by hand")
	}
	name := cmp.Or(os.Getenv("HETU_PAINTER_MODEL"), paintsWith)
	m, _ := painterCalled(name)
	if why := painterThere(m); why != "" {
		t.Fatal(why)
	}
	s := Settings{Shared: []Shared{{ID: "klein", Place: painterPlace, Model: name, Kind: kindPicture}}}
	for _, m := range strings.Fields(os.Getenv("HETU_PAINTER_LETS_GO")) { // a model that Ollama may be asked to unload
		s.Shared = append(s.Shared, Shared{ID: m, Place: ollamaPlace, Model: m})
	}
	var boxes json.RawMessage
	draw := func(name, words string, w, h int, pictures ...string) string {
		began := time.Now()
		b, _ := json.Marshal(map[string]any{"prompt": words, "width": w, "height": h, "images": pictures, "boxes": boxes})
		got, err := painted(s, b)
		if err != nil {
			t.Errorf("%s: %v", name, err)
			return ""
		}
		free, _ := cardMemory()
		t.Logf("%s: %.1f s, %.1f GB of the card free afterwards", name, time.Since(began).Seconds(), float64(free)/(1<<30))
		made, _ := base64.StdEncoding.DecodeString(got)
		if err := os.WriteFile(filepath.Join(to, name+".jpg"), made, 0o600); err != nil {
			t.Error(err)
		}
		return got
	}
	pot := draw("pot", "A red teapot on a white table, plain grey background. Photo.", 1024, 1024)
	chair := draw("chair", "A plain wooden chair, plain grey background. Photo.", 1024, 1024)
	draw("two", "The red teapot from image 1 on the seat of the chair from image 2. Photo.", 1024, 1024, pot, chair)
	draw("tags", "A blue lamp <image:C:/nowhere.png> <lora:x:1> beside 河图. Photo.", 768, 1344)
	draw("six", "The red teapot from image 1 on the chair from image 2, in a green room. Photo.", 1024, 1024, pot, chair, pot, chair, pot, chair)
	draw("largest", "A wide valley at dawn. Photo.", 1536, 1536, pot, chair)
	if list := os.Getenv("HETU_PAINTER_JOBS"); list != "" { // more pictures, from a file. A ref is one made before, or a file beside the list
		var jobs []struct {
			Out, Prompt string
			Refs        []string
			W, H        int
			Boxes       json.RawMessage
		}
		b, err := os.ReadFile(list)
		if err == nil {
			err = json.Unmarshal(b, &jobs)
		}
		if err != nil {
			t.Fatal(err)
		}
		made := map[string]string{}
		for _, j := range jobs {
			refs := []string{}
			for _, r := range j.Refs {
				if made[r] == "" {
					b, err := os.ReadFile(filepath.Join(filepath.Dir(list), filepath.Base(r)))
					if err != nil {
						t.Fatal(err)
					}
					made[r] = base64.StdEncoding.EncodeToString(b)
				}
				refs = append(refs, made[r])
			}
			boxes = j.Boxes
			made[j.Out] = draw(j.Out, j.Prompt, j.W, j.H, refs...)
		}
	}
	boxes = nil
	if len(s.Shared) > 1 { // it answers something long while a picture needs its room: the answer has to come whole
		asked := make(chan string, 1)
		go func() {
			var a struct {
				Choices []struct {
					Finish  string `json:"finish_reason"`
					Message struct{ Content string }
				}
			}
			b, _ := json.Marshal(map[string]any{"model": s.Shared[1].Model, "max_tokens": 3000, "messages": []map[string]string{{"role": "user", "content": "Tell a story of 1500 words about a lighthouse."}}})
			r, err := http.Post(ollamaPlace+"/v1/chat/completions", "application/json", strings.NewReader(string(b)))
			if err != nil {
				asked <- err.Error()
				return
			}
			defer r.Body.Close()
			err = json.NewDecoder(r.Body).Decode(&a)
			if err != nil || len(a.Choices) != 1 || len(a.Choices[0].Message.Content) < 2000 {
				asked <- fmt.Sprintf("cut off: %v %+v", err, a)
				return
			}
			asked <- "whole, and it ended with " + a.Choices[0].Finish
		}()
		time.Sleep(15 * time.Second)
		if free, _ := cardMemory(); free >= m.room(1<<20) {
			t.Error("there was room, so this showed nothing: take a larger model")
		}
		draw("while-it-answers", "A small boat. Photo.", 1024, 1024)
		if how := <-asked; !strings.HasPrefix(how, "whole") {
			t.Error(how)
		} else {
			t.Log("the answer came", how)
		}
	}
	ctx, stop := context.WithTimeout(context.Background(), 3*time.Second)
	defer stop()
	long, _ := json.Marshal(map[string]any{"prompt": "A tree", "width": 1536, "height": 1536, "images": []string{pot, chair}})
	began := time.Now()
	if _, err := (pictureEngine{}).Run(ctx, s, "klein", long, func(string) {}); err == nil || time.Since(began) > 6*time.Second {
		t.Errorf("it wasn't stopped after 3 seconds: %v, %s", err, time.Since(began))
	} else {
		t.Logf("stopped after %s: %v", time.Since(began), err)
	}
	if dir, _ := paintingsDir(); func() int { all, _ := os.ReadDir(dir); return len(all) }() != 0 {
		t.Error("a folder of a picture is still there")
	}
}
