package main

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"
)

// Travel mode: for some days, whoever this computer belongs to opens Browser cards here from afar, with nobody at the computer to say yes.
//
//   - Someone gets it ready once, at this computer. In the ten minutes after that press it takes one passkey, which has to sign a number made here.
//   - From then on that passkey turns it on from anywhere, until a day of at most 30 from now. Each day it's asked for again, on each device.
//   - Each browser that is opened is signed for by a key that never leaves the device, over a new number from here. So a copied sign-in opens nothing.
//   - Hetu passes all of it on and decides none of it: what is signed is checked here (travel_proof.go).
//
// It covers Browser cards alone. What an AI asks for still needs a yes here, reading a page in such a browser too.

const (
	travelDays    = 30
	travelOpenFor = 10 * time.Minute    // after the press here, for a passkey
	travelFresh   = 24 * time.Hour      // a device's passkey counts that long
	travelUnused  = 90 * 24 * time.Hour // then it has to be got ready again
	numberFor     = 5 * time.Minute
	maxNumbers    = 40
	maxPasskeys   = 5
	maxDevices    = 5
	maxTravelled  = 50 // entries of what was opened
)

var travelNow = time.Now // for the tests alone

// Travel is kept in a file of its own: a change in the settings closes what is open here.
type Travel struct {
	For    string            `json:"for"`             // the pairing it's for
	Keys   []TravelPasskey   `json:"keys,omitempty"`  // which may turn it on
	Waits  time.Time         `json:"waits,omitzero"`  // until when one more is taken
	Used   time.Time         `json:"used,omitzero"`   // when it was got ready or used last
	Latest time.Time         `json:"latest,omitzero"` // the latest this computer's clock ever said, so setting it back gives no more days
	On     *TravelOn         `json:"on,omitempty"`
	Opened []TravelledOpened `json:"opened,omitempty"` // the newest last
}

type TravelPasskey struct {
	ID  string    `json:"id"`
	Key string    `json:"key"`
	At  time.Time `json:"at"`
}

type TravelOn struct {
	Until   string         `json:"until"` // the last day, by this computer's calendar
	By      string         `json:"by"`    // the passkey
	Devices []TravelDevice `json:"devices"`
}

type TravelDevice struct {
	Key  string    `json:"key"`
	Name string    `json:"name"`
	By   string    `json:"by"`
	At   time.Time `json:"at"` // when its passkey was used last
}

// TravelledOpened is a browser that was opened this way, and the first site in it.
type TravelledOpened struct {
	At     time.Time `json:"at"`
	Device string    `json:"device"`
	Host   string    `json:"host,omitempty"`
}

func travelFile() (string, error) {
	d, err := settingsDir()
	return filepath.Join(d, "travel.json"), err
}

func travelFor(s Settings) string { return s.Hetu + " " + s.ID } // the token may be renewed

// loadTravel gives what counts now: nothing of another pairing, nothing that has run out. One that can't be read is a no.
func loadTravel(s Settings) (t Travel) {
	if file, err := travelFile(); err == nil && s.Token != "" {
		if b, err := os.ReadFile(file); err == nil && json.Unmarshal(b, &t) != nil {
			t = Travel{}
		}
	}
	if t.For != travelFor(s) || s.Token == "" {
		return Travel{For: travelFor(s)}
	}
	now := t.now()
	if now.Sub(t.Used) > travelUnused {
		t.Keys, t.On = nil, nil
	}
	if !now.Before(t.Waits) {
		t.Waits = time.Time{}
	}
	if t.On != nil {
		if end, err := endOf(t.On.Until, now); err != nil || !now.Before(end) || !t.has(t.On.By) || !s.Browser {
			t.On = nil
		}
	}
	return t
}

// now is what the clock says, or the latest it ever said.
func (t Travel) now() time.Time {
	if now := travelNow(); now.After(t.Latest) {
		return now
	}
	return t.Latest
}

func (t Travel) has(passkey string) bool {
	return slices.ContainsFunc(t.Keys, func(k TravelPasskey) bool { return k.ID == passkey })
}

// endOf is the end of that day here, if it's today or at most 30 days off.
func endOf(day string, now time.Time) (time.Time, error) {
	d, err := time.ParseInLocation(time.DateOnly, day, time.Local)
	if err != nil {
		return d, errTravelText
	}
	y, m, today := now.In(time.Local).Date()
	if d.Before(time.Date(y, m, today, 0, 0, 0, 0, time.Local)) {
		return d, Trouble{"That day is over at that computer.", true}
	}
	if d.After(time.Date(y, m, today+travelDays, 0, 0, 0, 0, time.Local)) {
		return d, Trouble{fmt.Sprintf("Travel mode lasts %d days at most.", travelDays), true}
	}
	y, m, last := d.Date()
	return time.Date(y, m, last+1, 0, 0, 0, 0, time.Local), nil
}

