package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// A stand-in for Draw Things. It's as strict as the app is said to be, and answers as how says.
type drawer struct {
	*httptest.Server
	mu    sync.Mutex
	how   string
	asked []map[string]any
	went  chan bool // closed: a slow one is finished
}

func (d *drawer) set(how string) { d.mu.Lock(); d.how = how; d.mu.Unlock() }
func (d *drawer) times() int     { d.mu.Lock(); defer d.mu.Unlock(); return len(d.asked) }

func plainPicture(w, h int) image.Image {
	p := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := range p.Pix {
		p.Pix[i] = 200
	}
	return p
}
func pngOf(p image.Image) string {
	var b bytes.Buffer
	_ = png.Encode(&b, p)
	return base64.StdEncoding.EncodeToString(b.Bytes())
}
func jpegOf(p image.Image) []byte {
	var b bytes.Buffer
	_ = jpeg.Encode(&b, p, nil)
	return b.Bytes()
}

// hugePNG says it's 60,000 by 60,000, in a few bytes.
func hugePNG() string {
	b, _ := base64.StdEncoding.DecodeString(pngOf(plainPicture(1, 1)))
	binary.BigEndian.PutUint32(b[16:], 60_000)
	binary.BigEndian.PutUint32(b[20:], 60_000)
	binary.BigEndian.PutUint32(b[29:], crc32.ChecksumIEEE(b[12:29]))
	return base64.StdEncoding.EncodeToString(b)
}

func draws(t *testing.T) *drawer {
	d := &drawer{went: make(chan bool)}
	d.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		d.mu.Lock()
		how := d.how
		d.mu.Unlock()
		switch r.URL.Path {
		case "/sdapi/v1/options":
			switch how {
			case "other":
				fmt.Fprint(w, `{"sd_model_checkpoint":"x","model":"y"}`)
			case "none":
				fmt.Fprint(w, `{"model":""}`)
			default:
				fmt.Fprint(w, `{"model":"flux.ckpt","prompt":"private"}`)
			}
			return
		case "/sdapi/v1/txt2img", "/sdapi/v1/img2img":
		default:
			http.NotFound(w, r)
			return
		}
		var q map[string]any
		_ = json.NewDecoder(r.Body).Decode(&q)
		d.mu.Lock()
		d.asked = append(d.asked, q)
		d.mu.Unlock()
		if from, _ := q["init_images"].([]any); len(from) == 1 {
			b, _ := base64.StdEncoding.DecodeString(from[0].(string))
			if is, _, err := image.DecodeConfig(bytes.NewReader(b)); err != nil || float64(is.Width) != q["width"] || float64(is.Height) != q["height"] {
				w.WriteHeader(422)
				fmt.Fprint(w, `{"error":"HTTPException","detail":"init_images width doesn't match"}`)
				return
			}
		}
		answer := func(s string) { fmt.Fprintf(w, `{"images":[%q,"second"]}`, s) }
		switch how {
		case "refuses":
			w.WriteHeader(422)
			fmt.Fprint(w, `{"error":"HTTPException","detail":"Unrecognized keys"}`)
		case "words":
			answer(base64.StdEncoding.EncodeToString([]byte("<svg onload=alert(1)>")))
		case "huge":
			answer(hugePNG())
		case "passes":
			answer(base64.StdEncoding.EncodeToString(passes(maxPasses + 1)))
		case "empty":
			fmt.Fprint(w, `{"images":[]}`)
		case "away":
			http.Redirect(w, r, "http://127.0.0.1:1/", http.StatusTemporaryRedirect)
		case "endless":
			_, _ = io.WriteString(w, `{"images":["`)
			for piece := strings.Repeat("A", 1<<20); ; {
				if _, err := io.WriteString(w, piece); err != nil {
					return
				}
			}
		case "slow":
			<-d.went
			answer(pngOf(plainPicture(8, 8)))
		default:
			answer(pngOf(plainPicture(int(q["width"].(float64)), int(q["height"].(float64)))))
		}
	}))
	t.Cleanup(d.Close)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	return d
}

func (d *drawer) shared() Settings {
	return Settings{Shared: []Shared{{ID: "draw", Place: d.URL, Model: drawThings, Sees: true, Kind: kindPicture}}}
}

func (d *drawer) make(s Settings, request string) (string, error) {
	said := ""
	_, err := pictureEngine{}.Run(context.Background(), s, "draw", json.RawMessage(request), func(t string) { said += t })
	return said, err
}

