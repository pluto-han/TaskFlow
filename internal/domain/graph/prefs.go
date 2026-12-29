package domaingraph

type WorkspacePrefs struct {
	WeekStart          string
	TimeFormat         string
	WorkStartMin       int
	WorkEndMin         int
	SnapMinutes        int
	DefaultDurationMin int
	ListDensity        string
	RightPanelDefault  string
}

func DefaultWorkspacePrefs() WorkspacePrefs {
	return WorkspacePrefs{
		WeekStart: "monday", TimeFormat: "24h", WorkStartMin: 540, WorkEndMin: 1080,
		SnapMinutes: 15, DefaultDurationMin: 60, ListDensity: "comfortable", RightPanelDefault: "schedule",
	}
}

func (p WorkspacePrefs) Valid() bool {
	return (p.WeekStart == "monday" || p.WeekStart == "sunday") &&
		(p.TimeFormat == "24h" || p.TimeFormat == "12h") &&
		p.WorkStartMin >= 0 && p.WorkStartMin < p.WorkEndMin && p.WorkEndMin <= 1440 &&
		(p.SnapMinutes == 15 || p.SnapMinutes == 30) &&
		p.DefaultDurationMin >= 15 && p.DefaultDurationMin <= 480 &&
		(p.ListDensity == "comfortable" || p.ListDensity == "compact") &&
		(p.RightPanelDefault == "schedule" || p.RightPanelDefault == "collapsed")
}
