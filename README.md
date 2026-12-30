**English** | [简体中文](README_zh-CN.md)

# TaskFlow

TaskFlow is a self-hostable task management and DAG-first workspace built with Go, PostgreSQL, and React. It combines a dependency-aware workspace, real-time sync, AI agent/MCP tooling, daily planning, shared projects, recurring tasks, and Discord channel reminders.

[Open TaskFlow](https://taskflow.hancongzhang.com) · [Run locally](#run-locally) · [Report an issue](https://github.com/pluto-han/TaskFlow/issues)

## Features

**DAG Workspace.** Plan work across **Next** (derived ready queue with expandable downstream chains), nested **Folders** (multi-lane dependency rails and interactive ELK **Graph** with link mode and cycle detection), **Calendar** (Month / Week / Year), and a full-width **Done** logbook with a 12-week rhythm heatmap and Undo activity drawer. Changes sync in real time over SSE (`/api/v1/sync`).

**Typography and Themes.** Self-hosted `PT Root UI VF` and `JetBrains Mono Variable` under a strict CSP (`default-src 'self'`), with four selectable neutral-ramp workspace tones (**Graphite Studio**, **Nordic Paper**, **Cobalt Ink**, and **Swiss Daylight**) across Light, Dark, and System modes.

**Agent & MCP Integration.** Open **Settings → Developer → Agent & MCP** to manage scoped API tokens and copy ready-to-use configurations for Claude Desktop, Cursor, and Codex. TaskFlow exposes a stateless Streamable HTTP `/mcp` endpoint with 20 unified tools for querying and updating folders, tasks, dependencies, and history with actor attribution and one-click Undo.

**Daily planning & collaboration.** Alongside the DAG workspace, TaskFlow retains **Today** planning (Europe/Amsterdam with DST), **Projects** with member invitations, **Recurring tasks** with schedule previews and pause/resume, and optional **Discord channel reminders**.

## Get started

Visit [TaskFlow](https://taskflow.hancongzhang.com), create an account, and start in **Next** or load the **Ship v1.0** starter plan from **Settings → Data & starter plan**. Import Todoist CSV/JSON or TaskFlow JSON exports directly, and export a full backup anytime.

Tasks are saved to your account. Sessions stay active across refreshes and tabs for up to 24 hours; signing out revokes the session on the server.

## Discord reminders

Connect a Discord channel from your account integrations and enable reminders for selected recurring tasks. When a scheduled task is created, the bot sends a reminder to the connected channel and mentions the bound Discord user.

The TaskFlow bot must already be installed in your Discord server. Generate a connection code in Integrations and run `/taskflow bind` in the target channel. You need permission to manage that channel, and the bot needs permission to view it and send messages. Task titles in reminders are visible to everyone who can read the channel.

## Run locally

### Quick Self-Host (PC / NAS / VPS — 2 containers)

Only Docker with Compose v2 is required. The single `taskflow` container bundles the Go API, embedded React frontend, and automatic database migrations alongside PostgreSQL:

```bash
git clone https://github.com/pluto-han/TaskFlow.git
cd TaskFlow
cp .env.selfhost.example .env
# Edit POSTGRES_PASSWORD in .env (and TASKFLOW_PUBLIC_ORIGIN if behind HTTPS or on a LAN NAS)
docker compose -f compose.selfhost.yaml up -d
```

Open [http://localhost:8080](http://localhost:8080) and create your account. To build from source instead of pulling the prebuilt GHCR image, append `--build`. When exposing publicly on a VPS, set `TASKFLOW_BIND=127.0.0.1` and `TASKFLOW_PUBLIC_ORIGIN=https://tasks.example.com`, and terminate HTTPS in front with Caddy, Nginx, or Cloudflare Tunnel.

### Full TLS Production Simulation (advanced)

You will need Docker with Compose v2, Python 3, and OpenSSL. Docker builds both the Go API and React frontend, so you do not need to install Go or Node.js locally to run the stack.

```bash
git clone https://github.com/pluto-han/TaskFlow.git
cd TaskFlow
python3 scripts/init_local_stack.py
docker compose -f compose.production.yaml build
docker compose -f compose.production.yaml up -d --wait --wait-timeout 180
```

Open [https://localhost:8443](https://localhost:8443) and create your account. The local setup generates a test certificate; import `.local/stack/ca.crt` as a certificate authority if you want your browser to trust it for local testing. These certificates are for local use only.

Run the initialization script only once. Keep `.local/stack` with your installation, as it holds the credentials needed by your existing database. Task data is stored in a Docker volume and survives container restarts.

Automatic recurring task generation, Discord delivery, and Redis caching are disabled by default in this local setup. See [compose.production.yaml](compose.production.yaml) and [Makefile](Makefile) for configuration and verification commands.

## Feedback and development

For bug reports and feature requests, [open an issue](https://github.com/pluto-han/TaskFlow/issues). Include reproduction steps, expected behavior, and actual behavior. Contributions through pull requests are welcome.
