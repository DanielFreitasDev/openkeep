<div align="center">

<img src="apps/web/public/keep@2x.png" width="80" height="80" alt="OpenKeep logo">

# OpenKeep

**Your notes on the web and Android, hosted on your own server.**

Use one OpenKeep account in your browser and the native Android app. Make a shopping list at your desk and open it at the market. Your instance stores the notes, attachments and accounts. Both clients keep a local copy, so your notes open without a connection. The Android app edits offline, and so does the web app once OpenKeep extras are on; both sync when you reconnect. [Android recovery guide](apps/android/docs/OFFLINE.md) · [Web offline behavior](docs/FEATURES.md#offline-divergence--keep-web-has-no-offline-mode)

[**Download the Android APK**](https://github.com/DanielFreitasDev/openkeep/releases/latest/download/OpenKeep-Android.apk) · [Android app](#-android-app) · [Release history](https://github.com/DanielFreitasDev/openkeep/releases)

[![CI](https://github.com/DanielFreitasDev/openkeep/actions/workflows/ci.yml/badge.svg)](https://github.com/DanielFreitasDev/openkeep/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/DanielFreitasDev/openkeep?sort=semver)](https://github.com/DanielFreitasDev/openkeep/releases/latest)
[![Docker image](https://img.shields.io/badge/ghcr.io-openkeep-2496ED?logo=docker&logoColor=white)](https://github.com/DanielFreitasDev/openkeep/pkgs/container/openkeep)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)

**English** · [Português (Brasil)](README.pt-BR.md)

[Android app](#-android-app) · [Quick start](#-quick-start) · [Features](#-features) · [AI assistants](#-ai-assistants-mcp) · [Documentation](#-documentation) · [Contributing](#-contributing)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/openkeep-dark.webp">
  <img src="docs/images/openkeep.webp" alt="Saturday market and Blue hour pinned on the web and Android boards">
</picture>

> [!NOTE]
> OpenKeep is an independent open-source project. Google does not sponsor, endorse or operate it. Google Keep is a trademark of Google LLC.

## 📱 Android app

A native Kotlin app for the same account, built to match Google Keep for Android screen by screen. It is made of the same building blocks as Keep 5.26, and its layout, colors, icons, type and motion are measured against it on the same emulator. It keeps every note on the phone, works offline and syncs both ways with your server.

<p align="center">
  <img src="docs/images/android-grid.webp" width="23%" alt="Android notes board with pinned colored notes">
  <img src="docs/images/android-create.webp" width="23%" alt="Android create menu with Image, Drawing, Audio, List and Text">
  <img src="docs/images/android-list.webp" width="23%" alt="Saturday market checklist in the Android editor">
  <img src="docs/images/android-dark.webp" width="23%" alt="Android board in the dark theme">
</p>

- **Keep's notes and tools:** text, checklists, images, drawings and recordings; colors, backgrounds, labels, pins, reminders, archive, trash and collaborators.
- **Search like Keep's:** types, labels, colors, people and *Things*.
- **Offline first:** write, draw, add pictures and share without a connection. Everything syncs when you reconnect, and changes made on two devices are joined.
- **Reminders that ring:** to the minute, for every account on the phone, also while the app is closed.
- **Your sign-in:** email and password, identity providers, passkeys, two-step verification and several accounts per device.
- **Home screen:** three widgets, for a collection, a single note and quick capture, and launcher shortcuts.

<p align="center">
  <a href="https://github.com/DanielFreitasDev/openkeep/releases/latest/download/OpenKeep-Android.apk"><b>Download the APK</b></a> · <a href="apps/android/README.md"><b>Android app guide</b></a> · <a href="apps/android/docs/parity/V3-REPORT.md">Parity report</a>
</p>

**Already have an account?** Use the HTTPS address that opens OpenKeep in your browser, such as `https://keep.example.com`. **Setting up your own instance?** Follow the [quick start](#-quick-start), configure HTTPS and create an account on the web first.

1. On **Android 8.0 or later**, download the APK from the [latest release](https://github.com/DanielFreitasDev/openkeep/releases/latest) and open it. If prompted, allow installs from that browser or file manager, then turn the permission off again.
2. Enter your instance address and sign in. Stay online until your notes appear.
3. To update, install the new APK over the current one. Your notes and session stay in place. If Android rejects the signature, stop and check where the file came from.

<details>
<summary>Check the APK on a computer</summary>

Each release publishes a [SHA-256 file](https://github.com/DanielFreitasDev/openkeep/releases/latest/download/OpenKeep-Android.apk.sha256) next to the APK. Run these commands in the download folder using GNU Coreutils and Android SDK Build Tools, then compare the certificate SHA-256 fingerprint with the [release fingerprint](apps/android/scripts/release-cert.sha256).

```sh
sha256sum --check OpenKeep-Android.apk.sha256
apksigner verify --verbose --print-certs OpenKeep-Android.apk
```

</details>

## From browser to phone

The **Saturday market** list is open on both devices. Checking **Lemons** in the browser updates the phone. The GIF alternates between the two snapshots.

![Shopping list before and after checking Lemons in the browser and syncing to Android](docs/images/sync.gif)

<p align="center">
  <img src="docs/images/android-editor.webp" width="23%" alt="Blue hour in the Android editor">
  <img src="docs/images/android-search.webp" width="23%" alt="Android search with types, labels, things and colors">
  <img src="docs/images/android-drawer.webp" width="23%" alt="Android navigation drawer with labels">
</p>

### On the web

![Browser tour of the notes grid, text editor, shopping list and dark theme](docs/images/tour.gif)

[Grid](docs/images/web-grid.webp) · [Editor](docs/images/web-editor.webp) · [Checklist](docs/images/web-list.webp) · [Dark theme](docs/images/web-dark.webp) · [Regenerate the gallery](docs/images/README.md)

## 🚀 Features

The catalog below covers the Web app and server. See the [Android matrix](apps/android/docs/parity/MATRIX.md) for mobile coverage.

Out of the box the Web app looks and behaves like Google Keep. What Keep does not have waits behind one switch in the account menu, **OpenKeep extras**; those items are marked *(extra)*.

<table>
<tr>
<td valign="top" width="50%">

**📝 Notes and checklists**
- Rich text, and checklists with sub-items, drag to reorder and a collapsible "Completed items" section
- Autosave, undo and redo, version history with `.md` download
- Markdown as you type, tables, links between notes and find in a note *(extra)*

**🗂 Organization**
- Pin, archive and a 7-day trash, with undo; manual drag ordering in grid or list view
- 12 colors and 9 original background illustrations, in light and dark
- Labels, and `#` to add one while you type; sub-labels, colors and emoji *(extra)*
- Templates, PIN-protected notes, sorting and merging *(extra)*

**⏰ Reminders**
- Any date and time, whole days, and repeats such as "every 2 weeks on Monday"; web-push notifications
- A month calendar and an iCalendar feed *(extra)*

**🤝 Sharing**
- Collaborators by email, synced in about a second, each with their own pin, color, labels and reminders
- View-only collaborators and public read-only links that can expire *(extra)*

**🖼 Media**
- Images you pick, paste or drop; the words in them are searchable and can be copied into the note
- Drawings with several pages, pens, eraser and lasso, even on top of a photo
- Rich link previews
- Audio recording with transcripts, and any file (PDF, documents, archives) *(extra)*

</td>
<td valign="top" width="50%">

**🔍 Search and speed**
- Accent-insensitive full-text search (English and Portuguese) with filter tiles for types, labels, people, colors and *Things*
- Operators such as `label:` and `has:`, and saved searches *(extra)*
- Multi-select with bulk actions and Keep's complete keyboard map (press `?`)
- Interface in English, Brazilian Portuguese and Spanish, picked from the browser's language; adding a language is a folder of JSON files (see [CONTRIBUTING](CONTRIBUTING.md#translations))

**📶 Without a connection**
- Your notes open, search and read from a local copy
- Everything can be edited too, and syncs when you reconnect *(extra)*

**🤖 Your own AI provider** *(extra)*
- Search by meaning, summaries, titles, label suggestions and drafted lists, through Ollama, OpenAI, Anthropic or a compatible server; off until you turn it on

**🔌 Integrations**
- An MCP server for AI assistants, plus signed outgoing webhooks
- Copy to Google Docs and reminders in Google Tasks, on an instance with a Google client
- A browser extension that saves the page or selection you are reading as a note
- Create a note by email through a secret address, once the operator turns the receiver on
- Google Takeout and Markdown import; JSON export

**🔐 Your server**
- Passkeys, two-step verification and single sign-on with your identity provider
- Attachments on disk or in an S3-compatible bucket, storage quotas and an administration panel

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
    Android["Android<br/>Kotlin"]
    AI["AI assistants<br/>MCP clients"]
  end
  subgraph Server["Fastify 5 server, one origin"]
    API["REST API + WebSocket"]
    MCP["MCP endpoint<br/>/api/mcp"]
    Jobs["pg-boss jobs<br/>reminders, imports, trash"]
  end
  SPA -->|HTTPS and WebSocket| API
  Android -->|HTTPS| API
  AI -->|Streamable HTTP, OAuth 2.1| MCP
  MCP -->|same REST layer| API
  API --> DB[("PostgreSQL 18<br/>full-text search")]
  Jobs --> DB
  API --> Files[("Attachment storage")]
```

The Gradle Android project shares this repository with the TypeScript workspaces managed by pnpm and Turborepo.

- [`apps/android`](apps/android/README.md) — Kotlin, Jetpack Compose, Gradle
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

Track the [Web roadmap](docs/ROADMAP.md) and [Android progress](apps/android/docs/PROGRESS.md).

## 🤝 Contributing

Contributions are welcome! Start with [`CONTRIBUTING.md`](CONTRIBUTING.md), and please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Found a security issue? Report it privately as described in [`SECURITY.md`](SECURITY.md).

AI coding agents get their own entry point: [`AGENTS.md`](AGENTS.md) holds the project rules, and [`LEARNING.md`](LEARNING.md) collects the traps earlier work ran into.

## 📄 License

[MIT](LICENSE) © 2026 OpenKeep contributors.
