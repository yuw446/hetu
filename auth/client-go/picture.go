package main

import (
	"bytes"
	"cmp"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"math"
	"math/rand/v2"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode/utf8"
)

// Pictures, made on a PC by a program of its own (painter.go), or by the Draw Things app through its own HTTP server, or its gRPC one (studio.go). HTTP speaks the format of Stable
// Diffusion's web page (sdapi), with a few differences: a key it doesn't know is an error, and a picture to start from has to be exactly
// as large as the one it makes.
//
// Hetu sends words, a size and perhaps pictures, and nothing else gets through. Every picture is decoded and encoded again here, both
// ways, so neither side gets the other's bytes: Draw Things writes the prompt and all its settings into its files.

const (
	drawThings    = "Draw Things"
	kindPicture   = "picture"
	usualPictures = 100
	maxPrompt     = 10_000
	maxStart      = 2 << 20 // the bytes of a picture to start from
	maxPixels     = 40_000_000
	maxPasses     = 100       // over one JPEG: a photo has about ten
	maxMade       = 64 << 20  // the app's whole answer
	maxSent       = 3_000_000 // characters of base64
	leastSide     = 256
	mostSide      = 1536
	mostPoints    = 5_000_000 // of what is made and all it joins, together
)

// drawThingsAt: whether that is what answers there, with a model chosen. Other programs answer at the same address of the same port, but
// with settings of other names.
func drawThingsAt(ctx context.Context, place string) (m Model, ready, up bool) {
	var is struct {
		Model *string
		Other *string `json:"sd_model_checkpoint"`
	}
	other := getJSON(ctx, place+"/sdapi/v1/options", nil, &is) != nil || is.Model == nil || is.Other != nil
	m = Model{Place: place, Name: drawThings, Sees: true, Makes: true}
	if other {
		if m.studio = studioAt(ctx, place); m.studio == nil {
			return Model{}, false, false
		}
		ready = m.studio.why == ""
	} else {
		ready = *is.Model != ""
	}
	if u, err := url.Parse(place); err == nil && (!thisComputer(u) || u.Port() != "7860") {
		m.Name += " at " + u.Host
	}
	return m, ready, true
}

type pictureEngine struct{}

func (pictureEngine) Offers(ctx context.Context, s Settings) []Offer {
	offers := []Offer{}
	for _, x := range s.Shared {
		if x.Kind == kindPicture && x.Place == painterPlace {
			m, known := painterCalled(x.Model)
			offers = append(offers, Offer{ID: x.ID, Name: x.Model, Sees: true, Joins: mostJoined, Boxes: m.Boxes, On: known && painterThere(m) == ""})
		} else if x.Kind == kindPicture {
			m, ready, up := drawThingsAt(ctx, x.Place)
			o := Offer{ID: x.ID, Name: x.Model, Sees: true, On: ready}
			if m.studio != nil {
				b, _ := m.studio.brush(s.Brush)
				o.Joins, o.Needs = b.how.joins, m.studio.needs
			} else if !up {
				o.Needs = whyClosed(ctx, x.Place)
			} else if !ready {
				o.Needs = "model"
			}
			offers = append(offers, o)
		}
	}
	return offers
}

// countPicture counts one more today, or says that there were enough.
func countPicture(s Settings) error {
	return changePlan(func(p *Plan) error {
		if p.Pictures >= s.pictures() {
			return Trouble{fmt.Sprintf("Today’s limit of %d %s is reached. You can change it in the Hetu client on that computer.", s.pictures(), plural(s.pictures(), "picture")), true}
		}
		p.Pictures++
		return nil
	})
}

func (s Settings) pictures() int {
	if s.Pictures == nil {
		return usualPictures
	}
	return *s.Pictures
}

// drawing is all that is ever sent to the app. What isn't here stays as it's set there.
type drawing struct {
	Prompt string   `json:"prompt"`
	Width  int      `json:"width"`
	Height int      `json:"height"`
	Seed   int32    `json:"seed"` // without one, the app uses the same each time
	Count  int      `json:"batch_count"`
	Start  []string `json:"init_images,omitempty"`

	from  []image.Image // the pictures to start from, upright. Several are as large as they are sent, and one is as it came
	boxes []box         // where things go (boxes.go)
}

