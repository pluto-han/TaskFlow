package notification_test

import (
	"context"
	domain "github.com/pluto-han/taskflow/internal/application/notification"
	"testing"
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
