# Deployment

OpenKeep ships as **one app container** (API + built SPA served same-origin — CORS is never used) plus **PostgreSQL 18**.

## Quick start (Docker Compose)

For the signed Android installer, shared versioning and recovery instructions, see [Android releases](../apps/android/docs/RELEASE.md). Android connects to this same instance and requires no extra server.

Every tagged release publishes a multi-arch image (`linux/amd64`, `linux/arm64`) to `ghcr.io/danielfreitasdev/openkeep` and attaches a ready `compose.yml` pinned to that version:

```sh
mkdir openkeep && cd openkeep
curl -LO https://github.com/DanielFreitasDev/openKeep/releases/latest/download/compose.yml
cat > .env <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
APP_URL=https://keep.example.com
ENV
docker compose --env-file .env up -d
```

Upgrading: download the newer `compose.yml` (or bump `OPENKEEP_TAG`) and `docker compose up -d` — migrations run at boot.

To build from source instead:

```sh
git clone <repo> openkeep && cd openkeep
cat > .env <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
APP_URL=https://keep.example.com
ENV
docker compose -f docker/compose.prod.yml --env-file .env up -d --build
```

The app listens on `127.0.0.1:3000`. Put your TLS reverse proxy in front:

**Caddy**
```
keep.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

**Traefik** (file provider)
```yaml
http:
  routers:
    openkeep:
      rule: Host(`keep.example.com`)
      entryPoints: [websecure]
      tls: { certResolver: letsencrypt }
      service: openkeep
  services:
    openkeep:
      loadBalancer:
        servers:
          - url: http://127.0.0.1:3000
```

**nginx**: `proxy_pass http://127.0.0.1:3000;` with `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";` — WebSockets (`/api/ws`) work with standard upgrade passthrough on all three proxies.

Set `APP_URL` to the exact public origin — cookies are `Secure` when it is https, and the `Origin` check enforces it.

## Optional features (env)

| Variable | Enables |
|---|---|
| `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET` | OAuth sign-in buttons. A Google client also turns on the Google integrations — Copy to Google Docs and reminders in Google Tasks (see "Google sign-in and integrations") |
| `OIDC_ISSUER` or `OIDC_DISCOVERY_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_SCOPES`, `OIDC_BUTTON_LABEL`, `OIDC_ACCOUNT_LINKING` | Single sign-on with your own OpenID Connect provider (see below) |
| `DISABLE_PASSWORD_SIGNUP` | `true` closes the email/password sign-up form; accounts then come only through a provider |
| `SMTP_URL`, `SMTP_FROM`, `SMTP_CONNECT_TIMEOUT_SECONDS`, `SMTP_TIMEOUT_SECONDS` | Outbound mail: password-reset emails and the "Note shared with you" email to a new collaborator (see "Sending email"). Unset `SMTP_URL` = the instance sends no mail at all |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web-push reminders (`pnpm --filter @openkeep/server gen:vapid`) |
| `ADMIN_EMAILS` | Comma-separated addresses that get the Administration panel (see below). Unset = no admins, no panel. |
| `TRASH_RETENTION_DAYS` | How long trashed notes survive the hourly purge (default `7`, Keep parity). The Trash banner states whatever you set. |
| `USER_STORAGE_QUOTA_MB` | Attachment megabytes one account may own (see below). Unset = no ceiling. |
| `METRICS_ENABLED`, `METRICS_TOKEN` | Prometheus metrics at `GET /metrics` (see below) |
| `ERROR_REPORTING_DSN` | Crash and error reports to a Sentry-compatible endpoint, e.g. a self-hosted GlitchTip (see "Error reporting"). Unset = nothing is sent, ever. |
| `BACKUP_CRON`, `BACKUP_DIR`, `BACKUP_KEEP`, `BACKUP_TARGET` | Scheduled per-account export archives (see below). Unset `BACKUP_CRON` = no backup job. `BACKUP_TARGET=bucket` writes them to the S3 bucket. |
| `STORAGE_DRIVER`, `S3_*` | Keep attachments in an S3-compatible bucket instead of on the volume (see "Attachment storage on S3 / MinIO"). Default `disk`. |
| `WEBHOOK_ALLOW_PRIVATE_TARGETS` | Lets outgoing webhooks reach private/LAN addresses (see below). Off by default. |
| `OCR_ENGINE`, `OCR_LANGUAGES`, `OCR_TESSERACT_PATH`, `OCR_TESSDATA_DIR`, `OCR_TIMEOUT_SECONDS` | Reading the text in pictures: "Grab image text" and search inside images (see "Reading pictures and recordings"). **On in the Docker image**; off elsewhere until `OCR_ENGINE=tesseract`. |
| `TRANSCRIBE_URL`, `TRANSCRIBE_API_KEY`, `TRANSCRIBE_MODEL`, `TRANSCRIBE_LANGUAGE`, `TRANSCRIBE_TIMEOUT_SECONDS` | Transcribing recordings with a server you run or choose (see below). Off unless `TRANSCRIBE_URL` is set. |
| `INBOUND_EMAIL_DOMAIN`, `INBOUND_SMTP_ENABLED`, `INBOUND_SMTP_HOST`, `INBOUND_SMTP_PORT`, `INBOUND_SMTP_TLS_KEY_FILE`, `INBOUND_SMTP_TLS_CERT_FILE`, `INBOUND_EMAIL_HTTP_SECRET`, `INBOUND_EMAIL_MAX_SIZE_MB`, `INBOUND_EMAIL_TRUSTED_RELAY` | Create a note by email (see "Receiving email" below). Off unless a domain **and** an adapter are set. |
| `AI_BASE_URL`, `AI_CHAT_MODEL`, `AI_EMBEDDING_MODEL`, … | Optional AI features — search by meaning, label suggestions, summaries, "Help me create a list" — against your own provider (see "AI features"). Unset = none. |

## Google sign-in and integrations