func TestPicture(t *testing.T) {
	d := draws(t)
	said, err := d.make(d.shared(), `{"prompt":"a boat","width":500,"height":9999,"model":"other","path":"/etc/passwd","url":"http://x","batch_count":9,"steps":900}`)
	if err != nil {
		t.Fatal(err)
	}
	b, err := base64.StdEncoding.DecodeString(said)
	if err != nil {
		t.Fatal(err)
	}
	is, kind, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil || kind != "jpeg" || is.Width != 512 || is.Height != mostSide {
		t.Errorf("%s of %d by %d, %v", kind, is.Width, is.Height, err)
	}
	keys := []string{}
	for k := range d.asked[0] {
		keys = append(keys, k)
	}
	if slices.Sort(keys); !slices.Equal(keys, []string{"batch_count", "height", "prompt", "seed", "width"}) || d.asked[0]["batch_count"] != 1.0 {
		t.Errorf("nothing else goes to the app: %v", d.asked[0])
	}
	if _, err := d.make(d.shared(), `{"prompt":"a boat"}`); err != nil || d.asked[1]["seed"] == d.asked[0]["seed"] || d.asked[1]["width"] != float64(leastSide) {
		t.Errorf("another seed each time, and never smaller than %d: %v %v", leastSide, d.asked[1], err)
	}
	start := base64.StdEncoding.EncodeToString(jpegOf(plainPicture(700, 300)))
	if _, err := d.make(d.shared(), `{"prompt":"as a painting","width":512,"height":512,"image":"`+start+`"}`); err != nil || d.asked[2]["init_images"] == nil {
		t.Errorf("a picture to start from is made to fit: %v", err)
	}
}

// passes is a picture whose JPEG goes over all of it n times.
func passes(n int) []byte {
	b := jpegOf(plainPicture(8, 8))
	at := bytes.Index(b, []byte{0xff, 0xda})
	return slices.Concat(b[:at], bytes.Repeat(b[at:len(b)-2], n), b[len(b)-2:])
}

func TestPictureRefuses(t *testing.T) {
	d := draws(t)
	if _, err := opened(passes(maxPasses), "jpeg"); err != nil {
		t.Errorf("%d passes are allowed: %v", maxPasses, err)
	}
	big, _ := base64.StdEncoding.DecodeString(base64.StdEncoding.EncodeToString(jpegOf(plainPicture(8, 8))))
	i := bytes.Index(big, []byte{0xff, 0xc0}) // where a JPEG says how large it is
	binary.BigEndian.PutUint16(big[i+5:], 60_000)
	binary.BigEndian.PutUint16(big[i+7:], 60_000)
	for what, request := range map[string]string{
		"no words":         `{"prompt":" "}`,
		"too many":         `{"prompt":"` + strings.Repeat("x", maxPrompt+1) + `"}`,
		"an address":       `{"prompt":"x","image":"http://127.0.0.1/a.jpg"}`,
		"a PNG":            `{"prompt":"x","image":"` + pngOf(plainPicture(8, 8)) + `"}`,
		"a huge picture":   `{"prompt":"x","image":"` + base64.StdEncoding.EncodeToString(big) + `"}`,
		"too many passes":  `{"prompt":"x","image":"` + base64.StdEncoding.EncodeToString(passes(maxPasses+1)) + `"}`,
		"too many bytes":   `{"prompt":"x","image":"` + strings.Repeat("AAAA", maxStart/3+1) + `"}`,
		"something else":   `[]`,
		"a list of images": `{"prompt":"x","image":["a"]}`,
	} {
		var why Trouble
		if _, err := d.make(d.shared(), request); !errors.As(err, &why) || !why.Offline || d.times() > 0 {
			t.Errorf("%s: %v", what, err)
		}
	}
	// Sharing a model isn't sharing pictures, even under the same name, and the other way round.
	s := Settings{Shared: []Shared{{ID: "draw", Place: d.URL, Model: "small"}}}
	if _, err := d.make(s, `{"prompt":"x"}`); err == nil || d.times() > 0 || len(pictureEngine{}.Offers(context.Background(), s)) > 0 {
		t.Errorf("not shared: %v", err)
	}
	if _, err := (modelEngine{}).Run(context.Background(), d.shared(), "draw", json.RawMessage(`{"messages":[{"role":"user","content":"x"}]}`), func(string) {}); err == nil || len(modelEngine{}.Offers(context.Background(), d.shared())) > 0 {
		t.Errorf("a program for pictures isn't asked for text: %v", err)
	}
}