// lighter is the size to make when that many pictures are joined. Draw Things makes each as large as what is made and looks at all of them at
// each step, so many at full size can take minutes or more memory than there is. One or two pictures change nothing.
func lighter(w, h, joined, most int) (int, int) {
	all := w * h * (joined + 1)
	if joined < 2 || all <= most {
		return w, h
	}
	tall := max(int(float64(h)*math.Sqrt(float64(most)/float64(all)))/64*64, leastSide)
	return side(tall * w / h), tall
}

func side(n int) int { return (min(max(n, leastSide), mostSide) + 32) / 64 * 64 }

// drawingOf is what Hetu asked for, looked through. most: the points of what is made and all it joins, together.
func drawingOf(request json.RawMessage, most int) (d drawing, err error) {
	bad := Trouble{"Hetu sent something this client doesn’t take. It may need updating.", true}
	var q struct {
		Prompt, Image string
		Images        []string
		Width, Height int
	}
	if len(request) > maxJoined*2+maxPrompt*8 || json.Unmarshal(request, &q) != nil || strings.TrimSpace(q.Prompt) == "" {
		return d, bad
	}
	if utf8.RuneCountInString(q.Prompt) > maxPrompt {
		return d, Trouble{fmt.Sprintf("That’s more than %d characters, the most that computer takes for a picture.", maxPrompt), true}
	}
	d = drawing{Prompt: q.Prompt, Width: side(q.Width), Height: side(q.Height), Seed: rand.Int32(), Count: 1}
	if q.Image != "" {
		if q.Images != nil {
			return d, bad
		}
		q.Images = []string{q.Image}
	}
	if len(q.Images) > mostJoined {
		return d, Trouble{fmt.Sprintf("That computer joins %d pictures at most.", mostJoined), true}
	}
	d.Width, d.Height = lighter(d.Width, d.Height, len(q.Images), most)
	all := 0
	for i, one := range q.Images {
		no := Trouble{"The picture to start from is too large, or isn’t a picture.", true}
		if len(q.Images) > 1 {
			no.Text = fmt.Sprintf("Picture %d is too large, or isn’t a picture.", i+1)
		}
		b, err := base64.StdEncoding.DecodeString(one)
		if all += len(b); err != nil || len(b) > maxStart || all > maxJoined {
			return d, no
		}
		from, err := opened(b, "jpeg")
		if err != nil {
			return d, no
		}
		from = turned(from, turnOf(b))
		if len(q.Images) > 1 { // each at once: small files can hold pictures that together need a lot of memory
			w, h := near(from, d.Width, d.Height)
			from = fitted(from, w, h)
		}
		d.from = append(d.from, from)
	}
	d.boxes, err = boxesOf(request, len(d.from))
	return d, err
}

// start is for the HTTP server, which takes one, as large as what it makes.
func (d *drawing) start() error {
	if len(d.from) == 0 {
		return nil
	}
	var out bytes.Buffer
	if err := png.Encode(&out, fitted(d.from[0], d.Width, d.Height)); err != nil {
		return err
	}
	d.Start = []string{base64.StdEncoding.EncodeToString(out.Bytes())}
	return nil
}

// opened decodes a picture after a look at how large it says it is, and how often a JPEG goes over all of it: a small file can hold a huge
// one, or one that takes hours, and decoding can't be stopped.
func opened(b []byte, kinds ...string) (image.Image, error) {
	is, kind, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	if !slices.Contains(kinds, kind) || is.Width < 1 || is.Height < 1 || is.Width > maxPixels/is.Height {
		return nil, fmt.Errorf("a %s of %d by %d", kind, is.Width, is.Height)
	}
	if kind == "jpeg" && bytes.Count(b, []byte{0xff, 0xda}) > maxPasses { // each pass begins so, and nothing inside one can look like it
		return nil, errors.New("a jpeg with too many passes")
	}
	p, _, err := image.Decode(bytes.NewReader(b))
	return p, err
}

// saysSize is how large a picture says it is.
func saysSize(b []byte) (image.Point, error) {
	is, _, err := image.DecodeConfig(bytes.NewReader(b))
	return image.Pt(is.Width, is.Height), err
}

