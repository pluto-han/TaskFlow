package workspace_test

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	router "github.com/pluto-han/taskflow/internal/interfaces/http/router"
	workspace "github.com/pluto-han/taskflow/internal/interfaces/http/workspace"
)

func api(s *app.Service) http.Handler {
	return router.New(router.Dependencies{Workspace: s, Logger: slog.New(slog.NewTextHandler(io.Discard, nil))})
}

func TestHTTP(t *testing.T) {
	p, s := database(t)
	u := user(t, p)
	h := api(s)
	token, read, err := s.CreateToken(t.Context(), u, "viewer", "read", nil)
	if err != nil {
		t.Fatal(err)
	}
	_, write, err := s.CreateToken(t.Context(), u, "writer", "write", nil)
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, secret, body string, status int, code string) string {
		t.Helper()
		r := httptest.NewRequest(method, "/v1/"+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+secret)
		if code == "AMBIGUOUS_CREDENTIALS" {
			r.Header.Set("Cookie", "taskflow_session_dev=bad")
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, r)
		if rec.Code != status || !strings.Contains(rec.Body.String(), code) {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
		return rec.Body.String()
	}
	call("GET", "snapshot", read, "", 200, "UTC")
	call("GET", "snapshot", read, "", 200, `"work_start_min":540`)
	prefsRequest := func(prefs string) string {
		return fmt.Sprintf(`{"id":"%s","ops":[{"type":"set_prefs","prefs":%s}]}`, app.NewID(), prefs)
	}
	for _, prefs := range []string{
		`null`, `{"unknown":1}`, `{"week_start":"friday"}`, `{"time_format":""}`,
		`{"work_start_min":null}`, `{"work_start_min":-1}`, `{"work_end_min":1441}`,
		`{"work_end_min":540}`, `{"snap_minutes":7}`, `{"snap_minutes":"15"}`,
		`{"default_duration_min":14}`, `{"default_duration_min":481}`,
		`{"list_density":"tight"}`, `{"right_panel_default":"open"}`,
	} {
		call("POST", "mutations", write, prefsRequest(prefs), 400, `"code":"INVALID_INPUT"`)
	}
	prefsBody := prefsRequest(`{"work_start_min":0,"snap_minutes":30}`)
	result := call("POST", "mutations", write, prefsBody, 200, `"prefs_version":1`)
	if result != call("POST", "mutations", write, prefsBody, 200, `"work_start_min":0`) {
		t.Fatal("unstable preference replay")
	}
	call("POST", "mutations", write, strings.Replace(prefsBody, `"snap_minutes":30`, `"snap_minutes":15`, 1), 409, "IDEMPOTENCY_CONFLICT")
	var prefsBatch struct{ Seq int64 }
	if err := json.Unmarshal([]byte(result), &prefsBatch); err != nil {
		t.Fatal(err)
	}
	call("GET", "snapshot", read, "", 200, `"work_start_min":0`)
	call("POST", fmt.Sprintf("undo/%d", prefsBatch.Seq), write, "", 200, `"prefs_version":2`)
	call("GET", "snapshot", read, "", 200, `"work_start_min":540`)
	call("GET", "snapshot", read, "", 400, "AMBIGUOUS_CREDENTIALS")
	for _, path := range []string{"mutations", "example-plan", "undo/1", "tokens"} {
		call("POST", path, read, "", 403, "READ_ONLY_TOKEN")
	}
	call("DELETE", "tokens/"+token.ID, read, "", 403, "READ_ONLY_TOKEN")
	reminder := fmt.Sprintf(`{"id":"%s","ops":[{"type":"create_task","task":{"id":"%s","title":"Notify","due":"2031-01-01T10:00","reminder":{"lead_minutes":30}}}]}`, app.NewID(), app.NewID())
	call("POST", "mutations", write, reminder, 200, `"reminder":{"lead_minutes":30}`)
	call("GET", "snapshot", read, "", 200, `"reminder":{"lead_minutes":30}`)
	block := fmt.Sprintf(`{"id":"%s","ops":[{"type":"create_task","task":{"id":"%s","title":"Review","paused":true,"block_note":"Mentor reviewing","blocked_at":123}}]}`, app.NewID(), app.NewID())
	call("POST", "mutations", write, block, 200, `"block_note":"Mentor reviewing"`)
	call("GET", "snapshot", read, "", 200, `"blocked_at":123`)
	id, taskID := app.NewID(), app.NewID()
	body := fmt.Sprintf(`{"id":"%s","ops":[{"type":"create_task","task":{"id":"%s","title":"A"}}]}`, id, taskID)
	first := call("POST", "mutations", write, body, 200, taskID)
	if !strings.Contains(first, `"actor":"writer"`) || !strings.Contains(first, `"folder_id":""`) {
		t.Fatal(first)
	}
	if first != call("POST", "mutations", write, body, 200, taskID) {
		t.Fatal("unstable replay")
	}
	call("POST", "mutations", write, strings.Replace(body, "A", "B", 1), 409, "IDEMPOTENCY_CONFLICT")
	call("POST", "mutations", write, fmt.Sprintf(`{"id":"%s","ops":[{"type":"update_task","expected_version":2,"task":{"id":"%s","title":"B"}}]}`, app.NewID(), taskID), 409, `"code":"CONFLICT"`)
	update := func(title string) string {
		return call("POST", "mutations", write, fmt.Sprintf(`{"id":"%s","ops":[{"type":"update_task","task":{"id":"%s","title":"%s"}}]}`, app.NewID(), taskID, title), 200, title)
	}
	var changed struct{ Seq int64 }
	if err = json.Unmarshal([]byte(update("B")), &changed); err != nil {
		t.Fatal(err)
	}
	update("C")
	call("POST", fmt.Sprintf("undo/%d", changed.Seq), write, "", 409, "UNDO_CONFLICT")
	call("GET", "snapshot", read, "", 200, `"title":"C"`)
	call("GET", "changes?since=0&limit=1", read, "", 200, `"has_more":true`)
	call("GET", "changes?since=-1", read, "", 410, "RESYNC_REQUIRED")
	if history := call("GET", "history", read, "", 200, taskID); !strings.Contains(history, `"actor":"writer"`) {
		t.Fatal(history)
	}
	call("POST", "mutations", write, fmt.Sprintf(`{"id":"%s","ops":[{"type":"add_dependency","edge":{"before_id":"%s","after_id":"%s"}}]}`, app.NewID(), taskID, taskID), 400, `"cycle_path"`)
	call("POST", "mutations", write, fmt.Sprintf(`{"id":"%s","ops":[{"type":"create_folder","folder":{"id":"%s","name":"Work","pinned":true}}]}`, app.NewID(), app.NewID()), 200, `"pinned":true`)
	call("GET", "snapshot", read, "", 200, `"pinned":true`)
	priorityUpdate := func(value string) string {
		return fmt.Sprintf(`{"id":"%s","ops":[{"type":"update_task","expected_version":3,"task":{"id":"%s","title":"C","priority":%s}}]}`, app.NewID(), taskID, value)
	}
	for _, value := range []string{`"urgent"`, "null", "1"} {
		call("POST", "mutations", write, priorityUpdate(value), 400, `"code":"INVALID_INPUT"`)
	}
	response := call("POST", "mutations", write, priorityUpdate(`"high"`), 200, `"priority":"high"`)
	if err := json.Unmarshal([]byte(response), &changed); err != nil {
		t.Fatal(err)
	}
	call("GET", "snapshot", read, "", 200, `"priority":"high"`)
	call("GET", fmt.Sprintf("changes?since=%d", changed.Seq-1), read, "", 200, `"priority":"high"`)
	call("POST", fmt.Sprintf("undo/%d", changed.Seq), write, "", 200, `"priority":""`)
	call("GET", "snapshot", read, "", 200, `"priority":""`)
	timeID := app.NewID()
	timeRequest := func(kind string, version int, fields string) string {
		return fmt.Sprintf(`{"id":"%s","ops":[{"type":"%s","expected_version":%d,"task":{"id":"%s","title":"Plan",%s}}]}`, app.NewID(), kind, version, timeID, fields)
	}
	for _, fields := range []string{
		`"scheduled_date":"2026-12-29","scheduled_start_min":0`,
		`"scheduled_date":"2026-12-29","scheduled_duration_min":1`,
		`"estimate_min":1441`,
		`"estimate_min":1.5`,
		`"scheduled_date":null`,
		`"scheduled_start_min":"0"`,
		`"scheduled_date":"2026-12-29","scheduled_start_min":1440,"scheduled_duration_min":1`,
		`"scheduled_date":"2026-12-29","scheduled_start_min":0,"scheduled_duration_min":0`,
	} {
		call("POST", "mutations", write, timeRequest("create_task", 0, fields), 400, `"code":"INVALID_INPUT"`)
	}
	const initial = `"estimate_min":90,"scheduled_date":"2026-12-29","scheduled_start_min":630,"scheduled_duration_min":90`
	const moved = `"estimate_min":30,"scheduled_date":"2026-12-30","scheduled_start_min":0,"scheduled_duration_min":15`
	call("POST", "mutations", write, timeRequest("create_task", 0, initial), 200, initial)
	response = call("POST", "mutations", write, timeRequest("update_task", 1, moved), 200, moved)
	if err := json.Unmarshal([]byte(response), &changed); err != nil {
		t.Fatal(err)
	}
	call("GET", fmt.Sprintf("changes?since=%d", changed.Seq-1), read, "", 200, moved)
	call("GET", "snapshot", read, "", 200, moved)
	call("POST", fmt.Sprintf("undo/%d", changed.Seq), write, "", 200, initial)
	call("GET", "snapshot", read, "", 200, initial)
	response = call("POST", "mutations", write, timeRequest("update_task", 3, `"estimate_min":null,"scheduled_date":"","scheduled_start_min":null,"scheduled_duration_min":null`), 200, timeID)
	if err := json.Unmarshal([]byte(response), &changed); err != nil {
		t.Fatal(err)
	}
	snapshot := call("GET", "snapshot", read, "", 200, timeID)
	if strings.Contains(snapshot, `"estimate_min"`) || strings.Contains(snapshot, `"scheduled_`) {
		t.Fatal(snapshot)
	}
	call("POST", fmt.Sprintf("undo/%d", changed.Seq), write, "", 200, initial)
	call("GET", "snapshot", read, "", 200, initial)
	const dateOnly = `"scheduled_date":"2026-12-31"`
	call("POST", "mutations", write, timeRequest("update_task", 5, dateOnly), 200, dateOnly)
	snapshot = call("GET", "snapshot", read, "", 200, dateOnly)
	if strings.Contains(snapshot, `"scheduled_start_min"`) || strings.Contains(snapshot, `"scheduled_duration_min"`) {
		t.Fatal(snapshot)
	}
	call("POST", "tokens", write, `{"name":"new","scope":"read"}`, 201, `"secret":"tf_`)
	if strings.Contains(call("GET", "tokens", read, "", 200, "viewer"), "tf_") {
		t.Fatal("token leak")
	}
	call("DELETE", "tokens/"+token.ID, write, "", 204, "")
	call("GET", "snapshot", read, "", 401, "UNAUTHORIZED")
}

