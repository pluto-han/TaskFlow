package applicationaiorganize

type Settings struct {
	Provider              string `json:"provider"`
	BaseURL               string `json:"base_url"`
	TextModel             string `json:"text_model"`
	VisionModel           string `json:"vision_model"`
	DetectDependencies    bool   `json:"detect_dependencies"`
	SuggestDatesEstimates bool   `json:"suggest_dates_estimates"`
	ContextScope          string `json:"context_scope"`
}
type Stored struct {
	Settings
	Ciphertext, Nonce []byte `json:"-"`
	Hint              string `json:"api_key_hint"`
}
