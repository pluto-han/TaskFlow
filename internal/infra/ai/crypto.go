package ai

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
)

var ErrNoKey = errors.New("AI_SECRET_KEY_NOT_CONFIGURED")

type Cipher struct{ gcm cipher.AEAD }

func NewCipher(key []byte) (Cipher, error) {
	if len(key) == 0 {
		return Cipher{}, nil
	}
	if len(key) != 32 {
		return Cipher{}, errors.New("expected 32-byte AI key")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return Cipher{}, err
	}
	a, err := cipher.NewGCM(block)
	return Cipher{a}, err
}
func (c Cipher) Encrypt(owner, key string) (data, nonce []byte, err error) {
	if c.gcm == nil {
		return nil, nil, ErrNoKey
	}
	nonce = make([]byte, c.gcm.NonceSize())
	rand.Read(nonce)
	return c.gcm.Seal(nil, nonce, []byte(key), []byte(owner)), nonce, nil
}
func (c Cipher) Decrypt(owner string, data, nonce []byte) (string, error) {
	if c.gcm == nil {
		return "", ErrNoKey
	}
	if len(nonce) != c.gcm.NonceSize() {
		return "", errors.New("invalid AI nonce")
	}
	b, err := c.gcm.Open(nil, nonce, data, []byte(owner))
	return string(b), err
}
func Hint(key string) string {
	if key == "" {
		return ""
	}
	r := []rune(key)
	if len(r) <= 4 {
		return "••••"
	}
	return "••••" + string(r[len(r)-4:])
}