// alterTravel changes it, one at a time of all the programs that do. f's error leaves it as it was.
func alterTravel(s Settings, f func(*Travel) error) error {
	return locked(func() error {
		t := loadTravel(s)
		t.Latest = t.now()
		if err := f(&t); err != nil {
			return err
		}
		file, err := travelFile()
		if err != nil {
			return err
		}
		b, err := json.MarshalIndent(t, "", "  ")
		if err != nil {
			return err
		}
		return write(file, append(b, '\n'))
	})
}

func forgetTravel() error {
	file, err := travelFile()
	if err != nil {
		return err
	}
	if err := os.Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// ---------- at this computer ----------

// setTravel is the command: on gets it ready, or lets one more passkey in; end ends the days that are on; off takes everything back.
func setTravel(s Settings, args []string) error {
	what := ""
	if len(args) == 1 {
		what = args[0]
	}
	if s.Token == "" {
		return errors.New("Pair this computer first.")
	}
	switch what {
	case "on":
		if !s.Browser || !browses(s) {
			return errors.New("Travel mode opens Browser cards, and those can’t open a browser here yet. Switch that on first.")
		}
		if err := alterTravel(s, func(t *Travel) error {
			if len(t.Keys) >= maxPasskeys {
				return fmt.Errorf("%d passkeys is the most. Switch travel mode off here and on again to begin anew.", maxPasskeys)
			}
			t.Latest = travelNow() // whoever is here sees the clock
			t.Used, t.Waits = t.Latest, t.Latest.Add(travelOpenFor)
			return nil
		}); err != nil {
			return err
		}
		show("This computer takes one passkey in the next ten minutes. Open Hetu’s Settings, Computers, and use it there.")
	case "end":
		if err := alterTravel(s, func(t *Travel) error { t.On = nil; return nil }); err != nil {
			return err
		}
		show("Travel mode is over on this computer. Your passkey can turn it on again.")
	case "off":
		if err := locked(forgetTravel); err != nil {
			return err
		}
		show("Travel mode can’t be turned on for this computer any more.")
	default:
		return errors.New("Say travel on, travel end or travel off.")
	}
	return nil
}

// travelForFront is what the app shows.
func (s Settings) travelForFront() map[string]any {
	t := loadTravel(s)
	opened := []map[string]any{}
	for _, o := range slices.Backward(t.Opened) {
		opened = append(opened, map[string]any{"at": o.At.Local().Format("Jan 2, 3:04 PM"), "device": plain(o.Device), "host": plain(o.Host)})
	}
	return map[string]any{"keys": len(t.Keys), "waits": !t.Waits.IsZero(), "until": t.until(), "opened": opened}
}

func (t Travel) until() string {
	if t.On == nil {
		return ""
	}
	return t.On.Until
}

// TravelOffer is what Hetu hears of it, to show.
type TravelOffer struct {
	Ready bool   `json:"ready,omitempty"`
	Waits bool   `json:"waits,omitempty"` // for a passkey
	Until string `json:"until,omitempty"`
}

func offerOfTravel(s Settings) TravelOffer {
	t := loadTravel(s)
	return TravelOffer{len(t.Keys) > 0, !t.Waits.IsZero(), t.until()}
}

// ---------- from Hetu ----------

// numbers are made here for what is signed. Each counts once, and not for long.
type travelNumbers struct {
	mu   sync.Mutex
	made []madeNumber
}

type madeNumber struct {
	is    string
	until time.Time
}

func (n *travelNumbers) next() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // it never fails
	n.mu.Lock()
	defer n.mu.Unlock()
	if len(n.made) >= maxNumbers {
		n.made = n.made[1:]
	}
	is := base64.RawURLEncoding.EncodeToString(b)
	n.made = append(n.made, madeNumber{is, time.Now().Add(numberFor)})
	return is
}

func (n *travelNumbers) use(is string) bool {
	n.mu.Lock()
	defer n.mu.Unlock()
	i := slices.IndexFunc(n.made, func(m madeNumber) bool { return m.is == is })
	if is == "" || i < 0 {
		return false
	}
	good := time.Now().Before(n.made[i].until)
	n.made = slices.Delete(n.made, i, i+1)
	return good
}

