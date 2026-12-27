package interfaceshttpworkspace

import (
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pluto-han/taskflow/internal/httpapi"
)

type hub struct {
	mu    sync.Mutex
	users map[string]map[chan int64]bool
}

func (h *hub) subscribe(user string) chan int64 {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.users[user]) >= 5 {
		return nil
	}
	if h.users[user] == nil {
		h.users[user] = map[chan int64]bool{}
	}
	ch := make(chan int64, 8)
	h.users[user][ch] = true
	return ch
}

func (h *hub) unsubscribe(user string, ch chan int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.users[user], ch)
	if len(h.users[user]) == 0 {
		delete(h.users, user)
	}
}

func (h *hub) wake(user string, seq int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.users[user] {
		select {
		case ch <- seq:
		default:
			delete(h.users[user], ch)
			close(ch)
		}
	}
}

func (h *Handler) sync(c *gin.Context) {
	u := user(c)
	ch := h.hub.subscribe(u)
	if ch == nil {
		httpapi.WriteError(c, 429, "RATE_LIMITED", "Too many sync connections")
		return
	}
	defer h.hub.unsubscribe(u, ch)
	ctl := http.NewResponseController(c.Writer)
	if err := ctl.SetWriteDeadline(time.Time{}); err != nil {
		httpapi.InternalError(c)
		return
	}
	c.Header("Content-Type", "text/event-stream")
	c.Header("X-Accel-Buffering", "no")
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	frame := ": ping\n\n"
	for {
		// Bound each flush independently of the stream's lifetime.
		if ctl.SetWriteDeadline(time.Now().Add(5*time.Second)) != nil {
			return
		}
		if _, err := c.Writer.WriteString(frame); err != nil || ctl.Flush() != nil {
			return
		}
		if ctl.SetWriteDeadline(time.Time{}) != nil {
			return
		}
		select {
		case <-c.Request.Context().Done():
			return
		case <-tick.C:
			frame = ": ping\n\n"
		case seq, ok := <-ch:
			if !ok {
				return
			}
			frame = fmt.Sprintf("event: wake\ndata: {\"seq\":%d}\n\n", seq)
		}
	}
}
