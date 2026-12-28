package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

// Cards of a board that are too heavy for the screen they are looked at on: this computer draws one of them, out of sight, and sends the
// pictures straight to that screen over the home network. See "Drawing for another screen" in ../client/CONTRACT.md.
//
// The browser that is installed here does it, with an empty profile and two tabs. One holds the card, in the sealed frame it has on the
// desk, and reaches nothing. The other has the line to the screen. Every request of both is answered here or refused.

const (
	kindDraw   = "card"
	drawHost   = "https://draw.invalid"
	drawCard   = "https://card.invalid/page"
	mostPage   = 40 << 20 // of a card's page
	mostTouch  = 5
	oldestDraw = 152 // the first Chrome that keeps Connection-Allowlist
)

// Variables for the tests alone.
var (
	drawStands = 45 * time.Second // without a word from Hetu that the line still stands
	drawIdle   = 10 * time.Minute // without a touch
	drawJoins  = 20 * time.Second // until the screen is there
	drawSoft   = false            // a browser that draws without a graphics card will do
	drawMore   []string           // switches
)

type drawEngine struct{}

func init() { liveEngines[kindDraw] = drawEngine{} }

func (drawEngine) Offers(_ context.Context, s Settings) []Offer {
	if !s.Cards {
		return nil
	}
	_, name := findDrawer()
	if name == "" {
		return nil
	}
	return []Offer{{ID: "card", Name: name, On: true}}
}

func (drawEngine) rules() liveRules {
	return liveRules{do: []string{"stands"}, late: tooLate, longest: maxLiveFor, next: 5 * time.Second, full: "That computer is drawing a card for another screen already."}
}

// drawAsk is what a job says. Only named fields are taken, and the texts a browser needs are written here, by draw/wire.js.
type drawAsk struct {
	Page  string     `json:"page"` // the stamp of the card's page
	Seat  string     `json:"seat"` // the stamp of the sign-in that asks
	Size  drawSize   `json:"size"`
	Field drawFields `json:"line"`
}
type drawSize struct{ W, H, Scale float64 }
type drawFields struct {
	Print string     `json:"print"`
	Name  string     `json:"name"`
	Word  string     `json:"word"`
	At    []drawAt   `json:"at"`
	Video *drawVideo `json:"video,omitempty"`
}
type drawVideo struct {
	H264    int    `json:"h264"`
	Profile string `json:"profile"`
	Again   int    `json:"again"`
	Mid     int    `json:"mid"`
	CC      int    `json:"cc"`
	Time    int    `json:"time"`
}

// drawAt is an address and a port.
type drawAt struct {
	Host string
	Port int
}

func (a *drawAt) UnmarshalJSON(b []byte) error {
	var x []json.RawMessage
	if err := json.Unmarshal(b, &x); err != nil {
		return err
	}
	if len(x) != 2 {
		return errors.New("not an address")
	}
	return errors.Join(json.Unmarshal(x[0], &a.Host), json.Unmarshal(x[1], &a.Port))
}
func (a drawAt) MarshalJSON() ([]byte, error) { return json.Marshal([]any{a.Host, a.Port}) }

var (
	drawPrint   = regexp.MustCompile(`^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$`)
	drawWord    = regexp.MustCompile(`^[A-Za-z0-9+/_-]{4,64}$`)
	drawProfile = regexp.MustCompile(`^[0-9a-f]{6}$`)
	drawLocal   = regexp.MustCompile(`^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.local$`)
	drawStamp   = regexp.MustCompile(`^[0-9a-f]{64}$`)
	softDrawn   = regexp.MustCompile(`(?i)swiftshader|basic render|llvmpipe|software`)
)

// nearby: a plain number in a private range, or the name a browser hides its number behind. Anything else could have this computer send
// packets wherever Hetu says.
func nearby(host string) bool {
	if drawLocal.MatchString(host) {
		return true
	}
	a, err := netip.ParseAddr(host)
	return err == nil && a.Is4() && a.IsPrivate() && a.String() == host
}

func (f drawFields) fine(asks bool) bool {
	if !drawPrint.MatchString(f.Print) || !drawWord.MatchString(f.Name) || !drawWord.MatchString(f.Word) || len(f.At) == 0 || len(f.At) > 4 {
		return false
	}
	for _, a := range f.At {
		if !nearby(a.Host) || a.Port < 1024 || a.Port > 65535 {
			return false
		}
	}
	if !asks {
		return true
	}
	v, in := f.Video, func(n, lo, hi int) bool { return n >= lo && n <= hi }
	return v != nil && in(v.H264, 35, 127) && (v.Again == 0 || in(v.Again, 35, 127)) && drawProfile.MatchString(v.Profile) && in(v.Mid, 0, 14) && in(v.CC, 0, 14) && in(v.Time, 0, 14)
}

