package telegram_test

import (
	"context"
	"github.com/gin-gonic/gin"
	app "github.com/pluto-han/taskflow/internal/application/integration"
	telegram "github.com/pluto-han/taskflow/internal/interfaces/http/telegram"
	"net/http/httptest"
	"strings"
	"testing"
)

type recorder struct{ calls int }

func (r *recorder) BindTelegram(_ context.Context, code string, t app.TelegramTarget) error {
	if code == "fixture" && t.ChatID == "123" && t.UpdateID == 1 {
		r.calls++
	}
	return nil
}
func TestWebhook(t *testing.T) {
	b := new(recorder)
	router := gin.New()
	router.POST("/", telegram.Webhook("secret", b))
	for _, secret := range []string{"", "wrong", "secret"} {
		req := httptest.NewRequest("POST", "/", strings.NewReader(`{"update_id":1,"message":{"chat":{"type":"private","id":123},"text":"/start fixture"}}`))
		req.Header.Set("X-Telegram-Bot-Api-Secret-Token", secret)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if secret != "secret" && (w.Code != 401 || b.calls != 0) || secret == "secret" && (w.Code != 200 || b.calls != 1) {
			t.Fatal(w.Code, b.calls)
		}
	}
}
