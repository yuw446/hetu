package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strconv"
	"strings"
	"time"
)

// The only way out of the browser: a small proxy on this computer alone, open only while a browser is. It looks up every name itself and
// connects to the very address it checked, so no page, redirect, frame or script gets it to this computer or anything else on the home
// network. Other programs can't use it without a password made for this one browser.

const proxyUser = "hetu"

// Why something was refused, for the card.
const (
	whyPrivate = "private"
	whyPort    = "port"
	whyMissing = "not found"
	whyHere    = "here" // Hetu itself, and the apps it signs its owner in to
)

type refusal string

func (r refusal) Error() string { return string(r) }

var notPublic = func() (all []netip.Prefix) {
	for _, p := range []string{
		"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24",
		"192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
	} {
		all = append(all, netip.MustParsePrefix(p))
	}
	return all
}()

// isPublic is about IPv4 alone. With IPv6 the computers, printers and router of a home have public addresses too, and no firewall is between
// them and this computer, so the browser gets none of it.
func isPublic(a netip.Addr) bool {
	a = a.Unmap()
	return a.Is4() && !slices.ContainsFunc(notPublic, func(p netip.Prefix) bool { return p.Contains(a) })
}

// ownNetworks is what this computer itself is on: some have a public IPv4 address, and then their neighbours do too.
func ownNetworks() (all []netip.Prefix) {
	on, _ := net.InterfaceAddrs()
	for _, a := range on {
		if p, err := netip.ParsePrefix(a.String()); err == nil && p.Addr().Is4() {
			all = append(all, p.Masked())
		}
	}
	return all
}

type proxy struct {
	port     int
	password string
	closed   []string // hosts that stay closed, with everything under them
	onRefuse func(host, why string)

	// A test changes these.
	own    func() []netip.Prefix
	lookup func(ctx context.Context, host string) ([]netip.Addr, error)
	dial   func(ctx context.Context, to netip.AddrPort) (net.Conn, error)

	ctx    context.Context
	server *http.Server
	web    *http.Transport
}

