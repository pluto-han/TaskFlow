package ai_test

import . "github.com/pluto-han/taskflow/internal/infra/ai"

import (
	"bytes"
	"testing"
)

func TestCipher(t *testing.T) {
	c, e := NewCipher(make([]byte, 32))
	if e != nil {
		t.Fatal(e)
	}
	b, n, e := c.Encrypt("a", "secret")
	_, n2, _ := c.Encrypt("a", "secret")
	if e != nil || len(n) != 12 || bytes.Equal(n, n2) || bytes.Contains(b, []byte("secret")) {
		t.Fatal("invalid encryption")
	}
	if s, e := c.Decrypt("a", b, n); e != nil || s != "secret" {
		t.Fatal(e)
	}
	if _, e := c.Decrypt("b", b, n); e == nil {
		t.Fatal("owner swap")
	}
	b[0] ^= 1
	if _, e := c.Decrypt("a", b, n); e == nil {
		t.Fatal("tamper")
	}
	if _, e := c.Decrypt("a", b, nil); e == nil {
		t.Fatal("missing nonce")
	}
	if Hint("secret") != "••••cret" || Hint("abcd") != "••••" {
		t.Fatal("mask")
	}
}
