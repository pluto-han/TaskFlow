package domaingraph

type Folder struct {
	ID, ParentID, Name, Color, Icon, Description, SortMode, SortKey string
	Archived, HiddenFromNext, Pinned                                bool
	Version                                                         int64
}

type Reminder struct {
	LeadMinutes *int `json:"lead_minutes,omitempty"`
}

type Task struct {
	ID, FolderID, Title, Description, SortKey string
	Status, StartDate, DueFrom, Due           string
	Paused, Archived                          bool
	Number, CreatedAt, CompletedAt, Version   int64
	Priority                                  string
	EstimateMin                               *int
	ScheduledDate                             string
	ScheduledStartMin                         *int
	ScheduledDurationMin                      *int
	BlockNote                                 string
	BlockedAt                                 int64
	Reminder                                  *Reminder `json:",omitempty"`
}

func (t Task) Closed() bool { return t.Status == "done" || t.Status == "dropped" }

type Steps struct{ Step, Total int }

type Summary struct {
	Status             string
	WaitingOn, Unlocks int
	NotStarted         bool
	Steps              Steps
	EffectiveDeadline  string
}

type Board struct {
	Tasks        map[string]Task
	Folders      map[string]Folder
	Edges        []Edge
	NextOrder    map[string]string
	Timezone     string
	Prefs        *WorkspacePrefs
	PrefsVersion int64
}

type View struct {
	Summary   map[string]Summary
	NextTasks []string
}
