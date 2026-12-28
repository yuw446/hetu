package main

import (
	"bytes"
	"cmp"
	"context"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

// Draw Things' other server, gRPC. The app runs one of the two. Its HTTP server takes one picture to start from and passes over any more
// without saying so, and this one takes several. But it uses nothing that is set in the app, so the model and how it draws come from here.
//
// Only what is needed of gRPC, protocol buffers, FlatBuffers and the app's own way to write a picture down is here, by hand: the client
// has no dependencies. They are as in github.com/drawthingsai/draw-things-community (imageService.proto, config.fbs), read in Dec 2026.

const (
	grpcService = "/ImageGenerationService/"
	mostJoined  = 6 // as in Hetu's desk/patch.js
	maxJoined   = 4 << 20
	half        = 0x20000 // how the app calls numbers of 16 bits
	pictureHead = 68      // the bytes before them
)

//go:embed drawthings-root.pem
var drawThingsRoot []byte

// studioWeb speaks HTTP/2 alone, with or without TLS. The app shows the same certificate everywhere, made out to localhost,
// so its key is in every copy of the app. That keeps listeners out, and doesn't prove which computer answers.
var studioWeb = sync.OnceValue(func() *http.Client {
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM(drawThingsRoot)
	var speaks http.Protocols
	speaks.SetHTTP2(true)
	speaks.SetUnencryptedHTTP2(true)
	return &http.Client{CheckRedirect: noRedirect, Transport: &http.Transport{Protocols: &speaks, IdleConnTimeout: 30 * time.Second,
		TLSClientConfig: &tls.Config{RootCAs: roots, ServerName: "localhost", MinVersion: tls.VersionTLS12}}}
})

// recipe is how a model draws, as the app's makers recommend it (github.com/drawthingsai/community-models, configs).
type recipe struct {
	steps    uint32
	guidance float32
	shift    float32
	bySize   bool // the shift follows from the size
	sampler  byte
	embed    float32
	joins    int
}

const (
	eulerTrailing = 16 // DDIMTrailing
	uniPCTrailing = 17
)

// recipes has the models that take several pictures, by the name of their file without how it's packed.
var recipes = map[string]recipe{
	"flux_2_klein_4b":      {4, 1, 3, false, eulerTrailing, 0, mostJoined},
	"flux_2_klein_9b":      {4, 1, 3, false, eulerTrailing, 0, mostJoined},
	"flux_2_klein_9b_kv":   {4, 1, 3, false, eulerTrailing, 0, mostJoined},
	"flux_2_klein_base_4b": {30, 4, 1, true, eulerTrailing, 0, mostJoined},
	"flux_2_klein_base_9b": {30, 4, 1, true, eulerTrailing, 0, mostJoined},
	"flux_2_dev":           {28, 4.5, 1, true, eulerTrailing, 4.5, mostJoined},
	"flux_3_klein":         {16, 1, 16, false, eulerTrailing, 0, mostJoined},
	"flux_3_klein_base":    {50, 4, 16, false, eulerTrailing, 0, mostJoined},
	"qwen_image_2.1":       {40, 1, 1, true, eulerTrailing, 0, mostJoined},
	"qwen_image_2.1_turbo": {8, 1, 6.5, false, eulerTrailing, 0, mostJoined},
	"qwen_image_edit_2509": {30, 4, 2, true, uniPCTrailing, 0, 3},
	"qwen_image_edit_2511": {30, 4, 2, true, uniPCTrailing, 0, 3},
}

var packedAs = regexp.MustCompile(`(_(bf16|f16|svd|[qi][0-9][px]))*\.ckpt$`)

// Brush is a model in the app that takes several pictures.
type Brush struct {
	Name string `json:"name"`
	File string `json:"file"`
	how  recipe
}

// studio is what answers there.
type studio struct {
	at      string
	brushes []Brush
	why     string // it's there, and can't be used yet
	needs   string // the same as one word, for Hetu
}

// studiosAt: where the app's gRPC server may be, if its HTTP server was to be at place.
func studiosAt(place string) (all []string) {
	u, err := url.Parse(place)
	if err != nil {
		return nil
	}
	hosts := []string{u.Host}
	if u.Port() == "7860" { // the app's usual one for HTTP. This is its usual one for gRPC
		hosts = append(hosts, u.Hostname()+":7859")
	}
	for _, h := range hosts {
		if thisComputer(u) { // the words of a request don't go to another computer in the clear
			all = append(all, "https://"+h, "http://"+h)
		} else {
			all = append(all, "https://"+h)
		}
	}
	return all
}

// busyStudio is one that is drawing for us now: the app may not answer other questions meanwhile.
var busyStudio struct {
	sync.Mutex
	place string
	is    *studio
}

// studioAt is nil when there is none.
func studioAt(ctx context.Context, place string) *studio {
	busyStudio.Lock()
	is := busyStudio.is
	same := is != nil && busyStudio.place == place
	busyStudio.Unlock()
	if same {
		return is
	}
	for _, at := range studiosAt(place) {
		if s := lookIn(ctx, at); s != nil {
			return s
		}
	}
	return nil
}

func lookIn(ctx context.Context, at string) *studio {
	ctx, stop := context.WithTimeout(ctx, 3*time.Second)
	defer stop()
	var models []byte
	locked, heard := false, false
	err := callStudio(ctx, at, "Echo", text(nil, 1, "Hetu"), func(m []byte) error {
		heard = true
		return fields(m, func(n int, v uint64, b []byte) error {
			switch n {
			case 3:
				return fields(b, func(n int, _ uint64, b []byte) error {
					if n == 1 {
						models = b
					}
					return nil
				})
			case 4:
				locked = v != 0
			}
			return nil
		})
	})
	if err != nil || !heard {
		return nil
	}
	s := &studio{at: at}
	var list []struct{ Name, File string }
	switch {
	case locked:
		s.needs, s.why = "password", "Draw Things asks for a password there. Take it off its API Server."
	case json.Unmarshal(models, &list) != nil || len(list) == 0:
		s.needs, s.why = "browse", "Draw Things doesn’t say which models it has. Turn on Enable Model Browser under its API Server."
	default:
		for _, m := range list {
			if how, known := recipes[packedAs.ReplaceAllString(m.File, "")]; known && packedAs.MatchString(m.File) {
				s.brushes = append(s.brushes, Brush{short(plain(cmp.Or(m.Name, m.File))), m.File, how})
			}
		}
		if len(s.brushes) == 0 {
			s.needs, s.why = "joiner", "Draw Things has no model there that joins pictures, such as FLUX.2 [klein] 4B. Get one in the app."
		}
	}
	return s
}

// whyClosed says why nothing useful answers at place: silent, if something takes calls there, as when the app is busy, or else closed.
func whyClosed(ctx context.Context, place string) string {
	for _, at := range studiosAt(place) {
		u, err := url.Parse(at)
		if err != nil {
			continue
		}
		if line, err := (&net.Dialer{Timeout: time.Second}).DialContext(ctx, "tcp", u.Host); err == nil {
			_ = line.Close()
			return "silent"
		}
	}
	return "closed"
}

// brush is the one that was picked, or else the first.
func (s *studio) brush(picked string) (Brush, bool) {
	if len(s.brushes) == 0 {
		return Brush{}, false
	}
	if i := slices.IndexFunc(s.brushes, func(b Brush) bool { return b.File == picked }); i >= 0 {
		return s.brushes[i], true
	}
	return s.brushes[0], true
}

// draw has one picture made. Closing the call, as when ctx ends, stops the app too.
func (s *studio) draw(ctx context.Context, place string, b Brush, d drawing) (image.Image, error) {
	busyStudio.Lock()
	busyStudio.place, busyStudio.is = place, s
	busyStudio.Unlock()
	defer func() { busyStudio.Lock(); busyStudio.is = nil; busyStudio.Unlock() }()

	q := whole(nil, 2, 1) // scaleFactor
	if len(d.from) > 0 {
		// All of them as pictures to look at, and none as the one to draw over: that one would have to have the size of what is made.
		hint := text(nil, 1, "shuffle")
		for _, p := range d.from {
			if len(d.from) == 1 {
				w, h := near(p, d.Width, d.Height)
				p = fitted(p, w, h)
			}
			hint = chunk(hint, 2, binary.LittleEndian.AppendUint32(append(chunk(nil, 1, written(p)), 2<<3|5), math.Float32bits(1)))
		}
		q = chunk(q, 4, hint)
	}
	q = text(q, 5, d.Prompt)
	q = chunk(q, 7, setting(b, d))
	q = text(q, 10, "Hetu")
	q = whole(q, 11, 2) // a laptop, rather than a phone

	var made image.Image
	err := callStudio(ctx, s.at, "GenerateImage", q, func(m []byte) error {
		return fields(m, func(n int, _ uint64, b []byte) error {
			if (n == 1 || n == 4) && len(b) >= 4 && binary.LittleEndian.Uint32(b) != 0 { // n 4 is a first look, long before it's done
				return Trouble{"Draw Things packs its pictures in a way this client can’t read. Turn off Response Compression under its API Server.", true}
			}
			if n != 1 || made != nil {
				return nil
			}
			p, err := read(b)
			if err != nil {
				return Trouble{"Draw Things answered with something that isn’t a picture, or is too large.", false}
			}
			made = p
			return nil
		})
	})
	if err != nil {
		return nil, err
	}
	if made == nil {
		if len(d.from) > 1 { // it ends so when it runs out of memory, and doesn't say why
			return nil, Trouble{fmt.Sprintf("Draw Things gave no picture back. Joining %d at once was probably too much for this computer’s memory. Unplug some, a style too, or choose Square.", len(d.from)), false}
		}
		return nil, Trouble{"Draw Things gave no picture back. It may have run out of memory: close other models there and try again. The app may say more.", false}
	}
	return made, nil
}

// near is a size with about as many points as w by h, in the shape of p, which is cut to 1 by 3 at most. The app makes every picture it
// looks at that large anyway.
func near(p image.Image, w, h int) (int, int) {
	b := p.Bounds()
	shape := min(max(float64(b.Dx())/float64(b.Dy()), 1.0/3), 3)
	points := float64(w * h)
	round := func(x float64) int { return max(int(math.Round(x/16)), 1) * 16 }
	return round(math.Sqrt(points * shape)), round(math.Sqrt(points / shape))
}

// written is a picture as the app writes one down: what it is, its sides, and each point's red, green and blue from -1 to 1 in 16 bits.
func written(p image.Image) []byte {
	b := p.Bounds()
	out := make([]byte, pictureHead, pictureHead+b.Dx()*b.Dy()*6)
	for i, v := range []uint32{0, 1, 2, half, 0, 1, uint32(b.Dy()), uint32(b.Dx()), 3} { // not packed, in memory, in this order
		binary.LittleEndian.PutUint32(out[i*4:], v)
	}
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			r, g, bl, _ := p.At(x, y).RGBA()
			for _, v := range [3]uint32{r, g, bl} {
				out = binary.LittleEndian.AppendUint16(out, halves[v>>8])
			}
		}
	}
	return out
}