var errNoDraw = Trouble{"That computer couldn’t draw the card.", false}

func (drawEngine) Live(ctx context.Context, _ Settings, _ string, l Live) error {
	var ask drawAsk
	if json.Unmarshal(l.Request, &ask) != nil || !ask.Field.fine(true) || !drawStamp.MatchString(ask.Page) || !drawStamp.MatchString(ask.Seat) {
		return errNoDraw
	}
	page, err := l.Page(ask.Page)
	if err != nil {
		return errNoDraw
	}
	if drawStampOf(page) != ask.Page {
		return Trouble{"The card’s code isn’t the one that was asked for.", false}
	}
	program, _ := findDrawer()
	if program == "" {
		return Trouble{"There’s no Chrome or Edge on that computer to draw with.", true}
	}
	set, err := settingsDir()
	if err != nil {
		return err
	}
	dir := filepath.Join(set, "drawing")
	if err := os.RemoveAll(dir); err != nil { // one that a crash left behind
		return err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	defer removeSoon(dir)
	d, err := openDrawing(ctx, program, dir, page, ask.Size)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var why Trouble
		if errors.As(err, &why) {
			return why
		}
		return Trouble{"The browser didn’t start on that computer.", true}
	}
	defer d.close()
	mine, err := d.join(ask.Field, ask.Size)
	if err != nil {
		return errNoDraw
	}
	awake := stayAwake()
	defer awake()
	l.Ready()
	text, _ := json.Marshal(mine)
	l.Tell(Event{Kind: "line", Text: string(text)})
	return d.watch(ctx, l.Do)
}

// watch gives why it's over, once it is.
func (d *drawn) watch(ctx context.Context, do <-chan json.RawMessage) error {
	stands, idle, joins := time.NewTimer(drawStands), time.NewTimer(drawIdle), time.NewTimer(drawJoins)
	defer stands.Stop()
	defer idle.Stop()
	defer joins.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-d.gone:
			return Trouble{"The browser that drew the card closed.", false}
		case <-do: // Hetu says so only while the screen is signed in and asks
			stands.Reset(drawStands)
		case <-stands.C:
			return Trouble{"Hetu didn’t say that the line still stands, so that computer ended it.", false}
		case <-idle.C:
			return Trouble{"Nobody touched the card for a while, so that computer stopped drawing it.", false}
		case <-joins.C:
			return Trouble{"The two didn’t find each other. Both have to be on the same home network.", false}
		case s := <-d.says:
			switch s {
			case "touch":
				idle.Reset(drawIdle)
			case "connected":
				joins.Stop()
			default:
				return Trouble{"The line to that computer dropped.", false}
			}
		}
	}
}

func drawStampOf(b []byte) string { s := sha256.Sum256(b); return hex.EncodeToString(s[:]) }

// allow asks whoever is here. "Until midnight" is for the one sign-in that asked, so another device of the same person asks again.
func (drawEngine) allow(ctx context.Context, c *client, j *job) (string, error) {
	var ask drawAsk
	if json.Unmarshal(j.request, &ask) != nil || !drawStamp.MatchString(ask.Seat) {
		return "", errNoDraw
	}
	name := visible(j.by.Name)
	if name == "" {
		name = "A card"
	}
	if err := c.mayDo(ctx, j, kindDraw+" "+ask.Seat, func(s *State) { s.Draws = true }); err != nil {
		return "", err
	}
	c.change(func(s *State) { s.Drawn = name })
	return c.whatOf(j), nil
}

// drawsHere: whether this client could draw a card here, if it was switched on.
func drawsHere() bool { _, name := findDrawer(); return name != "" }

// letCards turns drawing cards for another screen on or off.
func letCards(s Settings, args []string) error {
	if len(args) != 1 || args[0] != "on" && args[0] != "off" {
		return errors.New("Say cards on, or cards off.")
	}
	if s.Cards = args[0] == "on"; s.Cards && !drawsHere() {
		return errors.New("There’s no browser on this computer that Hetu can draw with. Install Chrome, then try again.")
	}
	if err := save(s); err != nil {
		return err
	}
	if s.Cards {
		show("This computer can draw a heavy card for another screen of yours on the same network. It asks here first.")
	} else {
		show("This computer draws no cards for other screens.")
	}
	return nil
}
