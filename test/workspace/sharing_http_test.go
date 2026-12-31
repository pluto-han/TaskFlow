package workspace_test

import (
	"encoding/json"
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
	mustApply(t, s, o, f)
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
	call("DELETE", path+"/invitations", member, "", 403)
	call("PATCH", path+"/members/"+m, owner, `{"role":"editor"}`, 204)
	call("POST", path+"/leave", member, "", 204)
	call("DELETE", path+"/invitations", owner, "", 204)
}
