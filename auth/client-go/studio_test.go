package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"math"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// gallery stands in for Draw Things with its API Server set to gRPC, without TLS.
type gallery struct {
	*httptest.Server
	mu     sync.Mutex
	how    string
	models string
	asked  [][]byte
	gone   chan bool // the request was closed before it was done
}

const twoBrushes = `[{"name":"SD","file":"sd_v1.5_f16.ckpt"},{"name":"Klein","file":"flux_2_klein_4b_q6p.ckpt"},{"name":"Edit","file":"qwen_image_edit_2511_q8p.ckpt"}]`

func paints(t *testing.T) *gallery {
	g := &gallery{models: twoBrushes, gone: make(chan bool, 1)}
	g.Server = httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		g.mu.Lock()
		how, models := g.how, g.models
		g.mu.Unlock()
		if r.ProtoMajor != 2 || r.Header.Get("content-type") != "application/grpc" {
			http.NotFound(w, r)
			return
		}
		b, _ := io.ReadAll(r.Body)
		if len(b) < 5 || int(binary.BigEndian.Uint32(b[1:])) != len(b)-5 {
			t.Errorf("a message of %d bytes says it has another length", len(b))
		}
		w.Header().Set("content-type", "application/grpc")
		w.Header().Set("trailer", "grpc-status, grpc-message")
		say := func(m []byte) {
			_, _ = w.Write(append(binary.BigEndian.AppendUint32([]byte{0}, uint32(len(m))), m...))
			w.(http.Flusher).Flush()
		}
		done := func(code, why string) { w.Header().Set("grpc-status", code); w.Header().Set("grpc-message", why) }
		if strings.HasSuffix(r.URL.Path, "/Echo") {
			m := text(nil, 1, "HELLO Hetu")
			if how == "locked" {
				m = whole(m, 4, 1)
			}
			say(chunk(m, 3, text(nil, 1, models)))
			done("0", "")
			return
		}
		g.mu.Lock()
		g.asked = append(g.asked, b[5:])
		g.mu.Unlock()
		picture := written(plainPicture(256, 320))
		switch how {
		case "slow":
			say(whole(nil, 5, 1))
			<-r.Context().Done()
			g.gone <- true
			return
		case "says no":
			done("13", "not enough memory%21")
			return
		case "packed":
			binary.LittleEndian.PutUint32(picture, 1012247)
			say(chunk(nil, 4, picture))
			<-r.Context().Done()
			g.gone <- true
			return
		case "short":
			say(chunk(nil, 1, picture[:len(picture)-1]))
		case "huge":
			binary.LittleEndian.PutUint32(picture[24:], 1<<31)
			say(chunk(nil, 1, picture))
		case "nothing":
		case "announces too much":
			_, _ = w.Write([]byte{0, 255, 255, 255, 255, 1})
		case "nonsense":
			say([]byte{0x0a, 0xff, 0xff, 0xff, 0xff, 0x0f, 1})
		case "endless":
			for m := chunk(nil, 4, make([]byte, 1<<20)); r.Context().Err() == nil; {
				say(m)
			}
			g.gone <- true
			return
		default:
			say(chunk(nil, 4, written(plainPicture(16, 16)))) // a first look
			say(chunk(nil, 1, picture))
		}
		done("0", "")
	}))
	var speaks http.Protocols
	speaks.SetHTTP1(true)
	speaks.SetUnencryptedHTTP2(true)
	g.Config.Protocols = &speaks
	g.Start()
	t.Cleanup(g.Close)
	t.Setenv("HETU_CLIENT_HOME", t.TempDir())
	return g
}

func (g *gallery) set(how string) { g.mu.Lock(); g.how = how; g.mu.Unlock() }
func (g *gallery) has(m string)   { g.mu.Lock(); g.models = m; g.mu.Unlock() }
func (g *gallery) shared() Settings {
	return Settings{Shared: []Shared{{ID: "draw", Place: g.URL, Model: drawThings, Sees: true, Kind: kindPicture}}}
}
func (g *gallery) make(ctx context.Context, s Settings, request string) (string, error) {
	said := ""
	_, err := pictureEngine{}.Run(ctx, s, "draw", json.RawMessage(request), func(t string) { said += t })
	return said, err
}

// one is a JPEG in one color.
func one(w, h int, c color.RGBA) string {
	p := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := range w * h {
		p.SetRGBA(i%w, i/w, c)
	}
	var b bytes.Buffer
	_ = jpeg.Encode(&b, p, nil)
	return base64.StdEncoding.EncodeToString(b.Bytes())
}

func joinAsk(images ...string) string {
	b, _ := json.Marshal(map[string]any{"prompt": "Join them", "width": 512, "height": 640, "images": images})
	return string(b)
}

