package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"regexp"
	"strings"
	"time"
)

// A Philips Hue Bridge on the home network. While lights run there are three things this can do: read a lamp, set its color and brightness, and
// put it out. It can't switch one on, and it has no scenes, groups, settings or Entertainment streaming. Pairing and the list of lamps are for
// the person at this computer, never for a job.

// Bridge is where it is and who it is. It's kept with the client's token, and none of it goes to Hetu, into a log or into an error.
type Bridge struct {
	At  string `json:"at"`  // a private address
	ID  string `json:"id"`  // the Bridge's own, from its certificate when it was paired
	Key string `json:"key"` // what it gave this client
}

//go:embed hue-roots.pem
var hueRoots []byte

// Variables for the tests alone.
var (
	bridgeRoots = func() *x509.CertPool {
		pool := x509.NewCertPool()
		pool.AppendCertsFromPEM(hueRoots)
		return pool
	}()
	bridgeDial = (&net.Dialer{Timeout: 2 * time.Second}).DialContext
)

var (
	bridgeID = regexp.MustCompile(`^[0-9a-f]{16}$`)
	bridgeKy = regexp.MustCompile(`^[A-Za-z0-9-]{10,100}$`)
	lampID   = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)
)

var (
	errOtherBridge = Trouble{"The Hue Bridge at home isn’t the one that was paired. Pair it again at that computer.", true}
	errNoBridge    = Trouble{"The Hue Bridge doesn’t answer.", true}
	errBridgeKey   = Trouble{"The Hue Bridge doesn’t know this computer any more. Pair it again at that computer.", true}
	errBridgeBusy  = errors.New("the Bridge is busy")
)

// bridgeWeb is a way to speak to one Bridge and to nothing else. id "" is for pairing alone: any real Bridge will do, and found gets its ID.
func bridgeWeb(at, id string, found func(id string)) (*http.Client, string, error) {
	ip, err := netip.ParseAddr(at)
	if err != nil || !ip.Is4() || !ip.IsPrivate() {
		return nil, "", Trouble{"That isn’t an address on a home network.", true}
	}
	if id != "" && !bridgeID.MatchString(id) {
		return nil, "", errOtherBridge
	}
	where := netip.AddrPortFrom(ip, 443).String()
	return &http.Client{
		Timeout:       3 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		Transport: &http.Transport{
			Proxy:              nil,
			DialContext:        func(ctx context.Context, _, _ string) (net.Conn, error) { return bridgeDial(ctx, "tcp4", where) },
			MaxConnsPerHost:    1,
			IdleConnTimeout:    30 * time.Second,
			DisableCompression: true,
			TLSClientConfig: &tls.Config{
				MinVersion: tls.VersionTLS12,
				// This doesn't leave the check out. A Bridge's certificate has its ID as the common name, and no host name or address, which is all that
				// Go's own check looks at. So checkBridge does the whole of it, on every connection, resumed ones too.
				InsecureSkipVerify: true,
				VerifyConnection: func(c tls.ConnectionState) error {
					is, err := checkBridge(c.PeerCertificates)
					if err == nil && id != "" && is != id {
						err = errOtherBridge
					}
					if err == nil && found != nil {
						found(is)
					}
					return err
				},
			},
		},
	}, "https://" + ip.String(), nil
}

// checkBridge gives the ID in a certificate that Hue signed.
func checkBridge(shown []*x509.Certificate) (string, error) {
	if len(shown) == 0 {
		return "", errOtherBridge
	}
	between := x509.NewCertPool()
	for _, c := range shown[1:] {
		between.AddCert(c)
	}
	if _, err := shown[0].Verify(x509.VerifyOptions{Roots: bridgeRoots, Intermediates: between}); err != nil {
		return "", Trouble{"The Hue Bridge couldn’t show that it’s a real one. Update it in the Hue app, then try again.", true}
	}
	id := strings.ToLower(shown[0].Subject.CommonName)
	if shown[0].IsCA || !bridgeID.MatchString(id) {
		return "", errOtherBridge
	}
	return id, nil
}

// ask sends one request and reads a short answer into it. A failure never holds the address or the key.
func (b Bridge) ask(ctx context.Context, web *http.Client, base, method, path string, body, into any) error {
	var send io.Reader
	if body != nil {
		j, err := json.Marshal(body)
		if err != nil {
			return errors.New("the request to the Bridge couldn’t be written")
		}
		send = bytes.NewReader(j)
	}
	r, err := http.NewRequestWithContext(ctx, method, base+path, send)
	if err != nil {
		return errNoBridge
	}
	if b.Key != "" {
		r.Header.Set("hue-application-key", b.Key)
	}
	if body != nil {
		r.Header.Set("content-type", "application/json")
	}
	a, err := web.Do(r)
	if err != nil {
		var why Trouble
		if errors.As(err, &why) {
			return why
		}
		return errNoBridge
	}
	defer a.Body.Close()
	got, err := io.ReadAll(io.LimitReader(a.Body, 1<<20))
	switch {
	case err != nil:
		return errNoBridge
	case a.StatusCode == http.StatusUnauthorized || a.StatusCode == http.StatusForbidden:
		return errBridgeKey
	case a.StatusCode == http.StatusTooManyRequests || a.StatusCode >= 500:
		return errBridgeBusy
	case a.StatusCode != http.StatusOK:
		return fmt.Errorf("the Bridge said %d", a.StatusCode)
	}
	if into != nil && json.Unmarshal(got, into) != nil {
		return errors.New("the Bridge’s answer can’t be read")
	}
	return nil
}

