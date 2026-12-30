package recurrence_test

import (
	"encoding/json"
	"os"
	"testing"

	recurrence "github.com/pluto-han/taskflow/internal/domain/recurrence"
)

func TestWithinPeriodFixtures(t *testing.T) {
	type window struct {
		Start string `json:"window_start"`
		End   string `json:"window_end"`
	}
	var fixtures struct {
		Cases []struct {
			window
			Date, Period string
			WeekStart    string `json:"week_start"`
			Target       int    `json:"target_count"`
			Progress     int
			Next         []window `json:"next_windows"`
			After        struct {
				Due      string
				Progress int
			} `json:"after_completion"`
		} `json:"within_period"`
	}
	raw, err := os.ReadFile("../../fixtures/repeat.json")
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &fixtures); err != nil || len(fixtures.Cases) == 0 {
		t.Fatal("invalid fixture", err)
	}
	for _, tc := range fixtures.Cases {
		t.Run(tc.Date+"/"+tc.Period+"/"+tc.WeekStart, func(t *testing.T) {
			rule := recurrence.WithinPeriod{Period: tc.Period, TargetCount: tc.Target, Progress: tc.Progress}
			got, err := rule.Windows(tc.Date, tc.WeekStart)
			if err != nil || len(tc.Next) != 2 {
				t.Fatal(tc, err)
			}
			for i, want := range append([]window{tc.window}, tc.Next...) {
				if got[i] != recurrence.PeriodWindow(want) {
					t.Fatalf("window %d: got %v, want %v", i, got[i], want)
				}
			}
			due, progress, err := rule.Complete(tc.Date, tc.WeekStart)
			if err != nil || due != tc.After.Due || progress != tc.After.Progress {
				t.Fatal(due, progress, err)
			}
		})
	}
}

func TestInvalidWithinPeriod(t *testing.T) {
	for _, rule := range []recurrence.WithinPeriod{
		{Period: "year", TargetCount: 1}, {Period: "week", TargetCount: 0}, {Period: "month", TargetCount: 32},
		{Period: "week", TargetCount: 1, Progress: -1}, {Period: "week", TargetCount: 2, Progress: 2},
	} {
		if _, _, err := rule.Complete("2026-01-01", "monday"); err != recurrence.ErrInvalid {
			t.Fatal(rule, err)
		}
	}
	rule := recurrence.WithinPeriod{Period: "week", TargetCount: 1}
	for _, tc := range [][2]string{{"2026-02-29", "monday"}, {"2026-01-01", "friday"}, {"9999-12-31", "monday"}, {"0001-01-01", "sunday"}} {
		if _, err := rule.Windows(tc[0], tc[1]); err != recurrence.ErrInvalid {
			t.Fatal(tc, err)
		}
	}
}