func read(b []byte) (image.Image, error) {
	if len(b) < pictureHead {
		return nil, errors.New("too short")
	}
	at := func(i int) int { return int(binary.LittleEndian.Uint32(b[i*4:])) }
	h, w, each := at(6), at(7), at(8)
	if at(3) != half || at(5) > 1 || each != 3 && each != 4 || w < 1 || h < 1 || w > 8192 || h > 8192 || w*h > maxPixels || len(b) != pictureHead+w*h*each*2 {
		return nil, fmt.Errorf("%d by %d by %d in %d bytes", w, h, each, len(b))
	}
	out, points := image.NewRGBA(image.Rect(0, 0, w, h)), b[pictureHead:]
	for i := range w * h {
		var c [3]uint8
		for j := range c { // a fourth is how see-through it is, and stands last
			c[j] = lightOf(binary.LittleEndian.Uint16(points[(i*each+j)*2:]))
		}
		out.SetRGBA(i%w, i/w, color.RGBA{c[0], c[1], c[2], 255})
	}
	return out, nil
}

// halves is each of the 256 lights as a number from -1 to 1 in 16 bits.
var halves = func() (all [256]uint16) {
	for i := range all {
		all[i] = halfOf(float64(i)/127.5 - 1)
	}
	return all
}()

// halfOf is for numbers from -1 to 1.
func halfOf(v float64) uint16 {
	sign := uint16(0)
	if v < 0 {
		sign, v = 0x8000, -v
	}
	if v < 1.0/(1<<14) {
		return sign | uint16(math.Round(v*(1<<24)))
	}
	part, power := math.Frexp(v) // part is from a half to 1
	return sign | uint16(int(math.Round((part*2-1)*1024))+(power+14)<<10)
}