func TestSync(t *testing.T) {
	p, s := database(t)
	u := user(t, p)
	_, secret, err := s.CreateToken(t.Context(), u, "sync", "write", nil)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewUnstartedServer(api(s))
	srv.Config.WriteTimeout = 15 * time.Second
	// Optional local TLS proxy using deploy/nginx.conf and a trusted test certificate.
	proxy := os.Getenv("TASKFLOW_WORKSPACE_TEST_NGINX") == "1"
	if proxy {
		srv.Listener.Close()
		srv.Listener, err = net.Listen("tcp", "127.0.0.1:9090")
		if err != nil {
			t.Fatal(err)
		}
	}
	srv.Start()
	defer srv.Close()
	base := srv.URL + "/v1/"
	if proxy {
		base = "https://localhost:8443/api/v1/"
	}
	client := http.Client{Timeout: 30 * time.Second}
	do := func(method, path string, body io.Reader) *http.Response {
		t.Helper()
		r, err := http.NewRequestWithContext(t.Context(), method, base+path, body)
		if err != nil {
			t.Fatal(err)
		}
		r.Header.Set("Authorization", "Bearer "+secret)
		resp, err := client.Do(r)
		if err != nil {
			t.Fatal(err)
		}
		if resp.StatusCode != 200 {
			resp.Body.Close()
			t.Fatal(path, resp.Status)
		}
		return resp
	}
	stream := do("GET", "sync", nil)
	defer stream.Body.Close()
	lines := bufio.NewScanner(stream.Body)
	if !lines.Scan() || lines.Text() != ": ping" {
		t.Fatal("missing initial ping", lines.Err())
	}
	time.Sleep(16 * time.Second)
	response := do("POST", "example-plan", nil)
	defer response.Body.Close()
	var batch struct{ Seq int64 }
	if err = json.NewDecoder(response.Body).Decode(&batch); err != nil {
		t.Fatal(err)
	}
	heartbeat, wake := false, false
	for lines.Scan() {
		switch lines.Text() {
		case ": ping":
			heartbeat = true
		case "event: wake":
			wake = true
		case fmt.Sprintf(`data: {"seq":%d}`, batch.Seq):
			if !heartbeat || !wake {
				t.Fatal("missing heartbeat or event")
			}
			changes := do("GET", "changes?since=0", nil)
			defer changes.Body.Close()
			var page struct{ Batches []struct{ Seq int64 } }
			if err = json.NewDecoder(changes.Body).Decode(&page); err != nil || len(page.Batches) != 1 || page.Batches[0].Seq != batch.Seq {
				t.Fatal(page, err)
			}
			body := fmt.Sprintf(`{"id":"%s","ops":[{"type":"set_prefs","prefs":{"snap_minutes":30,"work_start_min":480}}]}`, app.NewID())
			write := do("POST", "mutations", strings.NewReader(body))
			defer write.Body.Close()
			var prefs struct{ Seq int64 }
			if err := json.NewDecoder(write.Body).Decode(&prefs); err != nil {
				t.Fatal(err)
			}
			for lines.Scan() {
				if lines.Text() == fmt.Sprintf(`data: {"seq":%d}`, prefs.Seq) {
					delta := do("GET", fmt.Sprintf("changes?since=%d", batch.Seq), nil)
					defer delta.Body.Close()
					data, err := io.ReadAll(delta.Body)
					if err != nil || !strings.Contains(string(data), `"work_start_min":480`) || !strings.Contains(string(data), `"snap_minutes":30`) {
						t.Fatal(string(data), err)
					}
					return
				}
			}
			t.Fatal("missing preferences wake", lines.Err())
		}
	}
	t.Fatal("stream ended before wake", lines.Err())
}

func TestSyncExternalWake(t *testing.T) {
	s := app.New(new(stub))
	_, secret, err := s.CreateToken(t.Context(), "user", "sync", "read", nil)
	if err != nil {
		t.Fatal(err)
	}
	notifier := workspace.NewNotifier()
	engine := gin.New()
	workspace.Register(engine, s, nil, notifier)
	srv := httptest.NewServer(engine)
	defer srv.Close()
	req, err := http.NewRequestWithContext(t.Context(), "GET", srv.URL+"/v1/sync", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+secret)
	client := http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	lines := bufio.NewScanner(resp.Body)
	expect := func(want string) {
		t.Helper()
		if !lines.Scan() || lines.Text() != want {
			t.Fatalf("want %q, got %q: %v", want, lines.Text(), lines.Err())
		}
	}
	expect(": ping")
	expect("")
	notifier.Wake("user", 42)
	expect("event: wake")
	expect(`data: {"seq":42}`)
	expect("")
}
