package applicationnotification

import (
	"errors"
	"slices"
	"time"
)

var ErrConflict = errors.New("notification preferences changed")
var ErrInvalid = errors.New("invalid notification preferences")

type QuietHours struct {
	Enabled bool   `json:"enabled"`
	Start   string `json:"start"`
	End     string `json:"end"`
	Policy  string `json:"policy"`
}
type Digest struct {
	Enabled  bool     `json:"enabled"`
	Time     string   `json:"time"`
	Channels []string `json:"channels"`
}
type Rules struct {
	DefaultLeadMinutes int        `json:"default_lead_minutes"`
	PriorityFilter     string     `json:"priority_filter"`
	SkipBlocked        bool       `json:"skip_blocked"`
	QuietHours         QuietHours `json:"quiet_hours"`
	MorningDigest      Digest     `json:"morning_digest"`
}
type Preferences struct {
	Version       int64 `json:"prefs_version"`
	Notifications Rules `json:"notifications"`
}

func Defaults() Rules {
	return Rules{DefaultLeadMinutes: 15, PriorityFilter: "all", QuietHours: QuietHours{Start: "23:00", End: "08:00", Policy: "defer"}, MorningDigest: Digest{Time: "08:30", Channels: []string{}}}
}
func validClock(s string) bool { _, err := time.Parse("15:04", s); return len(s) == 5 && err == nil }
func (r Rules) Valid() bool {
	q, d := r.QuietHours, r.MorningDigest
	if r.DefaultLeadMinutes < 0 || r.DefaultLeadMinutes > 40320 || !slices.Contains([]string{"all", "p1", "p1_p2"}, r.PriorityFilter) {
		return false
	}
	if !validClock(q.Start) || !validClock(q.End) || q.Start == q.End || q.Policy != "defer" && q.Policy != "mute" {
		return false
	}
	if !validClock(d.Time) || d.Channels == nil || d.Enabled && len(d.Channels) == 0 {
		return false
	}
	for i, ch := range d.Channels {
		if ch != "discord" && ch != "telegram" || slices.Contains(d.Channels[:i], ch) {
			return false
		}
	}
	return true
}

func (r Rules) Allows(priority string, blocked bool) bool {
	if r.SkipBlocked && blocked {
		return false
	}
	return r.PriorityFilter == "all" || priority == "high" || r.PriorityFilter == "p1_p2" && priority == "medium"
}

// Next uses local wall-clock boundaries. Advancing real minutes also handles
// a missing end time in spring and repeated minutes in autumn.
func (q QuietHours) Next(at time.Time) (time.Time, bool) {
	if !q.Enabled {
		return at, true
	}
	inside := func(t time.Time) bool {
		current := t.Format("15:04")
		if q.Start < q.End {
			return current >= q.Start && current < q.End
		}
		return current >= q.Start || current < q.End
	}
	if !inside(at) {
		return at, true
	}
	if q.Policy == "mute" {
		return time.Time{}, false
	}
	t := at.Truncate(time.Minute)
	for range 26 * 60 {
		t = t.Add(time.Minute)
		if !inside(t) {
			return t, true
		}
	}
	return time.Time{}, false
}