func lightOf(n uint16) uint8 {
	power, part := int(n>>10&31), float64(n&1023)
	v := math.Ldexp(1+part/1024, power-15)
	switch power {
	case 0:
		v = math.Ldexp(part, -24)
	case 31: // endless, or no number
		return 0
	}
	if n&0x8000 != 0 {
		v = -v
	}
	return uint8(min(max(math.Round((v+1)*127.5), 0), 255))
}

// setting is the app's GenerationConfiguration, a FlatBuffer. What isn't in it is as the app has it for everyone.
func setting(b Brush, d drawing) []byte {
	type entry struct {
		slot, size int
		v          uint32
	}
	f, yes := math.Float32bits, func(on bool) uint32 {
		if on {
			return 1
		}
		return 0
	}
	const model = 7
	clip := uint32(1)
	if strings.HasPrefix(b.File, "flux_2_") {
		clip = 2
	}
	entries := []entry{ // the larger ones first, so that each stands at a multiple of its size
		{3, 4, uint32(d.Seed)}, {4, 4, b.how.steps}, {5, 4, f(b.how.guidance)}, {6, 4, f(1)}, {model, 4, 0}, {49, 4, f(b.how.shift)}, {70, 4, f(cmp.Or(b.how.embed, 3.5))}, {18, 4, clip},
		{1, 2, uint32(d.Width / 64)}, {2, 2, uint32(d.Height / 64)},
		{8, 1, uint32(b.how.sampler)}, {17, 1, 2}, {71, 1, yes(b.how.bySize)}, // 17: seeds as other programs of today use them
	}
	const slots = 72
	list, table := make([]byte, 4+slots*2), make([]byte, 4)
	start := 4 + len(list)
	for _, e := range entries {
		binary.LittleEndian.PutUint16(list[4+e.slot*2:], uint16(len(table)))
		switch e.size {
		case 4:
			table = binary.LittleEndian.AppendUint32(table, e.v)
		case 2:
			table = binary.LittleEndian.AppendUint16(table, uint16(e.v))
		default:
			table = append(table, byte(e.v))
		}
	}
	for len(table)%4 != 0 {
		table = append(table, 0)
	}
	binary.LittleEndian.PutUint16(list, uint16(len(list)))
	binary.LittleEndian.PutUint16(list[2:], uint16(len(table)))
	binary.LittleEndian.PutUint32(table, uint32(len(list))) // the list stands right before it
	name := binary.LittleEndian.Uint16(list[4+model*2:])
	binary.LittleEndian.PutUint32(table[name:], uint32(len(table)-int(name)))
	out := binary.LittleEndian.AppendUint32(nil, uint32(start))
	out = append(append(out, list...), table...)
	out = append(binary.LittleEndian.AppendUint32(out, uint32(len(b.File))), b.File...)
	for out = append(out, 0); len(out)%4 != 0; {
		out = append(out, 0)
	}
	return out
}