// turnOf reads how a camera held the picture (EXIF's orientation, 1 to 8), which is lost when it's encoded again.
func turnOf(b []byte) int {
	for at := 2; at+4 <= len(b) && b[at] == 0xff && b[at+1] != 0xda; {
		size := int(binary.BigEndian.Uint16(b[at+2:]))
		if size < 2 || at+2+size > len(b) {
			return 1
		}
		if part := b[at+4 : at+2+size]; b[at+1] == 0xe1 && len(part) > 14 && string(part[:6]) == "Exif\x00\x00" {
			tiff, order := part[6:], binary.ByteOrder(binary.BigEndian)
			if tiff[0] == 'I' {
				order = binary.LittleEndian
			}
			first := int64(order.Uint32(tiff[4:]))
			if first+2 > int64(len(tiff)) {
				return 1
			}
			for i, n := int64(0), int64(order.Uint16(tiff[first:])); i < n; i++ {
				e := first + 2 + i*12
				if e+12 > int64(len(tiff)) {
					return 1
				}
				if v := int(order.Uint16(tiff[e+8:])); order.Uint16(tiff[e:]) == 0x0112 && v >= 1 && v <= 8 {
					return v
				}
			}
			return 1
		}
		at += 2 + size
	}
	return 1
}

type tilted struct {
	image.Image
	how int
}

func turned(p image.Image, how int) image.Image {
	if how == 1 {
		return p
	}
	return tilted{p, how}
}

func (t tilted) Bounds() image.Rectangle {
	b := t.Image.Bounds()
	if t.how >= 5 {
		return image.Rect(0, 0, b.Dy(), b.Dx())
	}
	return image.Rect(0, 0, b.Dx(), b.Dy())
}

func (t tilted) At(x, y int) color.Color {
	b := t.Image.Bounds()
	w, h := b.Dx()-1, b.Dy()-1
	switch t.how {
	case 2:
		x = w - x
	case 3:
		x, y = w-x, h-y
	case 4:
		y = h - y
	case 5:
		x, y = y, x
	case 6:
		x, y = y, h-x
	case 7:
		x, y = w-y, h-x
	case 8:
		x, y = w-y, x
	}
	return t.Image.At(b.Min.X+x, b.Min.Y+y)
}

// fitted fills w by h with the middle of a picture. Each point is the average of the few it covers.
func fitted(p image.Image, w, h int) image.Image {
	b, out := p.Bounds(), image.NewRGBA(image.Rect(0, 0, w, h))
	scale := min(float64(b.Dx())/float64(w), float64(b.Dy())/float64(h))
	left, top := (float64(b.Dx())-scale*float64(w))/2, (float64(b.Dy())-scale*float64(h))/2
	n := min(max(int(math.Ceil(scale)), 1), 4)
	if scale < 1 {
		n = 2
	}
	for y := range h {
		for x := range w {
			var sum [3]uint32
			for i := range n * n {
				sx := left + (float64(x)+(float64(i%n)+0.5)/float64(n))*scale
				sy := top + (float64(y)+(float64(i/n)+0.5)/float64(n))*scale
				r, g, bl, _ := p.At(b.Min.X+min(int(sx), b.Dx()-1), b.Min.Y+min(int(sy), b.Dy()-1)).RGBA()
				sum[0], sum[1], sum[2] = sum[0]+r>>8, sum[1]+g>>8, sum[2]+bl>>8
			}
			all := uint32(n * n)
			out.SetRGBA(x, y, color.RGBA{uint8(sum[0] / all), uint8(sum[1] / all), uint8(sum[2] / all), 255})
		}
	}
	return out
}

// packed is a made picture as a JPEG in base64, small enough to send.
func packed(p image.Image) (string, error) {
	b := p.Bounds()
	flat := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	for y := range b.Dy() {
		for x := range b.Dx() {
			r, g, bl, a := p.At(b.Min.X+x, b.Min.Y+y).RGBA()
			white := 0xffff - a // what is see-through is white: a JPEG can't be
			flat.SetRGBA(x, y, color.RGBA{uint8((r + white) >> 8), uint8((g + white) >> 8), uint8((bl + white) >> 8), 255})
		}
	}
	for _, quality := range []int{90, 75, 50} {
		var out bytes.Buffer
		if err := jpeg.Encode(&out, flat, &jpeg.Options{Quality: quality}); err != nil {
			return "", err
		}
		if base64.StdEncoding.EncodedLen(out.Len()) <= maxSent {
			return base64.StdEncoding.EncodeToString(out.Bytes()), nil
		}
	}
	return "", Trouble{"The picture came out too large to send.", false}
}

