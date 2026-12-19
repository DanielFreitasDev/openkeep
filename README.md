<div align="center">

<img src="apps/web/public/favicon.svg" width="88" height="88" alt="OpenKeep logo">

# OpenKeep

**The Google Keep experience — self-hosted and open source.**

Notes, checklists, labels, reminders, drawings and real-time sharing, on your own server and in your own PostgreSQL.

[![CI](https://github.com/DanielFreitasDev/openkeep/actions/workflows/ci.yml/badge.svg)](https://github.com/DanielFreitasDev/openkeep/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/DanielFreitasDev/openkeep?sort=semver)](https://github.com/DanielFreitasDev/openkeep/releases/latest)
[![Docker image](https://img.shields.io/badge/ghcr.io-openkeep-2496ED?logo=docker&logoColor=white)](https://github.com/DanielFreitasDev/openkeep/pkgs/container/openkeep)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)

**English** · [Português (Brasil)](README.pt-BR.md)

[Quick start](#-quick-start) · [Features](#-features) · [AI assistants](#-ai-assistants-mcp) · [Documentation](#-documentation) · [Contributing](#-contributing)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img alt="The OpenKeep board: pinned and other notes in a masonry grid, with colors, labels, checklists and images" src="docs/images/board-light.png">
</picture>

> [!NOTE]
> OpenKeep is an independent open-source project. It is **not affiliated with, endorsed by, or sponsored by Google**. "Google Keep" is a trademark of Google LLC. All UI artwork in this repository is original.

## ✨ Why OpenKeep

Google Keep is loved for its speed and simplicity, yet it has no credible self-hosted twin. OpenKeep reproduces the Keep **web app** as faithfully as practical (the masonry grid, pinned and other sections, checklists with indenting, the 12 note colors with their dark-theme palettes, labels, archive, a 7-day trash, keyboard shortcuts, undo snackbars) with original code and a modern architecture.

Where Google removed a feature, OpenKeep keeps the classic behavior: native reminders with recurrence and push notifications are still here. And where Keep stops, OpenKeep goes a step further, with view-only sharing, public links, Markdown, file attachments, webhooks and first-class support for AI assistants.

## 🎬 See it in action

<table>
  <tr>
    <td width="50%"><img src="docs/images/demo-compose.gif" alt="Creating a checklist from the composer, then ticking an item on its card"></td>
    <td width="50%"><img src="docs/images/demo-search.gif" alt="Opening search with its filter tiles, searching for a word, then filtering by lists"></td>
  </tr>
  <tr>
    <td align="center"><b>Capture in seconds</b><br>Notes and checklists save as you type.</td>
    <td align="center"><b>Find anything</b><br>Instant full-text search with filter tiles and operators.</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/demo-organize.gif" width="80%" alt="Coloring and pinning a note, then switching to the dark theme">
  <br>
  <b>Organize your way</b>: colors, pins, labels, and a dark theme that follows your system.
</p>

### 📱 Made for your phone, too

Install it as an app (PWA). A narrow window keeps Keep's own web layout; turn on OpenKeep extras for a phone layout of its own: a search pill, a floating action button, a full-screen editor and bottom sheets.

<p align="center">
  <img src="docs/images/phones.png" width="900" alt="OpenKeep on a phone: the board, a checklist open in the editor, and the dark theme">
</p>

## 🚀 Features

<table>
<tr>
<td valign="top" width="50%">

**📝 Notes and checklists**
- Rich text (headings, bold, italic, underline), simple tables and Markdown as you type
- Checklists with indenting, drag to reorder and a collapsible "Completed items" section
- Autosave, version history with `.md` download, in-editor undo and redo

**🗂 Organization**
- Pin, archive and a 7-day trash; manual drag ordering in grid or list view
- 12 colors and 9 original background illustrations, in light and dark
- Labels with sub-labels, colors and emoji, plus `#` quick-labeling
- Note templates and PIN-protected notes

**⏰ Reminders**
- Morning/afternoon/evening presets, any date and time, and recurrence
- Web-push notifications and an iCalendar feed

</td>
<td valign="top" width="50%">

**🤝 Sharing**
- Collaborators who **can edit** or **can view**, synced in about a second
- Your own pin, color, labels and reminders on every shared note
- Public read-only links that can expire

**🖼 Media**
- Images, in-browser audio recording, and any file (PDF, documents, archives)
- Drawings with pens, zoom and lasso selection, even on top of a photo
- Rich link previews

**🔍 Search and speed**
- Accent-insensitive full-text search (English and Portuguese) with filter tiles and operators such as `label:`, `color:` and `has:`
- Interface in English, Brazilian Portuguese and Spanish, picked from the browser's language; adding a language is a folder of JSON files (see [CONTRIBUTING](CONTRIBUTING.md#translations))
- Multi-select with bulk actions and Keep's complete keyboard map (press `?`)

**🔌 Integrations**
- An MCP server for AI assistants, plus signed outgoing webhooks
- A browser extension that saves the page or selection you are reading as a note
- Create a note by email through a secret address, once the operator turns the receiver on
- Google Takeout and Markdown import; JSON export

</td>
</tr>
</table>

The exhaustive catalog is in [`docs/FEATURES.md`](docs/FEATURES.md), and [`docs/PARITY.md`](docs/PARITY.md) compares OpenKeep with Google Keep side by side.

## 🏁 Quick start

### Self-host with Docker

Every release publishes a multi-arch image (`linux/amd64`, `linux/arm64`) and a ready-to-use `compose.yml`:

```sh
mkdir openkeep && cd openkeep
curl -LO https://github.com/DanielFreitasDev/openkeep/releases/latest/download/compose.yml
cat > .env <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
APP_URL=https://keep.example.com
ENV
docker compose --env-file .env up -d
```

The app listens on `127.0.0.1:3000`; put your TLS reverse proxy (Caddy, Traefik, nginx) in front of it. To upgrade, download the newer `compose.yml` and run `docker compose up -d` again: migrations run at boot. [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) covers optional features, backups and hardening, and [`deploy/README.md`](deploy/README.md) shows a native setup without Docker.

### Run it locally

Prerequisites: [mise](https://mise.jdx.dev) (Node 24 and pnpm 11) and Docker.

```sh
git clone https://github.com/DanielFreitasDev/openkeep.git && cd openkeep
mise install && pnpm install
cp .env.example .env   # then set BETTER_AUTH_SECRET: openssl rand -base64 33
pnpm dev               # Postgres, the API on :3000 and the web app on :5173
```

Open http://localhost:5173, or run `pnpm db:seed` first for a demo account (`demo@openkeep.local` / `demo-password`).

## 🤖 AI assistants (MCP)

OpenKeep ships a full [Model Context Protocol](https://modelcontextprotocol.io) server at `/api/mcp`, so AI assistants can do everything the UI can. Hosted apps such as claude.ai and ChatGPT connect with OAuth 2.1: point the connector at your instance and sign in. Local clients use a personal access token:

```sh
claude mcp add --transport http openkeep https://keep.example.com/api/mcp \
  --header "Authorization: Bearer okp_…"
```

Changes an assistant makes appear live in your open tabs. Setup for every client is in [`docs/MCP.md`](docs/MCP.md).

## 🧷 Browser extension

Save the page you are reading, or the text you selected, to your own instance from the toolbar, the right-click menu or a keyboard shortcut — the counterpart of Google Keep's Chrome extension. It talks to your instance with a personal access token, asks the browser for access to that one address only, and has no telemetry. Build it with `pnpm --filter @openkeep/extension build` and load `apps/extension/dist/chromium` unpacked; setup, permissions and troubleshooting are in [`docs/EXTENSION.md`](docs/EXTENSION.md).

## 🏗 Architecture

```mermaid
flowchart LR
  subgraph Clients
    SPA["Web app<br/>React 19 PWA"]
    AI["AI assistants<br/>MCP clients"]
  end
  subgraph Server["Fastify 5 server, one origin"]
    API["REST API + WebSocket"]
    MCP["MCP endpoint<br/>/api/mcp"]
    Jobs["pg-boss jobs<br/>reminders, imports, trash"]
  end
  SPA -->|HTTPS and WebSocket| API
  AI -->|Streamable HTTP, OAuth 2.1| MCP
  MCP -->|same REST layer| API
  API --> DB[("PostgreSQL 18<br/>full-text search")]
  Jobs --> DB
  API --> Files[("Attachment storage")]
```

A pnpm + Turborepo monorepo in strict TypeScript:

- `apps/web` — React 19, Vite, TanStack Router and Query, Zustand, Tailwind 4, TipTap
- `apps/server` — Fastify 5, Drizzle ORM, Better Auth, pg-boss
- `packages/mcp` and `packages/shared`, plus a Playwright `e2e` suite

[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) explains how it is built, and [`docs/DECISIONS.md`](docs/DECISIONS.md) explains why.

## 📚 Documentation

| Document | What's inside |
| --- | --- |
| [Features](docs/FEATURES.md) | The exhaustive feature catalog |
| [Keep parity](docs/PARITY.md) | Side-by-side comparison with Google Keep |
| [Deployment](docs/DEPLOYMENT.md) | Docker Compose, reverse proxy, backups, security posture |
| [Native deployment](deploy/README.md) | systemd behind a Cloudflare Tunnel on a VPS |
| [MCP](docs/MCP.md) | Connecting AI assistants |
| [Browser extension](docs/EXTENSION.md) | Building, installing and using the page and selection clipper |
| [Architecture](docs/ARCHITECTURE.md) and [decisions](docs/DECISIONS.md) | How it is built, and why |
| [Roadmap](docs/ROADMAP.md) | What comes next |
| [API reference](docs/openapi.json) | The OpenAPI spec (Swagger UI at `/api/docs` in development) |
| [Engineering guides](docs/guides/README.md) | The practices contributors and AI agents follow |

## 🗺 Roadmap

Next up: optional audio transcription, OCR ("Grab image text"), automatic classification, an optional AI list assistant, native CSS masonry once browsers ship it, and full local-first offline editing. The living backlog is in [`docs/ROADMAP.md`](docs/ROADMAP.md).

## 🤝 Contributing

Contributions are welcome! Start with [`CONTRIBUTING.md`](CONTRIBUTING.md), and please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Found a security issue? Report it privately as described in [`SECURITY.md`](SECURITY.md).

AI coding agents get their own entry point: [`AGENTS.md`](AGENTS.md) holds the project rules, and [`LEARNING.md`](LEARNING.md) collects the traps earlier work ran into.

## 📄 License

[MIT](LICENSE) © 2026 OpenKeep contributors.