// Protocol buffers: a field's number and kind, then what it holds.

func whole(to []byte, n int, v uint64) []byte {
	return binary.AppendUvarint(binary.AppendUvarint(to, uint64(n)<<3), v)
}
func chunk(to []byte, n int, b []byte) []byte {
	return append(binary.AppendUvarint(binary.AppendUvarint(to, uint64(n)<<3|2), uint64(len(b))), b...)
}
func text(to []byte, n int, s string) []byte { return chunk(to, n, []byte(s)) }

func fields(b []byte, each func(n int, v uint64, b []byte) error) error {
	bad := errors.New("not a message")
	for len(b) > 0 {
		key, size := binary.Uvarint(b)
		if size <= 0 || key>>3 == 0 || key>>3 > 1<<29 {
			return bad
		}
		b = b[size:]
		v, held := uint64(0), []byte(nil)
		switch key & 7 {
		case 0:
			if v, size = binary.Uvarint(b); size <= 0 {
				return bad
			}
		case 1:
			size = 8
		case 5:
			size = 4
		case 2:
			long, n := binary.Uvarint(b)
			if n <= 0 || long > uint64(len(b)-n) {
				return bad
			}
			size = n + int(long)
			held = b[n:size]
		default:
			return bad
		}
		if size > len(b) {
			return bad
		}
		b = b[size:]
		if err := each(int(key>>3), v, held); err != nil {
			return err
		}
	}
	return nil
}

