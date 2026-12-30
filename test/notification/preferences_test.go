package notification_test

import (
	"context"
	"github.com/gin-gonic/gin"
	domain "github.com/pluto-han/taskflow/internal/application/notification"
	session "github.com/pluto-han/taskflow/internal/domain/session"
	middleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
	httpnotification "github.com/pluto-han/taskflow/internal/interfaces/http/notification"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestRules(t *testing.T) {
	if !domain.Defaults().Valid() {
		t.Fatal("defaults")
	}
	for _, edit := range []func(*domain.Rules){
		func(r *domain.Rules) { r.DefaultLeadMinutes = -1 },
		func(r *domain.Rules) { r.PriorityFilter = "high" },
		func(r *domain.Rules) { r.QuietHours.Start = "24:00" },
		func(r *domain.Rules) { r.QuietHours.Policy = "drop" },
		func(r *domain.Rules) { r.MorningDigest.Enabled = true },
		func(r *domain.Rules) { r.MorningDigest.Channels = []string{"discord", "discord"} },
	} {
		r := domain.Defaults()
		edit(&r)
		if r.Valid() {
			t.Fatal(r)
		}
	}
}
func TestPreferences(t *testing.T) {
	pool, r := channelFixture(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `INSERT INTO user_prefs(user_id,prefs,updated_at) VALUES($1,'{"list_density":"compact"}',0)`, owner); err != nil {
		t.Fatal(err)
	}
	p, err := r.Preferences(ctx, owner)
	if err != nil || !p.Notifications.Valid() {
		t.Fatal(p, err)
	}
	p.Notifications.SkipBlocked = true
	saved, err := r.SavePreferences(ctx, owner, p)
	if err != nil || saved.Version != 1 {
		t.Fatal(saved, err)
	}
	if _, err = r.SavePreferences(ctx, owner, p); err != domain.ErrConflict {
		t.Fatal(err)
	}
	var density string
	if err = pool.QueryRow(ctx, "SELECT prefs->>'list_density' FROM user_prefs WHERE user_id=$1", owner).Scan(&density); err != nil || density != "compact" {
		t.Fatal(density, err)
	}
}

func TestQuietHours(t *testing.T) {
	zone, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		t.Fatal(err)
	}
	q := domain.Defaults().QuietHours
	q.Enabled = true
	for _, tc := range []struct{ start, end, at, want string }{
		{"23:00", "08:00", "2026-03-28T23:30", "2026-03-29T08:00+02:00"},
		{"23:00", "08:00", "2026-10-24T23:30", "2026-10-25T08:00+01:00"},
		{"23:00", "02:30", "2026-03-28T23:30", "2026-03-29T03:00+02:00"},
		{"12:00", "14:00", "2026-06-01T12:00", "2026-06-01T14:00+02:00"},
		{"12:00", "14:00", "2026-06-01T14:00", "2026-06-01T14:00+02:00"},
	} {
		q.Start, q.End = tc.start, tc.end
		at, err := time.ParseInLocation("2006-01-02T15:04", tc.at, zone)
		if err != nil {
			t.Fatal(err)
		}
		got, ok := q.Next(at)
		if !ok || got.Format("2006-01-02T15:04Z07:00") != tc.want {
			t.Fatal(tc, got)
		}
	}
	q.Policy = "mute"
	if _, ok := q.Next(time.Date(2026, 1, 1, 13, 0, 0, 0, zone)); ok {
		t.Fatal("muted")
	}
}
func TestPreflightRules(t *testing.T) {
	pool, r := channelFixture(t)
	ctx := context.Background()
	createReminder(t, pool)
	c, err := r.Claim(ctx)
	if err != nil || c == nil {
		t.Fatal(c, err)
	}
	prefs := domain.Defaults()
	prefs.PriorityFilter = "p1_p2"
	prefs.SkipBlocked = true
	if prefs.Allows("high", true) || !prefs.Allows("medium", false) || prefs.Allows("low", false) {
		t.Fatal("filters")
	}
	if _, err = pool.Exec(ctx, `INSERT INTO user_prefs(user_id,prefs,updated_at) VALUES($1,jsonb_build_object('notifications',$2::jsonb),0)`, owner, prefs); err != nil {
		t.Fatal(err)
	}
	if ok, err := r.Preflight(ctx, c); err != nil || ok {
		t.Fatal(ok, err)
	}
}

func TestPreferencesHTTP(t *testing.T) {
	_, repo := channelFixture(t)
	h := httpnotification.New(domain.New(repo, nil))
	router := gin.New()
	router.Use(func(c *gin.Context) {
		c.Request = c.Request.WithContext(middleware.WithPrincipal(c.Request.Context(), session.Principal{UserID: owner}))
	})
	router.GET("/", h.Preferences)
	router.PATCH("/", h.Preferences)
	call := func(method, body string, want int) string {
		t.Helper()
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(method, "/", strings.NewReader(body)))
		if rec.Code != want {
			t.Fatal(rec.Code, rec.Body.String())
		}
		return rec.Body.String()
	}
	body := call("GET", "", 200)
	call("PATCH", strings.Replace(body, `"skip_blocked":false`, `"skip_blocked":null`, 1), 400)
	call("PATCH", body, 200)
	call("PATCH", body, 409)
}
