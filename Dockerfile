# syntax=docker/dockerfile:1.7
# Multi-stage, multi-arch build using native $BUILDPLATFORM compilation (no QEMU).
# Targets:
#   - selfhost (default): single distroless binary with embedded React frontend + SQL migrations
#   - api: API-only distroless image (used by compose.production.yaml)
#   - migrate: one-shot dbsetup migration image (used by compose.production.yaml)

# ---- 1. web app -------------------------------------------------------------
FROM --platform=$BUILDPLATFORM node:24.22.1-alpine@sha256:06d7adf3e0ef61a13f1d28682726366f97a15aa1888c934d3ecec86c33918b53 AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY fixtures /src/fixtures
COPY frontend/ ./
ENV VITE_DEFAULT_STORAGE_MODE=remote
RUN npm run build

# ---- 2. Go API & migrate binaries ------------------------------------------
FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS build-api
ARG TARGETOS
ARG TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY cmd ./cmd
COPY internal ./internal
COPY migrations ./migrations
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} \
      go build -trimpath -ldflags='-s -w' -o /out/api ./cmd/api && \
    CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} \
      go build -trimpath -ldflags='-s -w' -o /out/dbsetup ./cmd/dbsetup

# ---- 3. Go selfhost binary (API + embedded web app + embedded migrations) ---
FROM build-api AS build-selfhost
ARG TARGETOS
ARG TARGETARCH
COPY --from=web /src/frontend/dist ./internal/interfaces/http/web/dist
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} \
      go build -trimpath -ldflags='-s -w' -o /out/taskflow ./cmd/api

# ---- 4. Production split targets (compose.production.yaml) ------------------
FROM gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab AS api
COPY --from=build-api /out/api /api
USER nonroot:nonroot
EXPOSE 9090
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["/api", "healthcheck"]
ENTRYPOINT ["/api"]

FROM gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab AS migrate
COPY --from=build-api /out/dbsetup /dbsetup
COPY migrations /migrations
USER nonroot:nonroot
ENTRYPOINT ["/dbsetup"]

# ---- 5. Default self-hosted single-app target (compose.selfhost.yaml) -------
FROM gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab AS selfhost
LABEL org.opencontainers.image.title="TaskFlow" \
      org.opencontainers.image.description="Self-hostable DAG-first task workspace with real-time sync and MCP." \
      org.opencontainers.image.source="https://github.com/pluto-han/TaskFlow"
COPY --from=build-selfhost /out/taskflow /taskflow
ENV TASKFLOW_ENV=selfhost \
    TASKFLOW_HTTP_ADDR=0.0.0.0:8080 \
    GIN_MODE=release
EXPOSE 8080
USER nonroot:nonroot
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["/taskflow", "healthcheck"]
ENTRYPOINT ["/taskflow"]
