package interfaceshttpaccount

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	applicationaccount "github.com/pluto-han/taskflow/internal/application/account"
	"github.com/pluto-han/taskflow/internal/httpapi"
	middleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
)

type Handler struct {
	service *applicationaccount.Service
}

func New(service *applicationaccount.Service) *Handler {
	return &Handler{service: service}
}

func (h *Handler) Register(c *gin.Context) {
	mediaType, _, err := mime.ParseMediaType(c.GetHeader("Content-Type"))
	if err != nil || mediaType != "application/json" {
		httpapi.WriteError(c, http.StatusBadRequest, "INVALID_REQUEST", "Expected application/json")
		return
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
	raw, err := io.ReadAll(c.Request.Body)
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			httpapi.WriteError(
				c,
				http.StatusRequestEntityTooLarge,
				"REQUEST_TOO_LARGE",
				"Request body too large",
			)
		} else {
			httpapi.WriteError(c, http.StatusBadRequest, "INVALID_REQUEST", "Invalid request body")
		}
		return
	}

	var input RegisterRequest
	if !utf8.Valid(raw) || json.Unmarshal(raw, &input) != nil {
		httpapi.WriteError(c, http.StatusBadRequest, "INVALID_REQUEST", "Invalid request body")
		return
	}
	u, err := h.service.Register(c.Request.Context(), applicationaccount.CreateInput{
		Email:    input.Email,
		Password: input.Password,
	})
	if err != nil {
		writeAccountError(c, err)
		return
	}

	c.JSON(http.StatusCreated, userResponseFromResult(u))
}

func userResponseFromResult(userProfile *applicationaccount.Profile) UserResponse {
	return UserResponse{Handle: userProfile.Handle, ID: userProfile.ID, Email: userProfile.Email, CreatedAt: userProfile.CreatedAt}
}

func (h *Handler) Handle(c *gin.Context) {
	ctx := c.Request.Context()
	p, _ := middleware.CurrentPrincipal(ctx)
	var input struct {
		Handle string `json:"handle"`
	}
	var err error
	if c.Request.Method == http.MethodPatch {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
		if c.ShouldBindJSON(&input) != nil {
			httpapi.WriteError(c, 400, "INVALID_REQUEST", "Invalid request body")
			return
		}
		err = h.service.UpdateHandle(ctx, string(p.UserID), input.Handle)
	} else {
		input.Handle, err = h.service.Handle(ctx, string(p.UserID))
	}
	if err != nil {
		writeAccountError(c, err)
		return
	}
	c.JSON(200, input)
}