// openProxy listens until ctx ends.
func openProxy(ctx context.Context, p *proxy) error {
	secret := make([]byte, 32)
	_, _ = rand.Read(secret) // never fails
	p.password, p.ctx = hex.EncodeToString(secret), ctx
	if p.own == nil {
		p.own = ownNetworks
	}
	if p.lookup == nil {
		p.lookup = func(ctx context.Context, host string) ([]netip.Addr, error) {
			return net.DefaultResolver.LookupNetIP(ctx, "ip4", host)
		}
	}
	if p.dial == nil {
		p.dial = func(ctx context.Context, to netip.AddrPort) (net.Conn, error) {
			return (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, "tcp", to.String())
		}
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	p.port = l.Addr().(*net.TCPAddr).Port
	p.web = &http.Transport{DisableCompression: true, ResponseHeaderTimeout: time.Minute, IdleConnTimeout: 30 * time.Second, Protocols: onlyHTTP1(),
		DialContext: func(ctx context.Context, _, at string) (net.Conn, error) { return p.open(ctx, at, "80") }}
	p.server = &http.Server{Handler: p, ReadHeaderTimeout: 20 * time.Second, BaseContext: func(net.Listener) context.Context { return ctx }}
	go func() { _ = p.server.Serve(l) }()
	context.AfterFunc(ctx, func() { _ = p.server.Close(); p.web.CloseIdleConnections() })
	return nil
}

// open connects to host:port if it's a public address and the one port meant for it.
func (p *proxy) open(ctx context.Context, at, port string) (net.Conn, error) {
	host, asked, err := net.SplitHostPort(at)
	if err != nil {
		return nil, refusal(whyMissing)
	}
	host = strings.TrimRight(strings.ToLower(host), ".")
	if within(host, p.closed) {
		return nil, refusal(whyHere)
	}
	if asked != port {
		return nil, refusal(whyPort)
	}
	n, _ := strconv.ParseUint(port, 10, 16)
	ctx, stop := context.WithTimeout(ctx, 20*time.Second)
	defer stop()
	var all []netip.Addr
	if a, err := netip.ParseAddr(host); err == nil {
		all = []netip.Addr{a}
	} else if all, err = p.lookup(ctx, host); err != nil || len(all) == 0 {
		return nil, refusal(whyMissing)
	}
	own := p.own()
	for i, a := range all {
		all[i] = a.Unmap()
		if !isPublic(a) || slices.ContainsFunc(own, func(n netip.Prefix) bool { return n.Contains(all[i]) }) { // one is enough: a name that points both outside and in is up to something
			return nil, refusal(whyPrivate)
		}
	}
	for _, a := range all[:min(len(all), 4)] {
		var c net.Conn
		if c, err = p.dial(ctx, netip.AddrPortFrom(a, uint16(n))); err == nil {
			return c, nil
		}
	}
	return nil, err
}

func within(host string, all []string) bool {
	return slices.ContainsFunc(all, func(d string) bool { return host == d || strings.HasSuffix(host, "."+d) })
}

func (p *proxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !p.knows(r.Header.Get("Proxy-Authorization")) {
		w.Header().Set("Proxy-Authenticate", `Basic realm="hetu"`)
		w.WriteHeader(http.StatusProxyAuthRequired)
		return
	}
	if r.Method == http.MethodConnect {
		p.tunnel(w, r)
		return
	}
	if r.URL.Scheme != "http" || r.URL.Host == "" {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	out := r.Clone(r.Context())
	out.RequestURI = ""
	out.URL.User = nil
	for _, h := range append(strings.Split(r.Header.Get("Connection"), ","), "Connection", "Proxy-Authorization", "Proxy-Connection", "Keep-Alive", "Te", "Trailer", "Transfer-Encoding", "Upgrade") {
		out.Header.Del(strings.TrimSpace(h))
	}
	a, err := p.web.RoundTrip(out)
	if err != nil {
		p.refuse(w, r.URL.Hostname(), err)
		return
	}
	defer a.Body.Close()
	for k, v := range a.Header {
		w.Header()[k] = v
	}
	for _, h := range []string{"Connection", "Keep-Alive", "Proxy-Authenticate", "Transfer-Encoding", "Upgrade"} {
		w.Header().Del(h)
	}
	w.WriteHeader(a.StatusCode)
	flow := http.NewResponseController(w)
	for b := make([]byte, 32<<10); ; {
		n, err := a.Body.Read(b)
		if n > 0 {
			if _, bad := w.Write(b[:n]); bad != nil {
				return
			}
			_ = flow.Flush()
		}
		if err != nil {
			return
		}
	}
}

func (p *proxy) knows(header string) bool {
	given, ok := strings.CutPrefix(header, "Basic ")
	want := base64.StdEncoding.EncodeToString([]byte(proxyUser + ":" + p.password))
	return ok && subtle.ConstantTimeCompare([]byte(given), []byte(want)) == 1
}

func (p *proxy) refuse(w http.ResponseWriter, host string, err error) {
	var why refusal
	if errors.As(err, &why) {
		p.onRefuse(strings.TrimRight(strings.ToLower(host), "."), string(why))
		w.WriteHeader(http.StatusForbidden)
		return
	}
	w.WriteHeader(http.StatusBadGateway)
}

// tunnel is for https: what goes through it is between the browser and the site.
func (p *proxy) tunnel(w http.ResponseWriter, r *http.Request) {
	there, err := p.open(r.Context(), r.Host, "443")
	if err != nil {
		host, _, _ := net.SplitHostPort(r.Host)
		p.refuse(w, host, err)
		return
	}
	defer there.Close()
	h, ok := w.(http.Hijacker)
	if !ok {
		return
	}
	here, read, err := h.Hijack()
	if err != nil {
		return
	}
	defer here.Close()
	defer context.AfterFunc(p.ctx, func() { _ = here.Close(); _ = there.Close() })() // a server that closes leaves these open
	if _, err := here.Write([]byte("HTTP/1.1 200 OK\r\n\r\n")); err != nil {
		return
	}
	ended := make(chan struct{}, 2)
	pass := func(to net.Conn, from io.Reader) {
		_, _ = io.Copy(to, from)
		if half, ok := to.(interface{ CloseWrite() error }); ok {
			_ = half.CloseWrite()
		}
		ended <- struct{}{}
	}
	go pass(there, bufio.NewReader(io.MultiReader(io.LimitReader(read, int64(read.Reader.Buffered())), here)))
	go pass(here, there)
	<-ended
	select {
	case <-ended:
	case <-time.After(time.Minute): // one side is done, and the other says nothing more
	}
}
