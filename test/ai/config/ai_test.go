package config_test

import . "github.com/pluto-han/taskflow/internal/infra/config"

import (
	"bytes"
	"encoding/base64"
	"encoding/hex"
	"os"
	"testing"
)

func TestAI(t *testing.T) {
	for _, k := range []string{"TASKFLOW_SECRET_KEY", "TASKFLOW_SECRET_KEY_FILE", "TASKFLOW_AI_ALLOW_PRIVATE_NETWORK"} {
		t.Setenv(k, "")
	}
	if c, e := LoadAI(); e != nil || c.SecretKey != nil || c.AllowPrivateNetwork {
		t.Fatal("unsafe defaults")
	}
	key := bytes.Repeat([]byte{123}, 32)
	t.Setenv("TASKFLOW_AI_ALLOW_PRIVATE_NETWORK", "true")
	for _, s := range []string{hex.EncodeToString(key), base64.StdEncoding.EncodeToString(key)} {
		t.Setenv("TASKFLOW_SECRET_KEY", s)
		if c, e := LoadAI(); e != nil || !bytes.Equal(c.SecretKey, key) || !c.AllowPrivateNetwork {
			t.Fatal("key load failed")
		}
	}
	t.Setenv("TASKFLOW_SECRET_KEY", "bad")
	if _, e := LoadAI(); e == nil {
		t.Fatal("invalid key accepted")
	}
	p := t.TempDir() + "/key"
	if e := os.WriteFile(p, []byte(hex.EncodeToString(key)+"\n"), 0600); e != nil {
		t.Fatal(e)
	}
	t.Setenv("TASKFLOW_SECRET_KEY_FILE", p)
	if _, e := LoadAI(); e == nil {
		t.Fatal("ambiguous sources accepted")
	}
	t.Setenv("TASKFLOW_SECRET_KEY", "")
	if c, e := LoadAI(); e != nil || !bytes.Equal(c.SecretKey, key) {
		t.Fatal("file load failed")
	}
}