func TestPictureFromAHostileApp(t *testing.T) {
	d := draws(t)
	for how, words := range map[string]string{"refuses": "Unrecognized keys", "words": "isn’t a picture", "huge": "too large", "passes": "too large", "empty": "without a picture", "away": "stopped answering", "endless": "without a picture", "other": "isn’t running", "none": "No model"} {
		d.set(how)
		if said, err := d.make(d.shared(), `{"prompt":"x"}`); said != "" || err == nil || !strings.Contains(err.Error(), words) {
			t.Errorf("%s: %.40q %v", how, said, err)
		}
	}
	if o := (pictureEngine{}).Offers(context.Background(), d.shared()); len(o) != 1 {
		t.Error("it stays listed while the app is closed")
	}
}

func TestPicturesADay(t *testing.T) {
	d, one := draws(t), 1
	s := d.shared()
	s.Pictures = &one
	if _, err := d.make(s, `{"prompt":"x"}`); err != nil {
		t.Fatal(err)
	}
	var why Trouble
	if _, err := d.make(s, `{"prompt":"x"}`); !errors.As(err, &why) || !why.Offline || d.times() != 1 {
		t.Errorf("one a day: %v", err)
	}
}

// The app draws on after a stop, so what comes next has to wait for it.
func TestPictureHoldsTheTurn(t *testing.T) {
	d := draws(t)
	d.set("slow")
	h := hetu(t)
	s := d.shared()
	s.Hetu, s.Token = h.URL, "t"
	run(t, s)
	heard := func(what string) func() bool {
		return func() bool { h.mu.Lock(); defer h.mu.Unlock(); return strings.Contains(h.says.String(), what) }
	}
	job := func(id string) string {
		return `{"type":"job","job":"` + id + `","engine":"picture","id":"draw","request":{"prompt":"` + id + `","width":256,"height":256}}`
	}
	h.down <- job("first")
	until(t, "the app is asked", func() bool { return d.times() == 1 })
	h.down <- `{"type":"stop","job":"first"}`
	h.down <- job("second")
	until(t, "the second is heard", heard(`"second"`))
	time.Sleep(150 * time.Millisecond)
	if d.times() != 1 {
		t.Error("the second waits while the app is busy")
	}
	d.set("")
	close(d.went)
	until(t, "the second is made", heard(`"done":true`))
	if h.mu.Lock(); strings.Contains(h.says.String(), `"job":"first","n":1`) {
		t.Error("nothing is said about one that was stopped")
	}
	h.mu.Unlock()
}

func TestTurned(t *testing.T) {
	// Red at the top left of what a person saw, for each way a camera can be held.
	for how, at := range map[int][2]int{1: {0, 0}, 2: {2, 0}, 3: {2, 1}, 4: {0, 1}, 5: {0, 0}, 6: {0, 1}, 7: {2, 1}, 8: {2, 0}} {
		p := image.NewRGBA(image.Rect(0, 0, 3, 2))
		p.Set(at[0], at[1], color.RGBA{255, 0, 0, 255})
		if r, _, _, _ := turned(p, how).At(0, 0).RGBA(); r == 0 {
			t.Errorf("%d isn't turned right", how)
		}
	}
	exif := func(order binary.AppendByteOrder, mark string, how uint16) []byte {
		b := append([]byte("Exif\x00\x00"+mark), order.AppendUint32(order.AppendUint16(nil, 42), 8)...)
		b = order.AppendUint16(b, 1)
		b = order.AppendUint32(order.AppendUint16(order.AppendUint16(b, 0x0112), 3), 1)
		b = order.AppendUint32(order.AppendUint16(order.AppendUint16(b, how), 0), 0)
		head := binary.BigEndian.AppendUint16([]byte{0xff, 0xd8, 0xff, 0xe1}, uint16(len(b)+2))
		return append(append(head, b...), jpegOf(plainPicture(4, 4))[2:]...)
	}
	for _, b := range [][]byte{exif(binary.LittleEndian, "II", 6), exif(binary.BigEndian, "MM", 6)} {
		if turnOf(b) != 6 {
			t.Errorf("read as %d", turnOf(b))
		}
		for n := range len(b) { // cut anywhere, it's still only a number
			_ = turnOf(b[:n])
		}
	}
	if turnOf(jpegOf(plainPicture(4, 4))) != 1 {
		t.Error("most say nothing")
	}
}