func TestJoinsPictures(t *testing.T) {
	g := paints(t)
	s := g.shared()
	if o := (pictureEngine{}).Offers(t.Context(), s); len(o) != 1 || o[0].Joins != 6 || !o[0].On || !o[0].Sees {
		t.Fatalf("offers %+v", o)
	}
	red, blue := one(300, 300, color.RGBA{250, 0, 0, 255}), one(900, 300, color.RGBA{0, 0, 250, 255})
	said, err := g.make(t.Context(), s, joinAsk(red, blue))
	if err != nil {
		t.Fatal(err)
	}
	b, _ := base64.StdEncoding.DecodeString(said)
	if p, err := jpeg.Decode(bytes.NewReader(b)); err != nil || p.Bounds().Dx() != 256 || p.Bounds().Dy() != 320 {
		t.Fatalf("made %v", err)
	} else if r, _, _, _ := p.At(9, 9).RGBA(); r>>8 < 196 || r>>8 > 204 {
		t.Errorf("a light of 200 came back as %d", r>>8)
	}
	var words, model string
	var seen []image.Image
	_ = fields(g.asked[0], func(n int, _ uint64, b []byte) error {
		switch n {
		case 3:
			t.Error("sent a picture to draw over")
		case 5:
			words = string(b)
		case 7:
			table := int(binary.LittleEndian.Uint32(b))
			list := table - int(binary.LittleEndian.Uint32(b[table:]))
			at := table + int(binary.LittleEndian.Uint16(b[list+4+7*2:]))
			at += int(binary.LittleEndian.Uint32(b[at:]))
			model = string(b[at+4:][:binary.LittleEndian.Uint32(b[at:])])
		case 4:
			return fields(b, func(n int, _ uint64, b []byte) error {
				if n != 2 {
					return nil
				}
				return fields(b, func(n int, _ uint64, b []byte) error {
					if n == 1 {
						p, err := read(b)
						seen = append(seen, p)
						return err
					}
					return nil
				})
			})
		}
		return nil
	})
	if words != "Join them" || model != "flux_2_klein_4b_q6p.ckpt" || len(seen) != 2 {
		t.Fatalf("asked %q of %q with %d pictures", words, model, len(seen))
	}
	if r, _, b, _ := seen[0].At(5, 5).RGBA(); r < b || seen[0].Bounds().Dx() != seen[0].Bounds().Dy() {
		t.Error("the first isn’t the red square")
	}
	if r, _, b, _ := seen[1].At(5, 5).RGBA(); b < r || seen[1].Bounds().Dx() < 2*seen[1].Bounds().Dy() {
		t.Error("the second isn’t the wide blue one")
	}
	for _, q := range []string{`{"prompt":"x","width":512,"height":512}`, `{"prompt":"x","width":512,"height":512,"image":"` + red + `"}`} {
		if _, err := g.make(t.Context(), s, q); err != nil {
			t.Error(err)
		}
	}
}

// Six small files that each hold a large picture.
func TestJoinedPicturesAreMadeSmallAtOnce(t *testing.T) {
	big := one(3000, 2000, color.RGBA{250, 0, 0, 255})
	d, err := drawingOf(json.RawMessage(joinAsk(big, big, big, big, big, big)), mostPoints)
	if err != nil || len(d.from) != 6 {
		t.Fatal(err)
	}
	for _, p := range d.from {
		if b := p.Bounds(); b.Dx()*b.Dy() > 512*640*11/10 || b.Dx()%16 != 0 || b.Dy()%16 != 0 {
			t.Errorf("kept %v", b)
		}
	}
}

func TestJoinsWithThePickedModel(t *testing.T) {
	g := paints(t)
	s := g.shared()
	s.Brush = "qwen_image_edit_2511_q8p.ckpt"
	if o := (pictureEngine{}).Offers(t.Context(), s); o[0].Joins != 3 {
		t.Fatalf("offers %+v", o)
	}
	red := one(64, 64, color.RGBA{250, 0, 0, 255})
	if _, err := g.make(t.Context(), s, joinAsk(red, red, red, red)); err == nil || !strings.Contains(err.Error(), "joins 3") {
		t.Error(err)
	}
	if len(g.asked) != 0 {
		t.Error("asked the app anyway")
	}
}

func TestJoinRefuses(t *testing.T) {
	g := paints(t)
	s, red := g.shared(), one(64, 64, color.RGBA{250, 0, 0, 255})
	large := base64.StdEncoding.EncodeToString(append(func() []byte { b, _ := base64.StdEncoding.DecodeString(red); return b }(), make([]byte, 1900<<10)...))
	for what, q := range map[string]string{
		"seven":         joinAsk(red, red, red, red, red, red, red),
		"not a picture": joinAsk(red, "aGVsbG8="),
		"4 MB together": joinAsk(large, large, large),
		"both":          `{"prompt":"x","width":512,"height":512,"image":"` + red + `","images":["` + red + `"]}`,
	} {
		if _, err := g.make(t.Context(), s, q); err == nil {
			t.Errorf("took %s", what)
		}
	}
	if len(g.asked) != 0 {
		t.Error("asked the app anyway")
	}
	d := draws(t) // the HTTP server would leave out all but one
	if _, err := d.make(d.shared(), joinAsk(red, red)); err == nil || !strings.Contains(err.Error(), "gRPC") || len(d.asked) != 0 {
		t.Error(err)
	}
	if _, err := d.make(d.shared(), joinAsk(red)); err != nil {
		t.Error(err)
	}
}

