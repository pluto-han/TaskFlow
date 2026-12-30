package interfaceshttptelegram

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"github.com/gin-gonic/gin"
	app "github.com/pluto-han/taskflow/internal/application/integration"
	domain "github.com/pluto-han/taskflow/internal/domain/integration"
	"github.com/pluto-han/taskflow/internal/httpapi"
	"strconv"
	"strings"
)

type Binder interface {
	BindTelegram(context.Context, string, app.TelegramTarget) error
}

func Webhook(secret string, binder Binder) gin.HandlerFunc {
	return func(c *gin.Context) {
		if secret == "" || binder == nil {
			httpapi.WriteError(c, 503, "TELEGRAM_DISABLED", "Telegram is unavailable")
			return
		}
		const header = "X-Telegram-Bot-Api-Secret-Token"
		if len(c.Request.Header.Values(header)) != 1 || subtle.ConstantTimeCompare([]byte(c.GetHeader(header)), []byte(secret)) != 1 {
			httpapi.WriteError(c, 401, "INVALID_TELEGRAM_SECRET", "Invalid webhook secret")
			return
		}
		var update struct {
			ID      *int64 `json:"update_id"`
			Message struct {
				Text string
				Chat struct {
					ID   int64
					Type string
				}
				From struct {
					Username  string
					FirstName string `json:"first_name"`
				}
			}
		}
		if json.NewDecoder(c.Request.Body).Decode(&update) != nil {
			httpapi.WriteError(c, 400, "INVALID_TELEGRAM_UPDATE", "Invalid update")
			return
		}
		m := update.Message
		parts := strings.Fields(m.Text)
		if update.ID != nil && m.Chat.Type == "private" && len(parts) == 2 && parts[0] == "/start" {
			err := binder.BindTelegram(c.Request.Context(), parts[1], app.TelegramTarget{UpdateID: *update.ID, ChatID: strconv.FormatInt(m.Chat.ID, 10), Username: m.From.Username, FirstName: m.From.FirstName})
			if err != nil && !errors.Is(err, domain.ErrCode) {
				httpapi.InternalError(c)
				return
			}
		}
		c.Status(200)
	}
}