One Google OAuth client serves both "Continue with Google" and the integrations (Copy to Google Docs, reminders in Google Tasks). In the [Google Cloud console](https://console.cloud.google.com/):

1. **APIs & Services → Library**: enable the **Google Drive API** and the **Google Tasks API**. (Docs are created through Drive's import, so the Google Docs API is not needed.)
2. **OAuth consent screen** (Google Auth Platform → Branding / Audience / Data access): app name and support email; add the scopes `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`, `https://www.googleapis.com/auth/drive.file` and `https://www.googleapis.com/auth/tasks`. While the app is in **Testing**, only the listed test users can connect and Google ends their refresh tokens after 7 days (people then see "Connect again"); **publish** it for longer-lived grants. `drive.file` is non-sensitive; `tasks` is sensitive, so an app published for more than a hundred people outside your Workspace needs Google's verification — a personal or family instance stays under that.
3. **Credentials → Create OAuth client ID → Web application**:
   - Authorized JavaScript origin: your `APP_URL` (e.g. `https://keep.example.com`).
   - Authorized redirect URI: `https://keep.example.com/api/auth/callback/google` — the only one; the integrations reuse it.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` and restart.

How the integrations behave:

- **Nothing is asked up front.** Signing in with Google asks for the basic profile only. The first "Copy to Google Docs" asks for `drive.file` (only the files OpenKeep creates, never the rest of Drive); turning on "Save reminders in Google Tasks" (account menu → Google) asks for `tasks`. The person returns to where they were and the action finishes.
- **The Google account must use the same email as the OpenKeep account** (Better Auth's linking rule; a password account gets Google linked as a sign-in method too). A different Google account is refused with an explanation.
- **Tokens stay on the server**, in Better Auth's `account` row, encrypted with `BETTER_AUTH_SECRET` (rotating that secret means people connect again). Notes go only to the Google account of the person who asked.
- **Disconnect** (account menu → Google) revokes OpenKeep's grant at Google and stops the Tasks sync; Docs and tasks already created stay in Google. A grant revoked from the Google side shows "Connect again".
- **Google Tasks keeps only the due date**; the reminder's time, its recurrence and the notification stay in OpenKeep. The sync is one-way, and runs in the background (retried with backoff when Google is down), so a reminder never fails because of Google.
- Upgrading an instance that already had Google sign-in: enable the two APIs and add the two scopes to the consent screen; the client and redirect URI stay as they are.

`GOOGLE_TEST_ORIGIN` exists only for the test suites (it points every Google call at a fake Google) and is refused in production.

## Single sign-on (OpenID Connect)

Any provider that publishes an OpenID Connect discovery document works — Authentik, Keycloak, Pocket ID, Authelia, Zitadel, Dex. At the provider, create a client (Authentik: an OAuth2/OpenID provider and application; Keycloak: an OpenID Connect client with *Standard flow*; Pocket ID: an OIDC client) with:

- **Redirect URI**: `https://keep.example.com/api/auth/callback/oidc` (your `APP_URL` + `/api/auth/callback/oidc`).
- **Scopes**: `openid profile email` (OpenKeep needs the email; it keys accounts by it).
- Confidential with a secret, or public with PKCE — OpenKeep always sends PKCE.

Then set `OIDC_ISSUER` (the issuer URL; `/.well-known/openid-configuration` is appended) or `OIDC_DISCOVERY_URL` (the document itself), `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (leave it out for a public client) and `OIDC_BUTTON_LABEL` (the login page says "Continue with <label>", default `SSO`), and restart. A half-filled block stops the boot with a message naming the missing variable; a provider that is down at boot does not — OpenKeep retries its discovery document on the next sign-in, and until then the button answers "<label> can't be reached right now". ID tokens are checked against the provider's published keys.

What happens on a sign-in:

- **A new email** gets a new account, unless sign-ups are closed in the Administration panel (an OIDC first login is turned away like the form).
- **An email that already has an account** depends on `OIDC_ACCOUNT_LINKING`. `off` (the default) refuses the sign-in and the login page tells the person to use their password — OpenKeep never verifies an address itself, so the provider's word is the only evidence, and with open sign-up anyone could have registered someone else's address here first. `verified-email` joins the two when the provider marks the email verified (`email_verified`); choose it when you trust your provider and either signed the existing accounts up yourself or keep sign-up closed. It also applies to Google and GitHub sign-ins, which then join an existing account on the same verified email too.
- **Signing out** ends the OpenKeep session only; the session at the provider is left alone.

`DISABLE_PASSWORD_SIGNUP=true` removes the password sign-up form (the login page points newcomers at the provider instead); existing passwords keep signing in, and password reset keeps working. It applies to `ADMIN_EMAILS` addresses too: with the form closed, the owner's first sign-in goes through a provider.

## Passkeys and 2-Step Verification

Both are on for every account, with nothing to configure; each person turns them on in **Security** (account menu). Two things to know as the operator:

- **Passkeys are bound to the host in `APP_URL`** (the WebAuthn relying-party ID). Serve OpenKeep under a different hostname later and existing passkeys stop working there; people sign in with their password and add new ones. Browsers offer passkeys only on HTTPS or `localhost`.
- **Losing the authenticator app** is what the ten backup codes are for. An administrator who must let someone back in without them can delete that user's row in the `two_factor` table and set `"user".two_factor_enabled` to `false`; there is no panel switch for it, on purpose.

Second-factor codes are guessed against the 10/min/IP limit on `/api/auth`, five tries per sign-in, and an account lockout of 15 minutes after ten wrong codes in a row. Signing in with Google, GitHub, the OIDC provider or a passkey does not ask for the code: a passkey is already two factors in one, and an identity provider enforces its own.

## AI features

OpenKeep can use an AI provider you choose for four optional features: **search by meaning**, **label suggestions**, **Summarize note / Suggest a title**, and **Help me create a list** ("Built-in AI" in [FEATURES.md](FEATURES.md)). Nothing is configured by default, and with nothing configured there is no AI surface and no AI request. Configuring a provider changes nothing for anyone either: each account must turn on OpenKeep extras **and** tick Settings → AI features, which names the provider's host before it can be ticked.

| Variable | Meaning |
|---|---|
| `AI_BASE_URL` | An **OpenAI-compatible** endpoint, including the `/v1`: `http://ollama:11434/v1`, `https://api.openai.com/v1`, a vLLM or LM Studio server, … Serves the embedding model, and the chat model unless `AI_CHAT_PROVIDER=anthropic`. |
| `AI_API_KEY` | Bearer key for `AI_BASE_URL` (OpenAI and hosted servers; Ollama needs none). |
| `AI_EMBEDDING_MODEL` | Turns on search by meaning and label suggestions (`embeddinggemma`, `nomic-embed-text`, `text-embedding-3-small`, …). |
| `AI_CHAT_MODEL` | Turns on summaries, titles and drafted lists (`qwen3:4b`, `gpt-4.1-mini`, `claude-sonnet-5-5`, …). |
| `AI_CHAT_PROVIDER` | `openai` (default: OpenAI-compatible chat on `AI_BASE_URL`) or `anthropic` (Anthropic's Messages API, with `ANTHROPIC_API_KEY`; `ANTHROPIC_BASE_URL` overrides its address). Embeddings always use `AI_BASE_URL`. |
| `AI_EMBEDDING_QUERY_PREFIX`, `AI_EMBEDDING_DOCUMENT_PREFIX` | Text some embedding models want in front of a query and a document. `embeddinggemma`: `task: search result \| query: ` and `title: none \| text: `; `nomic-embed-text`: `search_query: ` and `search_document: `. Changing the document prefix needs a reindex (below). |
| `AI_TIMEOUT_SECONDS` | Deadline for one provider call, retries included (default `90`). A local model on a CPU may need more; a reasoning model thinks before it answers. |
| `AI_RATE_LIMIT_PER_MINUTE` | Interactive AI requests per account per minute (default `20`): summaries, lists, searches by meaning, suggestions. Background indexing is paced by its queue instead. |
| `AI_SEMANTIC_MIN_SCORE` | Cosine similarity a note needs to be found by meaning (default `0.25`, tuned on `embeddinggemma`). Models differ — `nomic-embed-text`, for one, scores unrelated text much higher and needs a higher floor; try a few searches on your own notes. Too low and every search returns the board; too high and nothing is found by meaning. |
| `AI_LABEL_MIN_SCORE` | Similarity a label needs before it is suggested (default `0.45`). A wrong chip costs attention, so it sits higher. |
| `AI_INDEX_DELAY_SECONDS` | Quiet period after an edit before the note is re-embedded (default `30`): a burst of typing costs one embedding call. |

The configuration is checked at boot: a model without an endpoint, a key without a URL, or `anthropic` without its key stops the server with a message saying which. The provider itself is not contacted at boot — a provider that is down only makes the AI features answer "isn't answering right now", and everything else keeps working.

**Examples** (in the `.env` next to `compose.yml`; the compose files pass these through):

```sh
# Ollama on the Docker host, everything local (pull the models first:
#   ollama pull embeddinggemma && ollama pull qwen3:4b)
AI_BASE_URL=http://host.docker.internal:11434/v1   # add extra_hosts: ["host.docker.internal:host-gateway"] on Linux
AI_EMBEDDING_MODEL=embeddinggemma
AI_EMBEDDING_QUERY_PREFIX="task: search result | query: "
AI_EMBEDDING_DOCUMENT_PREFIX="title: none | text: "
AI_CHAT_MODEL=qwen3:4b
AI_TIMEOUT_SECONDS=180

# OpenAI
AI_BASE_URL=https://api.openai.com/v1
AI_API_KEY=sk-…
AI_EMBEDDING_MODEL=text-embedding-3-small
AI_CHAT_MODEL=gpt-4.1-mini

# Claude for chat, Ollama for embeddings
AI_CHAT_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-…
AI_CHAT_MODEL=claude-sonnet-5-5
AI_BASE_URL=http://host.docker.internal:11434/v1
AI_EMBEDDING_MODEL=embeddinggemma
```

The server reaches the provider from inside the container: `localhost` there is the container itself, so point at the host (`host.docker.internal`), at a service on the same compose network (`http://ollama:11434/v1`), or at a public URL. The server logs `AI provider configured` with the hosts at boot, and one line per provider call (host, path, status, duration — never the text).

**What is sent, and when.** Only for accounts that opted in, and never a protected note (one any member has protected), whoever's request it is:

- *Embeddings*: the title, body and list items of each note **the account owns**, plus the words read from its pictures and recordings when OCR or transcription is on (capped at 6,000 characters in all), after an edit and by a sweep every 10 minutes that also catches imports and model changes. A shared note is embedded when its owner opted in, and then found by every member who opted in. Unchanged text is never re-sent (a content hash is kept), and the search query itself is embedded per search.
- *Chat*: only the one note being summarized or titled (capped at 12,000 characters), or the sentence typed into "Help me create a list".
- Nothing else — no telemetry, no account data, no other notes. Turning the opt-in off deletes the vectors of the account's notes at once; deleting a note deletes its vector.

**Storage.** Vectors live in Postgres in a plain `bytea` column (`note_embeddings`), not in a pgvector column: the stock `postgres:18` image has no such extension and migrations run at every boot, so a hard dependency would break installs. Similarity is computed by the server over the requester's own notes, which is fast at personal scale (thousands of notes); an instance with far larger accounts could move to pgvector later without changing the API.

**Reindexing.** The sweep keeps the vectors current by itself; to do it now — after changing `AI_EMBEDDING_MODEL` or a prefix, or to backfill a large import — run:

```sh
docker compose exec app node dist/ai-reindex.js            # everything stale or missing
docker compose exec app node dist/ai-reindex.js --force    # drop every vector and embed again
docker compose exec app node dist/ai-reindex.js --user you@example.com
# from a checkout: pnpm --filter @openkeep/server ai:reindex [--force] [--user …]
```

**Cost and latency.** Every call has the `AI_TIMEOUT_SECONDS` deadline and up to two retries with backoff on 429/5xx (honouring `Retry-After` while it fits the deadline); a refused key or an unknown model is not retried and is logged as a configuration problem. Closing the review dialog cancels the request upstream. Per-account rate limiting caps the interactive cost; embedding calls happen once per note change. A paid provider bills you, not OpenKeep: start with the cheapest models listed above.

## MCP / AI clients

The MCP endpoint ships in the same container — nothing extra to deploy or configure: `https://keep.example.com/api/mcp`, authenticated with personal access tokens created in Settings → API tokens, or over OAuth 2.1 by hosted assistants (claude.ai, ChatGPT). No new environment variables; the OAuth server is on whenever `APP_URL` is HTTPS (or `localhost`), and off on a plain-HTTP LAN address, where tokens still work. The optional stdio server (`packages/mcp`) runs on the *client's* machine and only needs `OPENKEEP_URL` + `OPENKEEP_TOKEN` there. See [MCP.md](MCP.md).

### Upgrading to Better Auth 1.7

The release that moved OpenKeep to Better Auth 1.7 replaced the OAuth server behind the hosted-assistant connectors (`better-auth/plugins/mcp` → `@better-auth/mcp`). Nothing to do by hand: migrations `0026` and `0027` run at boot, create the new tables and copy into them every registered client, every given consent, and every access and refresh token still live at that moment. Connected assistants keep working without signing in again, including on the old `/api/auth/mcp/*` endpoint paths they cached.

- Tokens are now stored as SHA-256 digests instead of in the clear; the copy hashes them in SQL.
- A refresh token 1.6 would not have honored (granted without `offline_access`) is not copied, and expired tokens are not either. A client holding one signs in again once, exactly as it would have on 1.6.
- The 1.6 tables (`oauth_application`, `oauth_access_token`, `oauth_consent`) are left in place and no longer read, so rolling back to the previous image finds them as they were. Grants made after the upgrade exist only in the new tables; a rollback loses those, and the affected assistants reconnect.

## Operations

- **Migrations** run automatically at boot (also: `pnpm db:migrate`).
- **Health**: `GET /api/healthz` (process) and `GET /api/readyz` (DB). The container healthcheck lives in the Docker image (`HEALTHCHECK` → `/api/healthz`), so `docker compose up --wait` and orchestrators gate on it; point external monitoring at `/api/readyz` for DB-aware readiness.
- **Jobs** (in-process pg-boss): reminder firing (per-minute), trash purge (hourly), storage cleanup (daily), link-preview fetches, imports/exports, and the scheduled backup when `BACKUP_CRON` is set.
- **Backups**: `pg_dump` the database + snapshot the `openkeep-storage` volume (attachments, pending exports) — or, with `STORAGE_DRIVER=s3`, back up the bucket (versioning or replication on the bucket side) instead of the attachment folders. Restore both, start the app. That pair is the *complete* backup; the scheduled export archives below are a convenience on top of it, not a replacement.
- **Logs**: structured JSON on stdout (pino). Note content never appears above debug level. Cookies, the `Authorization` header and the secret query values on `/api/auth/*` (an OAuth or OIDC callback's `code` and `state`, tokens, a provider's `error_description`) are written as `[redacted]`. For crash reports to an error tracker, see "Error reporting".
- **Calendar feeds** (per user, opt-in): Settings → Calendar feed mints `/api/calendar/<token>.ics`. The route has no session — the token in the path is the credential, stored in plaintext so the URL keeps working in the calendar app it was pasted into. It exposes reminder titles and note body snippets to whoever holds the link — except for a protected note, whose event keeps its time and link but reads "Protected note" with no description — and only for notes the account still belongs to; rotating or turning it off revokes every subscription at once.
- **Metrics** (opt-in): `METRICS_ENABLED=true` serves the Prometheus text format at `GET /metrics` — HTTP requests and latency by route *template*, pg-boss runs and duration by queue, open WebSocket connections, plus the standard `process_*`/`nodejs_*` gauges. Left off, the route does not exist (404). It carries no note content, but it does describe the instance: set `METRICS_TOKEN` (≥16 chars) to require `Authorization: Bearer <token>`, or keep the path off your public listener. The endpoint sits at the root, not under `/api` — no session, no PAT, not in the OpenAPI spec.

### Error reporting (opt-in)

Set `ERROR_REPORTING_DSN` to a Sentry-compatible DSN — `https://<public key>@<host>/<project id>`, from a self-hosted [GlitchTip](https://glitchtip.com) or Sentry — and the instance reports: unhandled server errors (HTTP 5xx), failed background jobs (except webhook deliveries, which fail whenever a receiver is down), a crash of the process, and errors caught in the browsers of accounts that have OpenKeep extras on and have not opted out. **Unset (the default), nothing is sent anywhere, the browser never reports, and `POST /api/client-errors` answers 404.** A DSN that cannot work (no key, no project id) stops the boot with a readable message.

What a report holds: the error's class, its message, the stack (file paths from `src/`, `dist/` or `node_modules/` onward, never your home directory), the HTTP method and the **route template** (`/api/notes/:id`, never the real URL), the status, the release (`openkeep@<version>`) and the environment. It never holds a request body, query string, header, cookie, token, user id, IP address or breadcrumb. Messages are scrubbed of email addresses, ids, tokens, credentials-looking pairs and quoted prose, and the SQL and parameters an ORM prints for a failed query are dropped. That scrubbing is best effort — a library can still put a note's words in a message in some form no pattern recognises — so treat the endpoint as you treat your logs: keep it on infrastructure you trust.

- **Browsers** send to the instance (`/api/client-errors`), which scrubs again and forwards; the endpoint's address is never given to a visitor and the app's CSP needs no change. Only accounts with OpenKeep extras on send browser reports; there, with reporting configured, Settings shows an **Error reports** switch: an account can opt out, and the server honours it as well as the browser.
- **The endpoint being down never breaks the app.** Sends have a 5 s timeout, at most 30 events a minute are sent (identical errors once a minute), and an unreachable endpoint is logged as a warning at most every five minutes. Look for “error reporting endpoint unreachable” in the app’s log.
- The DSN is operator configuration, so it may point at a private address (GlitchTip on your LAN) — the SSRF guard that protects link previews and webhooks does not apply to it.
- To test it: `ERROR_REPORTING_DSN=http://k@localhost:8000/1` with any server that accepts `POST /api/1/envelope/` shows the payloads.

## Sending email

With `SMTP_URL` set (`smtp://user:pass@smtp.example.com:587`, or `smtps://…:465`), the instance sends two kinds of mail, both from the address in `SMTP_FROM` (`OpenKeep <keep@example.com>` or a bare address):

- **Password resets**, when someone asks for one on the sign-in page.
- **"Note shared with you"** to each person a note is shared with, as Keep does (MATRIX SHARE-04). It comes from "*owner's name* (via OpenKeep)" at the `SMTP_FROM` address — the "via" in the owner's language ("pelo" in Portuguese) — with the owner as Reply-To. The subject is "Note shared with you", followed by `: "<title>"` when the note has one; the message says "*name* (*address*) shared a note with you.", shows the note's title (or, untitled, its first line; nothing when the owner has protected the note) and an "Open in OpenKeep" button linking to `APP_URL/#NOTE/<id>`, under the instance's icon (`APP_URL/pwa-192.png`). Everything but the "via" is written in the language the recipient's browser last used (English, Portuguese or Spanish; English until they have signed in once). Sending runs in the background as a pg-boss job (`share-email`), retried with backoff for about a day when the relay is down, so a slow or failing relay never slows or fails the share itself; the job re-reads the note when it runs, so someone removed again before it ran gets nothing. One message per person per note, however often the request is retried.

Every wait on the relay has a ceiling: `SMTP_CONNECT_TIMEOUT_SECONDS` (default `10`) covers opening the connection, DNS, the greeting and STARTTLS; `SMTP_TIMEOUT_SECONDS` (default `30`) covers each answer after that. Without `SMTP_URL`, nothing is queued and nothing is sent; sharing works exactly the same, and the person finds the note on their board.

## Receiving email (create a note by email)

An account with **OpenKeep extras** on can turn on a secret address, `notes+<token>@<your domain>`, in the account menu → **Email to note**. Mail sent to it becomes a note: the subject is the title, the text is the body, attached photos become note images. The receiver is instance configuration and **off by default**: nothing listens and nothing answers until you set `INBOUND_EMAIL_DOMAIN` and at least one adapter. Without it the account-menu entry does not appear.

Two adapters feed the same ingestion service; use one or both.

| | Built-in SMTP listener | HTTP adapter |
|---|---|---|
| Switch | `INBOUND_SMTP_ENABLED=true` | `INBOUND_EMAIL_HTTP_SECRET=<32+ chars>` |
| For | Your MX points straight at this host | A mail provider, a Cloudflare Email Worker, Postfix or any relay that forwards mail |
| Port | `INBOUND_SMTP_HOST`:`INBOUND_SMTP_PORT` (default `0.0.0.0:2525`) | the normal HTTP port, `POST /api/inbound/email` |

### DNS and ports

1. Pick a mail domain (a subdomain such as `notes.example.com` keeps it away from your real mailboxes) and set `INBOUND_EMAIL_DOMAIN` to it.
2. Publish an **MX record** for it pointing at a host name that resolves to the machine receiving mail, e.g. `notes.example.com. MX 10 mail.example.com.` plus an `A`/`AAAA` record for `mail.example.com`.
3. Mail servers deliver to **port 25**, and nothing else. The container listens on 2525 because binding below 1024 needs privileges it does not have, so map it: `ports: ['25:2525']` in Compose (or `iptables`/`nftables` redirect 25→2525 for the native install). Check that your provider allows inbound port 25 — many residential and some cloud networks block it; the HTTP adapter behind a relay is the way around that.
4. **Reverse proxies do not carry this traffic.** Caddy, nginx (HTTP) and Traefik's web entrypoints speak HTTP; SMTP needs its own TCP listener. Either publish the SMTP port directly, or use a TCP/stream proxy (nginx `stream`, HAProxy `mode tcp`, Traefik TCP routers) — and then the listener sees the proxy as the client, so per-client information in the logs is the proxy's.

### The HTTP adapter

For a relay or provider that cannot speak SMTP to this host (or that you would rather not expose port 25 for), have it `POST` the **raw message** to `https://keep.example.com/api/inbound/email`:

```
POST /api/inbound/email
Authorization: Bearer <INBOUND_EMAIL_HTTP_SECRET>
Content-Type: message/rfc822
X-Envelope-To: notes+<token>@notes.example.com

<the RFC 822 message, headers and body, exactly as received>
```

`X-Envelope-To` (repeatable or comma-separated) names the recipient; without it the `Delivered-To`, `X-Original-To`, `To` and `Cc` headers are searched. The secret is checked **before** the body is read. Answers: `201 {status:"created", noteIds}`; `200 {status:"duplicate"}` for a Message-ID already handled (a retry is always safe); `403` sender not allowed or not authenticated, `404` unknown/switched-off address (or an instance with no secret configured), `413` too large or storage quota full, `422` nothing to keep, `400` unparseable, `415` wrong content type, and `503` for a failure that can heal — a relay should retry the `503` (and `429`) and treat the other `4xx` as final. Rate limited to 300 requests/minute per client IP.

### What gets saved

- **Title** ← `Subject`. **Body** ← the `text/plain` part when there is one (signatures after a `-- ` line are dropped; quoted replies are kept), otherwise the HTML part run through the note sanitizer (the same allowlist as the editor: no scripts, styles, images or tracking; links limited to `http`, `https` and `mailto`). A body longer than a note may hold is truncated rather than refused.
- **Images**: `jpeg`, `png`, `gif` and `webp` attachments become note images (the usual re-encode and thumbnail), up to 25 per note and **within the account's storage quota** — an image that cannot be decoded is skipped and the note is still created. Images embedded in HTML mail (`cid:` logos, signature banners) and every other attachment type are left out.
- A message with no subject, no text and no image is refused. If the account's quota cannot take the photos, the **whole message is refused** (`552`) so the sender hears about it instead of losing them silently.
- The note is created through the normal path: owner membership, a realtime `note.added` event (it appears on open boards without a reload) and the `note.created` webhook.
- **Duplicates**: the `Message-ID` (hashed, per account) is claimed in the same transaction as the note, so a retried delivery — even two racing ones — never makes a second note, and one retried *after you deleted the note* does not bring it back. A message without a `Message-ID` is keyed on its bytes. Records are forgotten after 30 days by the daily cleanup job.

### Who may write: the allowed senders

Each account keeps a list of allowed `From` addresses, seeded with its own email the first time the address is turned on, editable in the dialog (up to 10). A message is accepted only if **every** address in its `From` header is on the list; an unknown or switched-off address is refused with `550` at `RCPT TO`, before any data is sent. Refusals are logged with the reason, the adapter and the size — never the subject, sender or body.

**`From` can be forged.** Anyone who knows the secret address can claim any sender, and the SMTP envelope sender is no better. What stops that is (1) the address being secret and rotatable (130 bits of entropy, rotate it from the dialog if it leaks) and (2) a trusted upstream. If you receive through a relay that checks SPF/DKIM/DMARC and stamps an `Authentication-Results` header, set `INBOUND_EMAIL_TRUSTED_RELAY` to that relay's authserv-id: from then on only messages whose **topmost** `Authentication-Results` header carries that id and `dmarc=pass` are accepted (SPF or DKIM passing for an unrelated domain proves nothing about `From`, so only DMARC counts). Only set it when the relay is the sole way mail reaches OpenKeep — a listener open to the internet would let senders write that header themselves. The built-in SMTP listener performs **no** SPF/DKIM/DMARC checks of its own.

### Security notes

- The SMTP listener is not a relay and cannot become one: `AUTH` is disabled and every `RCPT TO` other than a live `notes+<token>@<domain>` is refused. Limits: `INBOUND_EMAIL_MAX_SIZE_MB` (default 15; base64 makes an attachment a third bigger on the wire), 5 recipients per message, 50 simultaneous connections, a 60 s idle timeout.
- **STARTTLS is only offered with your own certificate** (`INBOUND_SMTP_TLS_KEY_FILE` + `INBOUND_SMTP_TLS_CERT_FILE`, both or neither, PEM, a certificate for the MX host name). The SMTP library ships a built-in certificate whose private key is public; OpenKeep never uses it. Without files, mail arrives in clear text, which is what unencrypted-tolerant MX delivery does anyway; most senders upgrade opportunistically when STARTTLS is advertised.
- The address is stored in clear text in `user_settings` (it has to stay copyable) and never appears in the settings document or the logs. Management routes are session-only, so a personal access token or the MCP server cannot read or rotate it.
- A leaked address plus a guessed allowed sender can add notes to that account until rotated. The note limits, the sanitizer and the storage quota still apply; there is no per-account rate limit, so firewall the SMTP port to your relay when you have one.

## Reading pictures and recordings (OCR and transcription)

Both engines are instance configuration, and both run where you put them: no picture or recording is sent anywhere unless you name the place.

**OCR (Keep's "Grab image text", search inside pictures).** OpenKeep runs the [Tesseract](https://tesseract-ocr.github.io/) command-line program on the server, one picture at a time, in the background after each upload (imports, email and pictures from before OCR was on are picked up by a per-minute pass, 30 at a time).

- **Docker:** the image ships Tesseract 5 with the English, Portuguese and Spanish packs and sets `OCR_ENGINE=tesseract`. Set `OCR_ENGINE=off` to turn it off. Another language: build `FROM` the image, `USER root`, `RUN apk add --no-cache tesseract-ocr-data-<code>` (e.g. `deu`, `fra`), `USER openkeep`, and add the code to `OCR_LANGUAGES`.
- **Native install:** `apt install tesseract-ocr tesseract-ocr-por tesseract-ocr-spa` (Debian/Ubuntu; `dnf install tesseract tesseract-langpack-por tesseract-langpack-spa` on Fedora), then `OCR_ENGINE=tesseract`. `OCR_TESSERACT_PATH` points at a binary off the `PATH`; `OCR_TESSDATA_DIR` at a folder of `.traineddata` packs you downloaded yourself (from `tesseract-ocr/tessdata_fast`).
- `OCR_LANGUAGES` (default `por+eng`) is `+`-joined and ordered: the first pack is the primary model. Portuguese first keeps `ã`, `ç` and `õ` that the English model flattens to `a`, `c`, `o`. The image also ships `spa`: `por+eng+spa` reads `ñ` but, on the image's packs, turned "maçã" into "macá", so Spanish is opt-in (`spa+eng` for a Spanish-first instance; DECISIONS #51). Packs that are not installed are dropped with a warning at boot; if none is left, or the binary does not run, the server logs an error and starts **without** OCR.
- Without OCR, the "Grab image text" item is not offered at all (a self-hosted instance should not show a control that cannot work), and pictures are not searched by their words.
- Cost: one CPU thread per picture (`OMP_THREAD_LIMIT=1`), typically 0.5–3 s; `OCR_TIMEOUT_SECONDS` (default 60) abandons a run. A failed read is marked on the picture; "Grab image text" tries it again.

**Audio transcription** *(an OpenKeep extra)*. Set `TRANSCRIBE_URL` to the full URL of an OpenAI-compatible `POST …/audio/transcriptions` endpoint. OpenKeep sends the recording as multipart `file` (named `recording.<ext>`, so the server picks the decoder), `model` (`TRANSCRIBE_MODEL`, default `whisper-1`; whisper.cpp ignores it), `response_format=json` and, if set, `language` (`TRANSCRIBE_LANGUAGE`, an ISO-639-1 code — set it when you know the language: auto-detection on short memos guesses wrong), and reads `{"text": …}`. `TRANSCRIBE_API_KEY` is sent as a Bearer token when the endpoint wants one; `TRANSCRIBE_TIMEOUT_SECONDS` (default 300) bounds each call. Recordings are never re-encoded by OpenKeep: browsers record WebM/Opus (Chrome), Ogg/Opus (Firefox) or MP4/AAC (Safari), so the engine must read those.

The recommended self-hosted engine is [whisper.cpp](https://github.com/ggml-org/whisper.cpp)'s server, which needs no GPU:

```sh
# build: cmake -B build && cmake --build build -j --target whisper-server
# model: ./models/download-ggml-model.sh small   (base is faster, small is far better on non-English)
./build/bin/whisper-server -m models/ggml-small.bin --host 0.0.0.0 --port 8080 \
  --inference-path /v1/audio/transcriptions --convert -l auto
```

```env
TRANSCRIBE_URL=http://whisper:8080/v1/audio/transcriptions
TRANSCRIBE_LANGUAGE=pt   # optional
```

`--convert` makes it decode WebM/Ogg/MP4 through `ffmpeg` (which must be on that machine); without it, whisper.cpp only reads WAV, MP3 and FLAC and browser recordings fail. `--inference-path` gives it the OpenAI path (its default `/inference` also works: put that path in `TRANSCRIBE_URL`). faster-whisper-server, LocalAI or a hosted API work the same way — a hosted API means the recordings leave your server, which is your call to make. A local binary as engine is not supported: one long-running server keeps the model in memory and the API free of an audio stack. Transcripts show under the player only for accounts with OpenKeep extras on, but are searched for everyone; a failure is marked on the recording and can be retried from there.

## Administration

`ADMIN_EMAILS=you@example.com,ops@example.com` puts an **Administration** entry in the gear menu for those accounts (matched case-insensitively). An account that already existed when you upgraded to this release keeps it as before; an account created after that needs its address **proven**. Unset, nobody has it and every `/api/admin/*` route answers 403 — there is no way to grant it from inside the app, which is the point: the operator of the deploy is whoever edits the env, and no request can promote anyone. Restart to change the list. The panel is session-only, so a personal access token (and therefore the MCP server) can never reach it.

Why: OpenKeep never mails a link, so typing a listed address into the sign-up form proves nothing, and whoever registered a listed address first — a second admin who has not signed up yet, say — would own the panel. That window only ever existed before the real admin registered, so accounts that predate the upgrade are grandfathered (the migration records the moment it ran; on a fresh install that is before any account, so nobody is). For an address registered after it, proven means the account's `email_verified` is set, and two things set it:

- **Signing in through Google, GitHub or your OIDC provider** with an address the provider marks verified: nothing else to do.
- **A password account:** run this once from the server's shell; it counts on the next request. It asks for the account's own password, so a stranger's account that took the address first cannot be the one you promote:

  ```sh
  docker compose exec -T app node dist/admin-verify-email.js --email you@example.com <<< 'the-account-password'
  # from a checkout: pnpm --filter @openkeep/server admin:verify-email --email you@example.com
  ```

The server logs a warning at boot for every listed address whose account is neither proven nor grandfathered. If somebody else registered one of your addresses first, delete that account from the panel (an unproven account is not protected) and create yours.

It shows what the instance holds — accounts, notes, attachments, disk used, and the same broken down per account — plus:

- **Allow new accounts.** Off closes sign-up for everyone: the login page stops offering the form and the API refuses account creation at the one place a user is born, so an OAuth first-login is turned away exactly like the sign-up form. Existing accounts keep signing in normally. A new account for an address listed in `ADMIN_EMAILS` can still be created while closed when a provider (Google, GitHub, OIDC) vouches for it; a listed address typed into the form is turned away like any other, so on a password-only instance create your own account before closing the door (or reopen it with `UPDATE instance_settings SET signup_enabled = true`).
- **Delete an account.** Past the trash and past undo: the notes that account owns are destroyed with their attachment files and its scheduled backup archives, and its labels, reminders, tokens, settings and sessions go with the row. Notes owned by *other* people are untouched — the deleted account simply stops being a collaborator on them. The dialog asks for the address to be typed, and an admin account (listed in `ADMIN_EMAILS` and proven or grandfathered) is refused (remove it from the env first). One caveat: sessions are cached in a signed cookie for five minutes, so a browser that was open when the account was deleted keeps a live session until it lapses — pointed at an account with nothing left in it.

Disk usage is attachment bytes only (what the storage volume holds), not the database.

## Storage quota per account

`USER_STORAGE_QUOTA_MB=2048` caps the attachment bytes one account may own — images, audio, drawings and arbitrary files, the trash included, because those files are still on the volume until the purge takes them. Unset, there is no ceiling, which is the right answer for a single-user instance.

The cap is charged to the **owner of the note**, not to whoever is uploading: a collaborator's photo on your note lands on your allowance, the same rule the admin panel already uses to attribute bytes to an account. Every path that writes new bytes answers to it — the four upload routes, re-saving a drawing (which pays only the difference), "Make a copy" and merging notes (duplicated bytes are new bytes). An upload past the line is refused with `413 storage_quota_exceeded` and a message that says to delete attachments or empty the trash; a Takeout/markdown import skips the media it cannot fit and still imports the notes.

Settings shows each person their usage against the ceiling, so the number is visible before it is hit, and the admin panel prints the limit next to the per-account figures. Admins are not exempt. Lowering the value on a live instance does not delete anything: accounts already above it simply cannot add more, and the panel flags them.

## Attachment storage on S3 / MinIO

By default attachments (images, thumbnails, audio, drawings, files) live on the storage volume. Set `STORAGE_DRIVER=s3` to keep them in an S3-compatible bucket instead — AWS S3, MinIO, Garage, Cloudflare R2, Backblaze B2 and the like — which is what you want on ephemeral containers (nothing on the container to lose) or when you would rather back up a bucket than a volume. Nothing else changes: the bucket is **private** and bytes still leave only through the API, after the same authorization as before (note membership, or a share token), so no pre-signed or public bucket URL is ever produced, and the browser caches responses exactly as it did (`private, immutable`, with the `?v=` cache-bust on re-saved drawings).

| Variable | Meaning |
|---|---|
| `STORAGE_DRIVER` | `disk` (default) or `s3`. |
| `S3_BUCKET` | Required for `s3`. The bucket must already exist; the server checks it at boot and **refuses to start** if it is missing or the credentials are wrong. |
| `S3_ENDPOINT` | Your S3-compatible server, e.g. `http://minio:9000`. Unset = AWS S3 itself. |
| `S3_REGION` | Default `us-east-1` (MinIO and most compatible servers accept any value). |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Static credentials, set together. Unset = the AWS default chain (instance/task role, `AWS_PROFILE`, …). |
| `S3_FORCE_PATH_STYLE` | `true` puts the bucket in the path (`http://host/bucket/key`), which MinIO and self-hosted servers need. Defaults to `true` when `S3_ENDPOINT` is set and `false` otherwise. |
| `S3_KEY_PREFIX` | Optional folder inside the bucket (`openkeep/`), so one bucket can serve several instances. |
| `BACKUP_TARGET` | `dir` (default) or `bucket`: where the scheduled backup archives go (see below). |

Objects are named `<S3_KEY_PREFIX>attachments/<uuid>.<ext>` and `<S3_KEY_PREFIX>thumbs/<uuid>.webp`, with `backups/<userId>/…` when backups go to the bucket. The credentials need only `s3:ListBucket`, `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on that bucket (plus `s3:AbortMultipartUpload` and `s3:ListBucketMultipartUploads` for large files). Requests have connect and idle timeouts (10 s and 60 s) like every other connection the server opens, and an `s3` boot with an unreachable bucket stops with a message naming the bucket and endpoint.

**What stays on the local disk.** `STORAGE_DIR` is still used, as scratch space: the zip of an import is uploaded there and read with random access, and an export zip is built there until it is downloaded (a day at most). These are temporary, so a container that loses them loses nothing durable; an import interrupted by a restart is simply retried by the user.

**Large files.** Downloads are streamed from the bucket to the browser and never held in memory; large writes (copies aside, which the bucket does itself) are multipart streams. The four upload routes still read the uploaded file into memory before storing it, on either driver, because the byte-signature check and the image re-encode need the whole file; they are capped at 10 MB (images), 20 MB (audio) and 25 MB (files).

**Quota, deletion and cleanup** work as before: quota counts the `size` of the attachment rows, deleting an attachment, a note, the trash or an account deletes both of its objects, and the daily `cleanup-storage` job lists the bucket and deletes objects no row references once they are older than 24 hours. A "Make a copy" of a note is a server-side copy inside the bucket.

### Trying it with MinIO

```yaml
services:
  minio:
    image: cgr.dev/chainguard/minio:latest   # see "MinIO images" below
    command: server /data
    environment:
      MINIO_ROOT_USER: openkeep
      MINIO_ROOT_PASSWORD: change-me-please
    volumes: [minio-data:/data]
```

Create the bucket once (`mc mb local/openkeep`, or the MinIO console), then give OpenKeep `STORAGE_DRIVER=s3`, `S3_ENDPOINT=http://minio:9000`, `S3_BUCKET=openkeep` and the two keys. For production create a dedicated access key restricted to the bucket instead of the root user.

**MinIO images.** MinIO stopped publishing its official images (`minio/minio` on Docker Hub and `quay.io/minio/minio` no longer pull), so OpenKeep neither depends on a particular MinIO nor ships one. The tests and the examples here use `cgr.dev/chainguard/minio:latest`, Chainguard's anonymous-pull build of MinIO from the upstream source (verified 2026-12-19: `RELEASE.2026-12-14T00-10-59Z`). Any other S3-compatible server works; `latest` moves, so pin the digest for a real deployment, or build MinIO from source (`go install github.com/minio/minio@latest` in a `golang` container) if you want full control.

### Moving existing attachments between the disk and the bucket

`storage:migrate` copies every attachment and thumbnail from one driver to the other. It never modifies or deletes the source, skips what is already at the destination, and **reads each object back from the destination and compares its SHA-256** before counting it as copied. Both drivers are configured from the environment as usual (`STORAGE_DIR` for the disk, `S3_*` for the bucket); the one you are leaving does not need to be the active one.

```bash
# Docker image
docker compose exec openkeep node dist/storage-migrate.js --from disk --to s3 --dry-run
docker compose exec openkeep node dist/storage-migrate.js --from disk --to s3
# From a checkout
pnpm --filter @openkeep/server storage:migrate --from disk --to s3 --dry-run
```

Flags: `--dry-run` (report only, write nothing), `--verify` (also hash objects that are already at the destination instead of trusting their size) and `--concurrency N` (default 4). Exit code `0` means everything is there, `1` means some objects failed or the run was interrupted (the failures are listed), `2` is a usage error.

**Switching with no gap, in this order:**

1. Set the `S3_*` variables but leave `STORAGE_DRIVER=disk`. Run `storage:migrate --from disk --to s3` while the app keeps serving (new uploads still go to the disk).
2. Stop the app. Run the same command again: it only copies what arrived since, so it is quick.
3. Set `STORAGE_DRIVER=s3` and start the app. The disk copy is untouched, so this is also your rollback: set `STORAGE_DRIVER=disk` again.
4. Once you are satisfied, delete the old `attachments/` and `thumbs/` folders yourself; nothing deletes them for you.

**Recovery.**
- *The run was interrupted* (crash, ^C, lost connection, `kill -9`): run it again. Writes are atomic on both drivers — an object is complete or absent, never half there — so the next run skips the finished objects and copies the rest. A multipart upload that was cut off is aborted by the client, and any leftover is invisible to S3 reads; add a bucket lifecycle rule that aborts incomplete multipart uploads after a day if you want the space back.
- *Some objects failed* (listed with the reason): fix the cause (permissions, a full bucket) and run again; only those are retried. An object whose read-back does not match is deleted from the destination and reported, never left behind.
- *Rolling back after the switch*: if the app already wrote to the bucket, stop it and run `--from s3 --to disk` before setting `STORAGE_DRIVER=disk`, so the newer files come back.
- *Objects with no row* (orphans of old crashes) are copied too and are removed later by the daily cleanup once they are a day old at the destination.
- *Lost the bucket* with no bucket-side backup: the database rows survive but their files do not; attachments then answer 404 until restored. Restore the bucket from your backup, or copy the objects back from the disk copy with `--from disk --to s3`.

### Backups to the bucket

`BACKUP_TARGET=bucket` (needs `STORAGE_DRIVER=s3`) writes the scheduled per-account archives to `<prefix>backups/<userId>/openkeep-<UTC timestamp>.zip` instead of `BACKUP_DIR`, with the same keep-the-newest-`BACKUP_KEEP` rotation. Each archive is built on the scratch disk and uploaded as a stream. This is a convenience copy in the same bucket as the attachments, so it does not protect you from losing the bucket: replicate the bucket, or keep `pg_dump` elsewhere.

### Running the S3 tests

The S3 integration tests (`storage-drivers`, `attachments-s3`, `storage-migrate`) start their own MinIO through Testcontainers, so they run in `pnpm test` and in CI with Docker available. Environment overrides: `OPENKEEP_TEST_S3_IMAGE` (another image that speaks MinIO's `server /data`), or `OPENKEEP_TEST_S3_ENDPOINT` with `OPENKEEP_TEST_S3_ACCESS_KEY` / `OPENKEEP_TEST_S3_SECRET_KEY` to use a server that is already running. `OPENKEEP_TEST_STORAGE=s3 pnpm test` runs the **entire** integration suite on the S3 driver (one shared bucket, one folder per test app); the one test that back-dates files on the disk (`reconciles disk vs rows`) is disk-specific and fails there by design.

## Outgoing webhooks

Each account can point up to five endpoints at its own notes from **Settings → Webhooks** — no environment variable is needed to turn the feature on. An endpoint subscribes to any of seven events (`note.created`, `note.updated`, `note.state_changed`, `note.trashed`, `note.restored`, `note.deleted`, `reminder.fired`) and receives a JSON POST:

```json
{
  "deliveryId": "0d0e…", "event": "note.created",
  "occurredAt": "2026-08-01T12:00:00.000Z",
  "noteId": "018f…", "note": { "id": "018f…", "title": "Buy milk", "…": "…" }
}
```

`note` is the note as `GET /api/notes/:id` would return it *to the account that owns the webhook*, read at delivery time — labels, reminder and pin are that person's — so an automation never has to call back. It is `null` when the note is already gone, which is the ordinary case for `note.deleted`.

**Verifying a delivery.** Every request carries `X-OpenKeep-Event`, `X-OpenKeep-Delivery`, `X-OpenKeep-Timestamp` (Unix seconds) and:

```
X-OpenKeep-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>" keyed with the secret>
```

The secret is shown in the dialog (and rotatable there — rotating invalidates nothing but your receiver's configuration). Sign the timestamp with the body, not the body alone, and reject a timestamp older than a few minutes: that is what stops a recorded delivery from being replayed at you.

**Delivery semantics.** Deliveries are queued, not sent inside the request: five attempts with exponential backoff (10 s → capped at 1 h), so a receiver that is down for a minute does not cost the event. Anything outside `2xx` is a failure; redirects are not followed (a `30x` is a misconfigured endpoint) and the response body is never read. The last attempt's status is shown next to the endpoint, and **Send test** delivers a `webhook.test` event inline so you see the receiver's status code immediately. An endpoint that stays broken keeps retrying rather than switching itself off — losing events silently is worse than a noisy log. `note.updated` fires once per saved edit, which the editor's autosave already coalesces; expect one per pause in typing, not one per keystroke.

`WEBHOOK_ALLOW_PRIVATE_TARGETS=true` is needed if your endpoints live on the LAN (`http://homeassistant.local:8123`, a container on the same network, anything on loopback). Left off, deliveries go through the same SSRF guard as link previews — DNS resolved up front, connection pinned to the validated address, every private/loopback/link-local/metadata range refused — because on a multi-user instance any account could otherwise aim an endpoint at your internal services. Endpoints are still *stored* either way; only the delivery is guarded, so flipping the variable does not make anyone re-add their hooks. Management is session-only, so a personal access token — and therefore the MCP server — can never create or read one.

## Scheduled backups and restoring

`BACKUP_CRON` (five-field cron, e.g. `0 4 * * *`) turns on a pg-boss job that writes **one export archive per account** to `BACKUP_DIR/<userId>/openkeep-<UTC timestamp>.zip` and keeps the newest `BACKUP_KEEP` (default `7`) per account, deleting older ones. Unset, the job is not registered at all. Each archive is byte-for-byte what that user gets from Settings → Export — `notes.json`, `labels.json`, `settings.json`, a `markdown/` copy of every note (front matter included) and `attachments/`. Archives are written to `.part` and renamed on success, so a crash mid-run never leaves a truncated file that looks like a backup, and a failing account does not rotate its good archives away. Deleting an account from the admin panel deletes its archives too, and every run removes the archives of accounts that no longer exist (only files named like a backup; anything else in the folder is left alone).

With `STORAGE_DRIVER=s3` and `BACKUP_TARGET=bucket` the archives go to the bucket instead (see "Attachment storage on S3 / MinIO"). Otherwise point `BACKUP_DIR` at a mounted volume — inside the container the rootfs is read-only, so it must live under `/data` (or another writable mount) to survive a restart. Nothing prunes by age or disk usage beyond the per-account count: `BACKUP_KEEP` × accounts × archive size is your ceiling.

**Restoring:**

- **The whole instance** — restore the `pg_dump` and the storage volume, then start the app. This is the only route that brings back accounts, sessions, sharing and attachments exactly as they were.
- **One account's notes** — sign in as that user and use Settings → Import with the archive. The importer reads the `markdown/` folder, so notes, labels, colour, pinned/archived state and the original timestamps come back; trashed notes come back as notes. Two things do **not**: attachments (images, audio, drawings and files are in the zip but the importer does not re-attach them) and collaborators (imported notes are never re-shared). Re-importing an unchanged archive is a no-op — files are fingerprinted by name and bytes — so it is safe to run twice.

## Security posture

- Strict CSP on the SPA (`default-src 'self'`; images additionally `https:` for link-preview thumbnails the *browser* loads).
- JSON API responses (and `application/problem+json` errors) carry their own locked-down CSP, `default-src 'none'; frame-ancestors 'none'; base-uri 'none'`; attachment downloads, the API docs page and `/metrics` keep their own headers.
- Same-origin only: no CORS, `SameSite=Lax` httpOnly cookies, `Origin`/`Sec-Fetch-Site` checks on mutations, session validated before the WS upgrade is accepted.
- Uploads: magic-byte sniffing (no SVG), sharp re-encode strips EXIF, 10 MB / 25 MP caps, opaque UUID storage keys, `nosniff`.
- Link previews: DNS pre-resolution with pinned-IP connections (rebinding-safe), private/reserved ranges rejected, ≤3 re-validated redirects, 10 s / 2 MB caps.
- Rate limits: auth 10/min/IP (OAuth registration, consent and token requests 60/min/IP), uploads 30/min, search 60/min, imports 3/day, public share pages 60/min (attachments 120/min).
- Public share links (`/s/<token>`) are unauthenticated by design: a 24-byte random token is the whole credential. They answer `X-Robots-Tag: noindex` and are disallowed in `robots.txt`, but anyone the URL reaches can read the note — revoke from the note's Share dialog, or set an expiry when creating it.
- Container: non-root user, read-only rootfs (writable `/data` volume + `/tmp` tmpfs).

## Troubleshooting

- **Builds fail with `ECONNREFUSED 127.0.0.1:3128` (or similar proxy errors)**: your Docker client config (`~/.docker/config.json` → `proxies`) points builds at a proxy bound to the host's loopback, which containers can't reach on the default bridge network. The compose file already builds with `network: host` so the loopback proxy works; for plain builds use `docker build --network=host …`.
- The same client config also injects `HTTP_PROXY`/`HTTPS_PROXY` env into **running** containers (check with `docker exec <app> env | grep -i proxy`). OpenKeep is unaffected — its healthcheck and outbound fetches ignore proxy env — but keep it in mind for tools you run inside the container.

## Scaling notes

Single-instance by design (in-process realtime registry + job workers) — right-sized for personal/family/team instances. The realtime layer sits behind one `publishToUsers()` seam; a Postgres LISTEN/NOTIFY transport can be dropped in if multi-instance is ever needed.