func TestLighter(t *testing.T) {
	for _, c := range [][5]int{{1024, 1536, 1, 1024, 1536}, {1024, 1536, 2, 1024, 1536}, {1024, 1536, 3, 896, 1344}, {1024, 1536, 6, 704, 1024}, {1536, 1024, 6, 960, 640}, {1024, 1024, 3, 1024, 1024}, {1024, 1024, 6, 832, 832}, {256, 256, 6, 256, 256}} {
		if w, h := lighter(c[0], c[1], c[2], mostPoints); w != c[3] || h != c[4] {
			t.Errorf("%v: %d by %d", c, w, h)
		}
	}
}

func TestStudioNotReady(t *testing.T) {
	g := paints(t)
	for _, c := range []struct{ how, models, want, needs string }{
		{"locked", twoBrushes, "password", "password"}, {"", "", "Enable Model Browser", "browse"}, {"", `[{"name":"SD","file":"sd_v1.5_f16.ckpt"}]`, "no model", "joiner"},
	} {
		g.set(c.how)
		g.has(c.models)
		if o := (pictureEngine{}).Offers(t.Context(), g.shared()); o[0].On || o[0].Joins != 0 || o[0].Needs != c.needs {
			t.Errorf("%s: offers %+v", c.want, o)
		}
		if _, err := g.make(t.Context(), g.shared(), `{"prompt":"x","width":512,"height":512}`); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %v", c.want, err)
		}
		if m, up := modelsAt(t.Context(), g.URL); !up || len(m) != 1 {
			t.Errorf("%s: the menu can’t say it", c.want)
		}
	}
}

func TestWhyClosed(t *testing.T) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	at := "http://" + l.Addr().String()
	if got := whyClosed(t.Context(), at); got != "silent" {
		t.Error(got)
	}
	_ = l.Close()
	if got := whyClosed(t.Context(), at); got != "closed" {
		t.Error(got)
	}
}

func TestStudioThatMisbehaves(t *testing.T) {
	g := paints(t)
	for how, want := range map[string]string{"says no": "not enough memory!", "packed": "Response Compression", "short": "isn’t a picture", "huge": "isn’t a picture",
		"nothing": "no picture back", "announces too much": "stopped answering", "nonsense": "stopped answering", "endless": "stopped answering"} {
		g.set(how)
		if said, err := g.make(t.Context(), g.shared(), `{"prompt":"x","width":512,"height":512}`); err == nil || !strings.Contains(err.Error(), want) || said != "" {
			t.Errorf("%s: %v", how, err)
		}
	}
}

func TestStudioJoinsTooMuch(t *testing.T) {
	g := paints(t)
	g.set("nothing")
	red := one(64, 64, color.RGBA{200, 0, 0, 255})
	if _, err := g.make(t.Context(), g.shared(), joinAsk(red, red, red)); err == nil || !strings.Contains(err.Error(), "Joining 3 at once") {
		t.Error(err)
	}
}

func TestStudioStops(t *testing.T) {
	g := paints(t)
	g.set("slow")
	ctx, stop := context.WithCancel(t.Context())
	time.AfterFunc(300*time.Millisecond, stop)
	if _, err := g.make(ctx, g.shared(), `{"prompt":"x","width":512,"height":512}`); err != context.Canceled {
		t.Error(err)
	}
	select {
	case <-g.gone:
	case <-time.After(5 * time.Second):
		t.Error("the app wasn’t told")
	}
}

func TestStudiosAt(t *testing.T) {
	if got := fmt.Sprint(studiosAt("http://127.0.0.1:7860")); got != "[https://127.0.0.1:7860 http://127.0.0.1:7860 https://127.0.0.1:7859 http://127.0.0.1:7859]" {
		t.Error(got)
	}
	if got := fmt.Sprint(studiosAt("http://192.168.1.5:9000")); got != "[https://192.168.1.5:9000]" {
		t.Error("in the clear to another computer", got)
	}
}

func TestHalves(t *testing.T) {
	for i := range 256 {
		if got := lightOf(halves[i]); int(got) != i {
			t.Errorf("%d came back as %d", i, got)
		}
	}
	for v, want := range map[float64]uint16{0: 0, 1: 0x3c00, -1: 0xbc00, .5: 0x3800, 1.0 / 3: 0x3555, math.Ldexp(1, -24): 1} {
		if got := halfOf(v); got != want {
			t.Errorf("%v is %x, not %x", v, got, want)
		}
	}
	for _, n := range []uint16{0x7e00, 0x7c00, 0xfc00} {
		if lightOf(n) != 0 {
			t.Errorf("%x", n)
		}
	}
}