// lampNow is a lamp as the Bridge tells it.
type lampNow struct {
	ID       string `json:"id"`
	Metadata struct {
		Name string `json:"name"`
	} `json:"metadata"`
	On struct {
		On bool `json:"on"`
	} `json:"on"`
	Dimming *struct {
		Brightness float64 `json:"brightness"`
		Min        float64 `json:"min_dim_level"`
	} `json:"dimming"`
	Color *struct {
		XY    xy `json:"xy"`
		Gamut *struct{ Red, Green, Blue xy }
	} `json:"color"`
	White *struct {
		Mirek *int `json:"mirek"`
		Valid bool `json:"mirek_valid"`
	} `json:"color_temperature"`
}

type xy struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// Look is what a lamp shows, or is to show. White, when it's there, takes the place of the color.
type Look struct {
	Bright float64 `json:"bright"` // 0 to 100
	Color  *xy     `json:"color,omitempty"`
	White  int     `json:"white,omitempty"`
}

func (n lampNow) look() Look {
	l := Look{}
	if n.Dimming != nil {
		l.Bright = n.Dimming.Brightness
	}
	if n.White != nil && n.White.Valid && n.White.Mirek != nil {
		l.White = *n.White.Mirek
	} else if n.Color != nil {
		c := n.Color.XY
		l.Color = &c
	}
	return l
}

// lamps is a line to one Bridge that can only do what a job may.
type lamps struct {
	b    Bridge
	web  *http.Client
	base string
}

func openBridge(b Bridge) (*lamps, error) {
	if !bridgeID.MatchString(b.ID) || !bridgeKy.MatchString(b.Key) {
		return nil, Trouble{"No Hue Bridge is paired with that computer.", true}
	}
	web, base, err := bridgeWeb(b.At, b.ID, nil)
	return &lamps{b, web, base}, err
}

func (l *lamps) close() { l.web.CloseIdleConnections() }

func (l *lamps) read(ctx context.Context, lamp string) (lampNow, error) {
	var a struct{ Data []lampNow }
	if !lampID.MatchString(lamp) {
		return lampNow{}, errors.New("not a lamp")
	}
	if err := l.b.ask(ctx, l.web, l.base, http.MethodGet, "/clip/v2/resource/light/"+lamp, nil, &a); err != nil {
		return lampNow{}, err
	}
	if len(a.Data) != 1 || a.Data[0].ID != lamp {
		return lampNow{}, errors.New("the Bridge told of another lamp")
	}
	return a.Data[0], nil
}

// set gives a lamp a color and a brightness, over some time. It says nothing about being on, so a lamp that is off stays off.
func (l *lamps) set(ctx context.Context, lamp string, to Look, over time.Duration) error {
	body := map[string]any{"dimming": map[string]float64{"brightness": to.Bright}, "dynamics": map[string]int64{"duration": over.Milliseconds()}}
	if to.White > 0 {
		body["color_temperature"] = map[string]int{"mirek": to.White}
	} else if to.Color != nil {
		body["color"] = map[string]xy{"xy": *to.Color}
	}
	return l.put(ctx, lamp, body)
}

// out puts a lamp out.
func (l *lamps) out(ctx context.Context, lamp string) error {
	return l.put(ctx, lamp, map[string]any{"on": map[string]bool{"on": false}})
}

func (l *lamps) put(ctx context.Context, lamp string, body any) error {
	if !lampID.MatchString(lamp) {
		return errors.New("not a lamp")
	}
	return l.b.ask(ctx, l.web, l.base, http.MethodPut, "/clip/v2/resource/light/"+lamp, body, nil)
}

// ---------- for the person at this computer, and never for a job ----------

// errPress: someone has to press the round button on the Bridge first.
var errPress = Trouble{"Press the round button on the Bridge, then try again within 30 seconds.", true}

// pairBridge asks the Bridge at an address for a key. It doesn't ask for the second key, the one for Entertainment streaming.
func pairBridge(ctx context.Context, at string) (Bridge, error) {
	b := Bridge{At: at}
	web, base, err := bridgeWeb(at, "", func(id string) { b.ID = id })
	if err != nil {
		return Bridge{}, err
	}
	defer web.CloseIdleConnections()
	var a []struct {
		Success *struct{ Username string }
		Error   *struct{ Type int }
	}
	if err := b.ask(ctx, web, base, http.MethodPost, "/api", map[string]string{"devicetype": "hetu#home"}, &a); err != nil {
		return Bridge{}, err
	}
	if len(a) == 1 && a[0].Error != nil && a[0].Error.Type == 101 {
		return Bridge{}, errPress
	}
	if len(a) != 1 || a[0].Success == nil || !bridgeKy.MatchString(a[0].Success.Username) {
		return Bridge{}, Trouble{"The Hue Bridge didn’t give a key.", true}
	}
	b.Key = a[0].Success.Username
	return b, nil
}

// lampsOf lists the lamps, to choose from here.
func lampsOf(ctx context.Context, b Bridge) ([]lampNow, error) {
	l, err := openBridge(b)
	if err != nil {
		return nil, err
	}
	defer l.close()
	var a struct{ Data []lampNow }
	if err := b.ask(ctx, l.web, l.base, http.MethodGet, "/clip/v2/resource/light", nil, &a); err != nil {
		return nil, err
	}
	for i := range a.Data {
		a.Data[i].Metadata.Name = plain(cut(a.Data[i].Metadata.Name, 60))
	}
	return a.Data, nil
}
