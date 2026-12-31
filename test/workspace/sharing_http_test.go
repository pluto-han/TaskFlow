package workspace_test

import (
	"encoding/json"
	"fmt"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSharingHTTP(t *testing.T) {
	p, s := database(t)
	o, m := user(t, p), user(t, p)
	h := api(s)
	token := func(u, scope string) string {
		_, v, err := s.CreateToken(t.Context(), u, "test", scope, nil)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	owner, member, read := token(o, "write"), token(m, "write"), token(o, "read")
	f := folder("Ship")
	x := task("shared")
	x.Task.FolderID = f.Folder.ID
	mustApply(t, s, o, f, x)
	path := "/v1/folders/" + f.Folder.ID
	call := func(method, path, key, body string, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if key != "" {
			r.Header.Set("Authorization", "Bearer "+key)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, r)
		if rec.Code != status {
			t.Fatal(path, rec.Code, rec.Body.String())
		}
		return rec.Body.String()
	}
	call("GET", path+"/sharing", member, "", 403)
	call("POST", path+"/invitations", read, "", 403)
	var result struct {
		URL string `json:"invite_url"`
	}
	if err := json.Unmarshal([]byte(call("POST", path+"/invitations", owner, `{"role":"viewer","expires_in_days":2}`, 201)), &result); err != nil {
		t.Fatal(err)
	}
	link := "/v1/invitations/" + strings.TrimPrefix(result.URL, "/invite/")
	call("GET", link, "", "", 200)
	call("POST", link+"/accept", member, "", 200)
	call("GET", path+"/sharing", member, "", 200)
	assign := fmt.Sprintf(`{"id":"%s","ops":[{"type":"set_task_assignees","task_id":"%s","assignee_ids":["%s"]}]}`, app.NewID(), x.Task.ID, m)
	call("POST", "/v1/mutations", member, assign, 403)
	call("DELETE", path+"/invitations", member, "", 403)
	call("PATCH", path+"/members/"+m, owner, `{"role":"editor"}`, 204)
	reply := call("POST", "/v1/mutations", member, assign, 200)
	for _, body := range []string{reply, call("GET", "/v1/snapshot", member, "", 200)} {
		for _, field := range []string{`"assignees":["` + m + `"]`, `"owner_handle":`, `"role":"editor"`, `"members":`} {
			if !strings.Contains(body, field) {
				t.Fatal(field, body)
			}
		}
	}
	call("POST", path+"/leave", member, "", 204)
	changes := call("GET", "/v1/changes", member, "", 200)
	if !strings.Contains(changes, `"type":"access_revoked"`) || !strings.Contains(changes, `"task_ids":["`+x.Task.ID+`"]`) || strings.Contains(changes, `"title":"shared"`) {
		t.Fatal(changes)
	}
	call("DELETE", path+"/invitations", owner, "", 204)
}
