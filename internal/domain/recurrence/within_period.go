package domainrecurrence

import (
	"time"

	planning "github.com/pluto-han/taskflow/internal/domain/planning"
)

type WithinPeriod struct {
	Period                string
	TargetCount, Progress int
}

type PeriodWindow struct{ Start, End string }

// Windows returns the inclusive window containing date and the next two windows.
// Align to the first day before adding months so month-end dates cannot overflow.
func (r WithinPeriod) Windows(date, weekStart string) ([3]PeriodWindow, error) {
	var windows [3]PeriodWindow
	start, err := planning.ParseDate(date)
	if err != nil || (weekStart != "monday" && weekStart != "sunday") || r.TargetCount < 1 || r.TargetCount > 31 || r.Progress < 0 || r.Progress >= r.TargetCount {
		return windows, ErrInvalid
	}
	months, days := 0, 0
	switch r.Period {
	case "week":
		first := time.Monday
		if weekStart == "sunday" {
			first = time.Sunday
		}
		offset := (int(start.Weekday()) - int(first) + 7) % 7
		start = start.AddDate(0, 0, -offset)
		days = 7
	case "month", "quarter":
		months = 1
		if r.Period == "quarter" {
			months = 3
		}
		month := start.Month() - (start.Month()-1)%time.Month(months)
		start = time.Date(start.Year(), month, 1, 0, 0, 0, 0, time.UTC)
	default:
		return windows, ErrInvalid
	}
	for i := range windows {
		next := start.AddDate(0, months, days)
		end := next.AddDate(0, 0, -1)
		if start.Year() < 1 || end.Year() > 9999 {
			return [3]PeriodWindow{}, ErrInvalid
		}
		windows[i] = PeriodWindow{Start: start.Format(time.DateOnly), End: end.Format(time.DateOnly)}
		start = next
	}
	return windows, nil
}

// Complete records one check-in and returns the due date and new progress.
func (r WithinPeriod) Complete(date, weekStart string) (due string, progress int, err error) {
	windows, err := r.Windows(date, weekStart)
	if err != nil {
		return "", 0, err
	}
	if r.Progress+1 == r.TargetCount {
		return windows[1].End, 0, nil
	}
	return windows[0].End, r.Progress + 1, nil
}