func (pictureEngine) Run(ctx context.Context, s Settings, id string, request json.RawMessage, say func(string)) (done Done, err error) {
	i := slices.IndexFunc(s.Shared, func(x Shared) bool { return x.ID == id && x.Kind == kindPicture })
	if i < 0 {
		return done, Trouble{"Pictures aren’t shared from that computer any more.", true}
	}
	place := s.Shared[i].Place
	if place == painterPlace {
		return done, runPainter(ctx, s, s.Shared[i].Model, request, say)
	}
	d, err := drawingOf(request, mostPoints)
	if err != nil {
		return done, err
	}
	if len(d.boxes) > 0 {
		return done, Trouble{noBoxes, true}
	}
	m, ready, up := drawThingsAt(ctx, place)
	if !up {
		return done, Trouble{"Draw Things isn’t running on that computer, or its API Server is off. Turn it on there.", true}
	}
	var brush Brush
	switch in := m.studio; {
	case in != nil && !ready:
		return done, Trouble{in.why, true}
	case in != nil:
		if brush, _ = in.brush(s.Brush); len(d.from) > brush.how.joins {
			return done, Trouble{fmt.Sprintf("%s joins %d pictures at most.", brush.Name, brush.how.joins), true}
		}
	case len(d.from) > 1: // it would leave out all but one, and not say so
		return done, Trouble{"Draw Things on that computer takes one picture at a time as it’s set now. To join several, set its API Server’s protocol to gRPC.", true}
	default:
		if err := d.start(); err != nil {
			return done, err
		}
	}
	if !ready {
		return done, Trouble{"No model is chosen in Draw Things on that computer.", true}
	}
	if err := countPicture(s); err != nil {
		return done, err
	}
	if m.studio != nil {
		p, err := m.studio.draw(ctx, place, brush, d)
		if ctx.Err() != nil {
			return done, ctx.Err()
		}
		var no studioNo
		if errors.As(err, &no) {
			return done, Trouble{"Draw Things couldn’t make it: " + short(cmp.Or(no.why, "it didn’t say why")), false}
		} else if t := (Trouble{}); errors.As(err, &t) {
			return done, err
		} else if err != nil {
			return done, Trouble{"Draw Things stopped answering.", false}
		}
		text, err := packed(p)
		if err != nil {
			return done, err
		}
		say(text)
		return done, nil
	}
	b, err := json.Marshal(d)
	if err != nil {
		return done, err
	}
	way := "/sdapi/v1/txt2img"
	if d.Start != nil {
		way = "/sdapi/v1/img2img"
	}
	// The app can't be told to stop. So when nobody waits any more, this still does, or the next job would start on top of it.
	busy, free := context.WithTimeout(context.WithoutCancel(ctx), maxTime)
	defer free()
	r, err := http.NewRequestWithContext(busy, http.MethodPost, place+way, bytes.NewReader(b))
	if err != nil {
		return done, err
	}
	r.Header.Set("content-type", "application/json")
	a, err := modelWeb.Do(r)
	if refused(err) {
		return done, Trouble{"Draw Things isn’t running on that computer. Open it there.", true}
	}
	if err != nil {
		return done, Trouble{"Draw Things stopped answering.", false}
	}
	defer a.Body.Close()
	if a.StatusCode != http.StatusOK {
		why, _ := io.ReadAll(io.LimitReader(a.Body, 4000))
		var told struct{ Detail string }
		if json.Unmarshal(why, &told) != nil || told.Detail == "" {
			told.Detail = errorIn(why, a.Status)
		}
		return done, Trouble{"Draw Things couldn’t make it: " + short(told.Detail), false}
	}
	var made struct{ Images []string }
	if json.NewDecoder(io.LimitReader(a.Body, maxMade)).Decode(&made) != nil || len(made.Images) == 0 {
		return done, Trouble{"Draw Things answered without a picture.", false}
	}
	if ctx.Err() != nil {
		return done, ctx.Err()
	}
	first := made.Images[0]
	if strings.HasPrefix(first, "data:") {
		_, first, _ = strings.Cut(first, ",")
	}
	raw, err := base64.StdEncoding.DecodeString(first)
	if err != nil {
		return done, Trouble{"Draw Things answered with something that isn’t a picture.", false}
	}
	p, err := opened(raw, "png", "jpeg")
	if err != nil {
		return done, Trouble{"Draw Things answered with something that isn’t a picture, or is too large.", false}
	}
	text, err := packed(p)
	if err != nil {
		return done, err
	}
	say(text)
	return done, nil
}
