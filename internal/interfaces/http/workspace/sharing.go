package interfaceshttpworkspace

import (
	"github.com/gin-gonic/gin"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"strings"
)

func (h *Handler) registerSharing(router *gin.Engine, group *gin.RouterGroup, origin []string) {
	base := ""
	if len(origin) > 0 {
		base = strings.TrimRight(origin[0], "/")
	}
	router.GET("/v1/invitations/:token", func(c *gin.Context) {
		p, err := h.service.PreviewInvitation(c.Request.Context(), c.Param("token"))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"status": p.Status, "folder_name": p.FolderName, "owner_handle": p.OwnerHandle, "owner_name": p.OwnerName, "role": p.Role, "member_count": p.MemberCount, "task_count": p.TaskCount})
	})
	group.POST("/invitations/:token/accept", func(c *gin.Context) {
		id, err := h.service.AcceptInvitation(c.Request.Context(), user(c), c.Param("token"))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"folder_id": id})
	})
	folders := group.Group("/folders/:id")
	folders.GET("/sharing", func(c *gin.Context) {
		s, err := h.service.Sharing(c.Request.Context(), user(c), c.Param("id"))
		if err != nil {
			fail(c, err)
			return
		}
		out := gin.H{"folder_id": s.FolderID, "role": s.Role, "members": membersDTO(s.Members)}
		if s.Invitation != nil {
			out["invitation"] = invitationDTO(*s.Invitation)
		}
		c.JSON(200, out)
	})
	folders.POST("/invitations", func(c *gin.Context) {
		var input struct {
			Role    w.Role `json:"role"`
			Days    int    `json:"expires_in_days"`
			MaxUses *int   `json:"max_uses"`
		}
		if !decode(c, &input, false) {
			return
		}
		i, token, err := h.service.Invite(c.Request.Context(), user(c), c.Param("id"), input.Role, input.Days, input.MaxUses)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(201, gin.H{"invitation": invitationDTO(i), "invite_url": base + "/invite/" + token})
	})
	folders.DELETE("/invitations", func(c *gin.Context) {
		if err := h.service.RevokeInvitation(c.Request.Context(), user(c), c.Param("id")); err != nil {
			fail(c, err)
			return
		}
		c.Status(204)
	})
	folders.PATCH("/members/:userId", h.member)
	folders.DELETE("/members/:userId", h.member)
	folders.POST("/leave", h.member)
}
func (h *Handler) member(c *gin.Context) {
	var input struct {
		Role w.Role `json:"role"`
	}
	target := c.Param("userId")
	if c.Request.Method == "POST" {
		target = user(c)
	} else if target == user(c) {
		fail(c, w.ErrForbidden)
		return
	}
	if c.Request.Method == "PATCH" {
		if !decode(c, &input, false) {
			return
		}
		if !input.Role.MemberRole() {
			fail(c, w.ErrInvalid)
			return
		}
	}
	if err := h.service.ChangeMember(c.Request.Context(), user(c), c.Param("id"), target, input.Role); err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

func invitationDTO(i w.Invitation) gin.H {
	return gin.H{"role": i.Role, "expires_at": i.ExpiresAt, "use_count": i.UseCount, "max_uses": i.MaxUses}
}
func membersDTO(ms []w.Member) []gin.H {
	out := make([]gin.H, len(ms))
	for i, m := range ms {
		out[i] = gin.H{"user_id": m.UserID, "handle": m.Handle, "role": m.Role, "assigned_count": m.AssignedCount}
	}
	return out
}