type travelAsk struct {
	Do     string
	Device string // of number: whose turn it is
	Said   string
	Proof  passkeyProof
	Key    string // of key: the passkey's public one
}

// TravelSays is the answer.
type TravelSays struct {
	N       string   `json:"n"`
	OK      bool     `json:"ok"`
	Error   string   `json:"error,omitempty"`
	Numbers []string `json:"numbers,omitempty"`
	Today   string   `json:"today,omitempty"`
	Fresh   bool     `json:"fresh,omitempty"` // that device needs no passkey now
}

// takeTravel answers one thing Hetu asks about travel mode.
func (c *client) takeTravel(n string, do json.RawMessage) {
	var a travelAsk
	if len(do) > maxDo || json.Unmarshal(do, &a) != nil {
		return
	}
	says := TravelSays{N: n}
	s, err := load()
	if err == nil {
		err = c.doTravel(s, a, &says)
	}
	if says.OK = err == nil; err != nil {
		says.Error = c.travelNo(err).Text
	}
	if c.lookTravel(s) {
		c.offer(false)
	}
	body, _ := json.Marshal(says)
	if status, err := post(c.ctx, c.to.Hetu+"/desk/client/travel", c.to.Token, body, &struct{}{}); err == nil && status == http.StatusUnauthorized {
		c.end(errRemoved)
	}
}

// travelNo is an error in words for Hetu. What isn't in words stays here.
func (c *client) travelNo(err error) Trouble {
	var why Trouble
	if !errors.As(err, &why) {
		c.log("Something went wrong: %v", err)
		why = Trouble{"Something went wrong in the Hetu client.", true}
	}
	return why
}

func (c *client) doTravel(s Settings, a travelAsk, says *TravelSays) error {
	switch a.Do {
	case "number":
		t := loadTravel(s)
		says.Numbers, says.Today = []string{c.numbers.next(), c.numbers.next()}, t.now().Local().Format(time.DateOnly)
		says.Fresh = t.device(a.Device) != nil
		return nil
	case "key":
		if _, err := c.readTravel(s, a.Said, forKey); err != nil {
			return err
		}
		return alterTravel(s, func(t *Travel) error {
			if t.Waits.IsZero() {
				return Trouble{"Press “Get ready to travel” in the Hetu app on that computer first.", true}
			}
			key, err := passkeyKey(a.Key)
			if err != nil {
				return err
			}
			if !isTravelKey(a.Proof.ID) {
				return errProof
			}
			if err := passkeySigned(a.Proof, key, s.Hetu, a.Said); err != nil {
				return err
			}
			t.Keys = slices.DeleteFunc(t.Keys, func(k TravelPasskey) bool { return k.ID == a.Proof.ID })
			t.Keys = append(t.Keys, TravelPasskey{a.Proof.ID, a.Key, t.now()})
			t.Waits, t.Used = time.Time{}, t.now() // one for each press
			return nil
		})
	case "on", "day":
		purpose := map[string]string{"on": forOn, "day": forDay}[a.Do]
		text, err := c.readTravel(s, a.Said, purpose)
		if err != nil {
			return err
		}
		if k, err := passkeyKey(text.Device); err != nil || !isEC(k) {
			return errTravelText
		}
		return alterTravel(s, func(t *Travel) error {
			if !s.Browser {
				return Trouble{"Browser cards are switched off at that computer.", true}
			}
			i := slices.IndexFunc(t.Keys, func(k TravelPasskey) bool { return k.ID == a.Proof.ID })
			if i < 0 {
				return Trouble{"That computer doesn’t know this passkey. Get it ready in the Hetu app there, with the same one.", true}
			}
			key, err := passkeyKey(t.Keys[i].Key)
			if err != nil {
				return err
			}
			if err := passkeySigned(a.Proof, key, s.Hetu, a.Said); err != nil {
				return err
			}
			now := t.now()
			if purpose == forOn {
				if _, err := endOf(text.Until, now); err != nil {
					return err
				}
				t.On = &TravelOn{Until: text.Until, By: a.Proof.ID}
			} else if t.On == nil {
				return errNotTraveling
			}
			t.On.Devices = slices.DeleteFunc(t.On.Devices, func(d TravelDevice) bool { return d.Key == text.Device || now.Sub(d.At) >= travelFresh })
			if len(t.On.Devices) >= maxDevices {
				t.On.Devices = t.On.Devices[1:]
			}
			t.On.Devices = append(t.On.Devices, TravelDevice{text.Device, text.Name, a.Proof.ID, now})
			t.Used = now
			return nil
		})
	case "off":
		err := alterTravel(s, func(t *Travel) error { t.On = nil; return nil })
		c.closeTravel()
		return err
	}
	return Trouble{"That needs a newer Hetu client.", true}
}

