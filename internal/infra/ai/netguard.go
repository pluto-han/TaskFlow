package infraai

import (
	app "github.com/pluto-han/taskflow/internal/application/aiorganize"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"syscall"
	"time"
)

func ValidateURL(raw string, private bool) error {
	u, e := url.Parse(raw)
	if e != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return app.ErrURL
	}
	if u.Scheme != "https" && !(private && u.Scheme == "http") {
		return app.ErrBlocked
	}
	if a, e := netip.ParseAddr(u.Hostname()); e == nil {
		return checkIP(a, private)
	}
	return nil
}
func checkIP(a netip.Addr, private bool) error {
	a = a.Unmap()
	if a.IsLoopback() || a.IsPrivate() {
		if private {
			return nil
		}
		return app.ErrBlocked
	}
	if !a.IsGlobalUnicast() || netip.MustParsePrefix("100.64.0.0/10").Contains(a) {
		return app.ErrBlocked
	}
	return nil
}
func NewHTTPClient(private bool) *http.Client {
	d := net.Dialer{Timeout: 12 * time.Second, Control: func(_, addr string, _ syscall.RawConn) error {
		ap, e := netip.ParseAddrPort(addr)
		if e != nil {
			return app.ErrBlocked
		}
		return checkIP(ap.Addr(), private)
	}}
	// No environment proxy: Control must see the actual destination.
	tr := &http.Transport{DialContext: d.DialContext, TLSHandshakeTimeout: 10 * time.Second, IdleConnTimeout: 60 * time.Second, ForceAttemptHTTP2: true}
	return &http.Client{Transport: tr, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}
