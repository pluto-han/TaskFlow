package infraconfig

import (
	"encoding/base64"
	"encoding/hex"
	"errors"
	"os"
	"strings"
)

type AI struct {
	SecretKey           []byte
	AllowPrivateNetwork bool
}

func LoadAI() (AI, error) {
	c := AI{AllowPrivateNetwork: os.Getenv("TASKFLOW_AI_ALLOW_PRIVATE_NETWORK") == "true"}
	raw, path := os.Getenv("TASKFLOW_SECRET_KEY"), os.Getenv("TASKFLOW_SECRET_KEY_FILE")
	if path != "" {
		if raw != "" {
			return AI{}, errors.New("set only TASKFLOW_SECRET_KEY or TASKFLOW_SECRET_KEY_FILE")
		}
		b, err := os.ReadFile(path)
		if err != nil || len(b) > 16384 {
			return AI{}, errors.New("cannot read AI secret key")
		}
		raw = string(b)
	} else if raw == "" {
		return c, nil
	}
	raw = strings.TrimSpace(raw)
	var err error
	if len(raw) == 64 {
		c.SecretKey, err = hex.DecodeString(raw)
	} else {
		c.SecretKey, err = base64.StdEncoding.DecodeString(raw)
		if err != nil {
			c.SecretKey, err = base64.RawStdEncoding.DecodeString(raw)
		}
	}
	if err != nil || len(c.SecretKey) != 32 {
		return AI{}, errors.New("TASKFLOW_SECRET_KEY must encode 32 bytes as hex or base64")
	}
	return c, nil
}
