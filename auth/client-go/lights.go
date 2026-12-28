package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/netip"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// What someone set up at this computer for its lights, and the yes that a Lights card needs. light.go does the rest.

// Lights is kept with the settings. Lamps are all the Bridge has, so the list can be shown without asking it.
type Lights struct {
	Bridge Bridge      `json:"bridge"`
	Lamps  []KnownLamp `json:"lamps"`
	Most   int         `json:"most,omitempty"`  // the highest brightness, in percent; 0 is the usual one
	Night  bool        `json:"night,omitempty"` // whether a good night may put them out
	Off    bool        `json:"off,omitempty"`   // "Stop the Lights" was pressed. Until someone here undoes it, no card gets them, allowed or not
	Count  int         `json:"count,omitempty"` // how many lamps got an ID. None is given out twice, because a card's yes names them
	Cards  []LightCard `json:"cards,omitempty"`
}

// KnownLamp is ticked when boards may use it.
type KnownLamp struct {
	Lamp
	On bool `json:"on"`
}

const (
	usualBright = 60
	mostCards   = 30
	newCard     = "new" // the offer for a card that isn't allowed yet
)

var cardID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,59}$`)

// lights is one for the whole client, because it remembers when each lamp last changed.
var lights = newLightEngine(Settings.lightHome)

func init() { liveEngines["light"] = lights }

// lightHome is what the cards may use now. A computer that was paired before there were lights has none.
func (s Settings) lightHome() LightHome {
	if s.Lights == nil || !slices.Contains(s.May, "light") {
		return LightHome{}
	}
	h := LightHome{Bridge: s.Lights.Bridge, Lamps: []Lamp{}, Cards: slices.Clone(s.Lights.Cards), Off: s.Lights.Off}
	for _, l := range s.Lights.Lamps {
		if l.On {
			h.Lamps = append(h.Lamps, l.Lamp)
		}
	}
	for i := range h.Cards {
		h.Cards[i].Most, h.Cards[i].Night = float64(s.Lights.most())/100, s.Lights.Night
	}
	return h
}

func (l Lights) most() int {
	if l.Most < 1 || l.Most > 100 {
		return usualBright
	}
	return l.Most
}

func (*lightEngine) rules() liveRules {
	return liveRules{do: []string{"light", "end"}, late: time.Second, newest: true, full: "The lights are in use already. Stop them first."}
}

// halt ends a good night too, which goes on after its job, and keeps the lights stopped: an allowed card needs no question, so Hetu
// could start it again at once.
func (e *lightEngine) halt() {
	e.halted.Store(true)
	err := alter(func(s *Settings) error {
		if s.Lights != nil {
			s.Lights.Off = true
		}
		return nil
	})
	if err != nil {
		e.shut.Store(true) // until this program starts again
	}
}

// allow lets a card go on that is on the list, and asks about any other. The yes is for the lamps that are ticked at that moment.
func (e *lightEngine) allow(ctx context.Context, c *client, j *job) (string, error) {
	if e.asleep.Load() || e.shut.Load() {
		return "", Trouble{"The lights are stopped at that computer.", true}
	}
	s, err := load()
	if err != nil {
		return "", err
	}
	id, home := c.whatOf(j), e.home(s)
	if home.Off {
		return "", Trouble{"The lights are stopped at that computer.", true}
	}
	if id == newCard {
		var r struct{ Card, Name, Board string }
		if json.Unmarshal(j.request, &r) != nil || !cardID.MatchString(r.Card) || r.Card == newCard {
			return "", Trouble{"The Hetu client didn’t understand that.", false}
		}
		if id = r.Card; !slices.ContainsFunc(home.Cards, func(c LightCard) bool { return c.Card == id }) {
			if err := e.askAbout(ctx, c, j, home, LightCard{Card: id, Name: cardName(r.Board, r.Name)}); err != nil {
				return "", err
			}
			if s, err = load(); err != nil {
				return "", err
			}
			home = e.home(s)
		}
	}
	card, _, ok := home.card(id)
	if !ok {
		return "", Trouble{"None of that card’s lamps is ticked at that computer any more. Take the card off the list there, then start again.", true}
	}
	c.change(func(s *State) { // which holds c.mu
		j.what, s.Lights = id, card.Name
	})
	return id, nil
}

func (e *lightEngine) askAbout(ctx context.Context, c *client, j *job, home LightHome, card LightCard) error {
	if len(home.Cards) >= mostCards {
		return Trouble{fmt.Sprintf("%d cards may use the lights at that computer already. Take one off the list there first.", mostCards), true}
	}
	names := []string{}
	for _, l := range home.Lamps {
		names, card.Lamps = append(names, l.Name), append(card.Lamps, l.ID)
	}
	j.by.Card = card.Card
	if _, err := c.question(ctx, j, func(s *State) { s.Card, s.Lamps = card.Name, strings.Join(names, ", ") }); err != nil {
		return err
	}
	return alter(func(s *Settings) error { // it may have taken two minutes
		if now := e.home(*s); s.Lights == nil || now.Off || now.Bridge != home.Bridge || !slices.Equal(now.Lamps, home.Lamps) {
			return Trouble{"The lamps at that computer changed meanwhile. Start again.", true}
		}
		s.Lights.Cards = append(s.Lights.Cards, card)
		return nil
	})
}

// cardName is a card as Hetu calls it, on one line.
func cardName(board, name string) string {
	tidy := func(t, or string) string {
		if t = strings.Join(strings.Fields(plain(cut(t, 60))), " "); t == "" {
			return or
		}
		return t
	}
	return tidy(board, "A board") + ": " + tidy(name, "Lights")
}

// wake puts right what a crash left, when the client starts. The network may not be there yet.
func (e *lightEngine) wake(ctx context.Context, s Settings) {
	for _, later := range []time.Duration{0, 30 * time.Second, 2 * time.Minute, 10 * time.Minute} {
		if sleep(ctx, later); ctx.Err() != nil || s.Lights == nil {
			return
		}
		if e.PutRight(ctx, s) == nil {
			return
		}
	}
}

// ---------- what someone does here ----------

const lightsHelp = `Say one of these:
  lights pair <address>     connect the Hue Bridge there, after a press on its round button
  lights look               look for new lamps
  lights lamp <name> on|off   let boards use a lamp, or stop that
  lights most <percent>     the highest brightness
  lights night on|off       let a good night put the lamps out
  lights off                stop the lights, and keep them stopped
  lights on                 let the cards on the list use them again
  lights stop <card>        take a card off the list
  lights forget             forget the Bridge`

func setLights(ctx context.Context, s Settings, args []string) error {
	what, with := "", ""
	if len(args) > 0 {
		what = args[0]
	}
	if len(args) > 1 {
		with = args[1]
	}
	if what == "pair" && with != "" {
		return pairLights(ctx, s, with)
	}
	if what == "" || !slices.Contains([]string{"forget", "look", "on", "off"}, what) && with == "" {
		return errors.New(lightsHelp)
	}
	none := errors.New("No Hue Bridge is connected yet.")
	if s.Lights == nil {
		return none
	}
	var found []lampNow
	if what == "look" { // before the settings are locked: the Bridge may take a while
		var err error
		if found, err = lampsOf(ctx, s.Lights.Bridge); err != nil {
			return err
		}
	}
	return alter(func(now *Settings) error {
		if now.Lights == nil || now.Lights.Bridge.ID != s.Lights.Bridge.ID {
			return none
		}
		if what == "forget" {
			now.Lights = nil
			show("The Hue Bridge is forgotten here. Also remove “hetu#home” from the connected apps in the Hue app, so its key stops working.")
			return nil
		}
		return now.Lights.set(what, with, args, found)
	})
}

func (set *Lights) set(what, with string, args []string, found []lampNow) error {
	switch what {
	case "look":
		set.know(found)
		show("%d %s.", len(set.Lamps), plural(len(set.Lamps), "lamp"))
	case "on", "off":
		set.Off = what == "off"
	case "lamp":
		i := slices.IndexFunc(set.Lamps, func(l KnownLamp) bool { return l.ID == with })
		if i < 0 || len(args) != 3 || args[2] != "on" && args[2] != "off" {
			return errors.New("Say which lamp, and on or off.")
		}
		ticked := 0
		for _, l := range set.Lamps {
			if l.On {
				ticked++
			}
		}
		on := args[2] == "on"
		if on && !set.Lamps[i].On && ticked >= maxLamps {
			return fmt.Errorf("%d lamps at most, because the Bridge can’t change more in time. Untick one first.", maxLamps)
		}
		set.Lamps[i].On = on
	case "most":
		n, err := strconv.Atoi(with)
		if err != nil || n < 1 || n > 100 {
			return errors.New("Give a number of percent, from 1 to 100.")
		}
		set.Most = n
	case "night":
		if with != "on" && with != "off" {
			return errors.New("Say lights night on, or lights night off.")
		}
		set.Night = with == "on"
	case "stop":
		had := len(set.Cards)
		if set.Cards = slices.DeleteFunc(set.Cards, func(c LightCard) bool { return c.Card == with }); len(set.Cards) == had {
			return errors.New("That card isn’t on the list.")
		}
	default:
		return errors.New(lightsHelp)
	}
	return nil
}

func pairLights(ctx context.Context, s Settings, at string) error {
	if !slices.Contains(s.May, "light") {
		return errors.New("This computer was paired with Hetu before there were lights. Pair it with Hetu again first.")
	}
	if ip, err := netip.ParseAddr(at); err != nil || !ip.Is4() || !ip.IsPrivate() {
		return errors.New("Give the Bridge’s address on your home network, such as 192.168.1.20. The Hue app shows it in the Bridge’s settings.")
	}
	b, err := pairBridge(ctx, at)
	if err != nil {
		return err
	}
	found, missed := lampsOf(ctx, b)
	err = alter(func(now *Settings) error {
		if now.ID != s.ID || !slices.Contains(now.May, "light") {
			return errForgotten
		}
		if now.Lights == nil || now.Lights.Bridge.ID != b.ID {
			now.Lights = &Lights{Lamps: []KnownLamp{}}
		}
		now.Lights.Bridge = b // the same one again keeps its ticks
		if missed == nil {    // otherwise "look" finds them
			now.Lights.know(found)
		}
		return nil
	})
	if err != nil {
		return err
	}
	show("Connected to the Hue Bridge with the ID %s. Compare it with the one on the Bridge. No lamp is ticked yet.", strings.ToUpper(b.ID))
	return nil
}

// know takes the lamps the Bridge has now. They keep the names and ticks they had. One without a brightness can't follow anything.
func (set *Lights) know(found []lampNow) {
	had := set.Lamps
	set.Lamps = []KnownLamp{}
	for _, n := range found {
		if n.Dimming == nil || !lampID.MatchString(n.ID) {
			continue
		}
		name := strings.Join(strings.Fields(n.Metadata.Name), " ")
		if name == "" {
			name = "Lamp"
		}
		l := KnownLamp{Lamp: Lamp{Name: name, Hue: n.ID}}
		if i := slices.IndexFunc(had, func(h KnownLamp) bool { return h.Hue == n.ID }); i >= 0 {
			l.ID, l.On = had[i].ID, had[i].On
		} else {
			set.Count++
			l.ID = fmt.Sprintf("lamp-%d", set.Count) // not from its name, which would tell Hetu about the home
		}
		set.Lamps = append(set.Lamps, l)
	}
}

// lightsForFront holds no address and no key.
func (s Settings) lightsForFront() any {
	if s.Lights == nil {
		return nil
	}
	type lamp struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		On   bool   `json:"on"`
	}
	type card struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	lamps, cards := []lamp{}, []card{}
	for _, l := range s.Lights.Lamps {
		lamps = append(lamps, lamp{l.ID, l.Name, l.On})
	}
	for _, c := range s.Lights.Cards {
		cards = append(cards, card{c.Card, c.Name})
	}
	return map[string]any{"bridge": strings.ToUpper(s.Lights.Bridge.ID), "lamps": lamps, "most": s.Lights.most(), "night": s.Lights.Night, "off": s.Lights.Off, "cards": cards}
}

// forgetLights drops the note about lamps that were held. A job that still runs has what it needs to put them back.
func forgetLights() error {
	file, err := heldFile()
	if err != nil {
		return err
	}
	if err := os.Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}
