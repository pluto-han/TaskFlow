package infraconfig

import (
	"errors"
	"io"
	"os"
	"strings"
)

func (c *Config) NotificationToken() (bool, error) {
	switch c.DiscordSender {
	case "", "false":
		return false, nil
	case "true":
	default:
		return false, errors.New("TASKFLOW_DISCORD_SENDER_ENABLED must be true or false")
	}
	path := os.Getenv("DISCORD_BOT_TOKEN_FILE")
	if path == "" {
		return false, errors.New("DISCORD_BOT_TOKEN_FILE is required when sender is enabled")
	}

	token, err := secretFile(path)
	if err != nil {
		return false, err
	}
	c.DiscordBotToken = token
	return true, nil
}

func (c *Config) TelegramCredentials() (bool, error) {
	switch c.TelegramSender {
	case "", "false":
		return false, nil
	case "true":
	default:
		return false, errors.New("TASKFLOW_TELEGRAM_SENDER_ENABLED must be true or false")
	}
	if c.TelegramBotUsername == "" || strings.ContainsAny(c.TelegramBotUsername, " /@?#") {
		return false, errors.New("invalid TELEGRAM_BOT_USERNAME")
	}
	token, err := secretFile(os.Getenv("TELEGRAM_BOT_TOKEN_FILE"))
	if err != nil {
		return false, errors.New("invalid TELEGRAM_BOT_TOKEN_FILE")
	}
	secret, err := secretFile(os.Getenv("TELEGRAM_WEBHOOK_SECRET_FILE"))
	if err != nil {
		return false, errors.New("invalid TELEGRAM_WEBHOOK_SECRET_FILE")
	}
	c.TelegramBotToken, c.TelegramWebhookSecret = token, secret
	return true, nil
}

func secretFile(path string) (string, error) {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return "", errors.New("secret must be a regular file")
	}
	file, e := os.Open(path)
	if e != nil {
		return "", errors.New("cannot read secret")
	}

	defer file.Close()
	info, e = file.Stat()
	if e != nil || !info.Mode().IsRegular() {
		return "", errors.New("secret must be a regular file")
	}

	buf, e := io.ReadAll(io.LimitReader(file, 4097))
	if e != nil || len(buf) > 4096 {
		return "", errors.New("cannot read secret")
	}

	token := strings.TrimSpace(string(buf))
	if len(token) == 0 || strings.ContainsAny(token, " \t\r\n") {
		return "", errors.New("invalid secret file")
	}

	return token, nil
}