var errNotTraveling = Trouble{"Travel mode isn’t on at that computer.", true}

// readTravel reads a signed text that is for this Hetu, this computer and a number it made. The number is used up, whatever comes of it.
func (c *client) readTravel(s Settings, said, purpose string) (travelText, error) {
	t, err := readSigned(said, purpose)
	if err != nil {
		return t, err
	}
	if !c.numbers.use(t.Computers[s.ID]) {
		return t, Trouble{"That took too long. Try again.", true}
	}
	if t.Origin != s.Hetu {
		return t, errProof
	}
	return t, nil
}

// device is one whose passkey was used here in the last day.
func (t *Travel) device(key string) *TravelDevice {
	if t.On == nil || key == "" {
		return nil
	}
	for i, d := range t.On.Devices {
		if d.Key == key && t.has(d.By) && t.now().Sub(d.At) < travelFresh {
			return &t.On.Devices[i]
		}
	}
	return nil
}

// travels: whether a browser may open because of travel mode. asked: the job comes with a signature, so nobody is asked here when it's a no:
// whoever sent it is far away.
func (c *client) travels(j *job) (asked bool, err error) {
	var r struct{ Travel *struct{ Said, Sig string } }
	if j.engine != "browser" || json.Unmarshal(j.request, &r) != nil || r.Travel == nil {
		return false, nil
	}
	s, err := load()
	if err != nil {
		return true, err
	}
	text, err := c.readTravel(s, r.Travel.Said, forOpen)
	if err != nil {
		return true, c.travelNo(err)
	}
	err = alterTravel(s, func(t *Travel) error {
		if t.On == nil {
			return errNotTraveling
		}
		d := t.device(text.Device)
		if d == nil || !deviceSigned(text.Device, r.Travel.Said, r.Travel.Sig) {
			return Trouble{"That device has to use its passkey again first.", true}
		}
		t.Used = t.now()
		if t.Opened = append(t.Opened, TravelledOpened{At: t.Used, Device: d.Name}); len(t.Opened) > maxTravelled {
			t.Opened = t.Opened[len(t.Opened)-maxTravelled:]
		}
		return nil
	})
	if err != nil {
		return true, c.travelNo(err)
	}
	c.mu.Lock()
	j.live.travels = true
	c.mu.Unlock()
	return true, nil
}

// travelled writes down the first site in a browser that was opened this way.
func (c *client) travelled(j *job, host string) {
	c.mu.Lock()
	first := j.live.travels && !j.live.told && host != ""
	j.live.told = j.live.told || first
	c.mu.Unlock()
	if !first {
		return
	}
	if s, err := load(); err == nil {
		_ = alterTravel(s, func(t *Travel) error {
			if n := len(t.Opened); n > 0 {
				t.Opened[n-1].Host = cut(host, 253)
			}
			return nil
		})
	}
}

// closeTravel closes what is open only because of travel mode.
func (c *client) closeTravel() {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, j := range c.jobs {
		if j.live != nil && j.live.travels {
			j.stop(Trouble{"Travel mode is over, so that computer closed it.", false})
		}
	}
}

// keepTravel drops the passkeys that were removed in Hetu since.
func (c *client) keepTravel(s Settings, passkeys []string) {
	gone := func(k TravelPasskey) bool { return !slices.Contains(passkeys, k.ID) }
	if passkeys == nil || !slices.ContainsFunc(loadTravel(s).Keys, gone) {
		return
	}
	_ = alterTravel(s, func(t *Travel) error {
		t.Keys = slices.DeleteFunc(t.Keys, gone)
		if t.On != nil && !t.has(t.On.By) {
			t.On = nil
		}
		return nil
	})
}

// lookTravel sees what became of it: it was ended here, its last day is over, or the clock was moved. changed: Hetu should hear.
func (c *client) lookTravel(s Settings) (changed bool) {
	t := loadTravel(s)
	if (len(t.Keys) > 0 || t.On != nil) && t.now().Sub(t.Latest) > 5*time.Minute {
		_ = alterTravel(s, func(*Travel) error { return nil }) // which writes down how late it is
	}
	if t.On == nil {
		c.closeTravel()
	}
	is, _ := json.Marshal(offerOfTravel(s))
	c.change(func(st *State) { // which holds c.mu
		st.Travel = t.until()
		changed, c.travelIs = c.travelIs != string(is), string(is)
	})
	return changed
}