// callStudio sends one message, and gives got each one that comes back.
func callStudio(ctx context.Context, at, what string, message []byte, got func([]byte) error) error {
	head := make([]byte, 5) // not packed, and its length
	binary.BigEndian.PutUint32(head[1:], uint32(len(message)))
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, at+grpcService+what, io.MultiReader(bytes.NewReader(head), bytes.NewReader(message)))
	if err != nil {
		return err
	}
	r.ContentLength = int64(len(head) + len(message))
	r.Header.Set("content-type", "application/grpc")
	r.Header.Set("te", "trailers")
	a, err := studioWeb().Do(r)
	if err != nil {
		return err
	}
	defer a.Body.Close()
	if a.StatusCode != http.StatusOK || !strings.HasPrefix(a.Header.Get("content-type"), "application/grpc") {
		return fmt.Errorf("answered %d", a.StatusCode)
	}
	for left := int64(maxMade * 2); ; { // of all of it: first looks come at each step
		if _, err := io.ReadFull(a.Body, head); err == io.EOF {
			break
		} else if err != nil {
			return err
		}
		size := int64(binary.BigEndian.Uint32(head[1:]))
		if left -= size; head[0] != 0 || size > maxMade || left < 0 {
			return errors.New("too much, or packed")
		}
		var b bytes.Buffer // grows with what comes, not with what was announced
		if n, err := io.CopyN(&b, a.Body, size); n != size {
			return cmp.Or(err, io.ErrUnexpectedEOF)
		}
		if err := got(b.Bytes()); err != nil {
			return err
		}
	}
	if code := cmp.Or(a.Trailer.Get("grpc-status"), a.Header.Get("grpc-status")); code != "0" {
		why, _ := url.PathUnescape(cmp.Or(a.Trailer.Get("grpc-message"), a.Header.Get("grpc-message")))
		return studioNo{code, why}
	}
	return nil
}

// studioNo is what the app says itself when it doesn't.
type studioNo struct{ code, why string }

func (n studioNo) Error() string { return "code " + n.code + ": " + n.why }
