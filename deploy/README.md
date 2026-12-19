# Native deploy (VPS + systemd + Cloudflare Tunnel)

This directory documents the **native** deploy of OpenKeep on a Linux VPS (Node 24 +
systemd), behind a **Cloudflare Tunnel** — nothing is exposed publicly; the tunnel
reaches the app at `127.0.0.1:54322` (loopback). It is an alternative to Docker
(`docker/`), chosen to coexist with other native services on the same host.

Architecture: `Cloudflare Tunnel → http://localhost:54322 → openkeep.service (Node/Fastify)`.
Fastify serves the SPA and the API from the same origin (no CORS). A dedicated local PostgreSQL.

## Files

| File | Destination on the machine | Description |
|---|---|---|
| `openkeep.service` | `/etc/systemd/system/openkeep.service` | Hardened systemd unit. |
| `openkeep.env.example` | `/etc/openkeep/openkeep.env` (600) | Variables template. |
| `deploy.sh` | `/opt/openkeep/deploy.sh` (root, 0755) | Swaps artifacts + restart + health check + rollback. |
| `../.github/workflows/deploy-vps.yml` | — | CI/CD: build on the self-hosted runner + deploy. |

## First installation (once)

```bash
# 1) Runtime
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs git
sudo corepack enable && sudo corepack prepare pnpm@11.17.0 --activate

# 2) System user + directories
sudo useradd -r -s /usr/sbin/nologin openkeep
sudo install -d -o root -g root -m 0755 /opt/openkeep
sudo install -d -o root -g root -m 0750 /etc/openkeep
sudo install -d -o openkeep -g openkeep -m 0750 /var/lib/openkeep

# 3) Dedicated database (local PostgreSQL)
sudo -u postgres psql -c "CREATE ROLE openkeep LOGIN PASSWORD '$(openssl rand -hex 24)';"
sudo -u postgres createdb -O openkeep openkeep

# 4) Variables (fill in DATABASE_URL, BETTER_AUTH_SECRET, APP_URL, VAPID)
sudo cp deploy/openkeep.env.example /etc/openkeep/openkeep.env
sudo chmod 600 /etc/openkeep/openkeep.env
sudoedit /etc/openkeep/openkeep.env

# 5) deploy.sh + sudoers (the runner runs only this script as root, without a password)
sudo cp deploy/deploy.sh /opt/openkeep/deploy.sh
sudo chown root:root /opt/openkeep/deploy.sh && sudo chmod 0755 /opt/openkeep/deploy.sh
echo 'RUNNER_USER ALL=(root) NOPASSWD: /opt/openkeep/deploy.sh' | sudo tee /etc/sudoers.d/openkeep-deploy
sudo chmod 0440 /etc/sudoers.d/openkeep-deploy

# 6) systemd unit
sudo cp deploy/openkeep.service /etc/systemd/system/openkeep.service
sudo systemctl daemon-reload && sudo systemctl enable openkeep
```

Do a first manual build/installation of the artifacts (or trigger the
`Deploy VPS (native)` workflow with the **Run workflow** button), then
`sudo systemctl start openkeep` and check `curl -fsS http://127.0.0.1:54322/api/readyz`.

## Cloudflare Tunnel

In the **Zero Trust → Networks → Tunnels → (your tunnel) → Public Hostname** dashboard, add:

- **Subdomain**: `openkeep` · **Domain**: `cepify.com.br`
- **Service**: `HTTP` → `localhost:54322`

This creates the DNS record automatically. WebSocket (`/api/ws`) is supported natively.

## Automatic deploy (CI/CD)

A **self-hosted runner** (label `openkeep`) runs on the VPS as a service. On every push
to `main`, once the **CI** workflow passes, **Deploy VPS (native)** triggers: the runner
runs `pnpm build` + `pnpm deploy --prod` (arm64), assembles the build, and calls
`sudo /opt/openkeep/deploy.sh`, which swaps the artifacts, restarts the service, checks
health, and **rolls back** if the new version does not come up.

Register the runner (once):

```bash
mkdir -p ~/actions-runner-openkeep && cd ~/actions-runner-openkeep
curl -fsSLo runner.tar.gz https://github.com/actions/runner/releases/download/v2.334.0/actions-runner-linux-arm64-2.334.0.tar.gz
tar xzf runner.tar.gz
./config.sh --url https://github.com/DanielFreitasDev/openKeep \
  --token <REGISTRATION_TOKEN> --name openkeep-vps --labels openkeep --unattended --replace
sudo ./svc.sh install $USER && sudo ./svc.sh start
```

> Updating `deploy.sh` or the unit: edit it here, commit, and copy it manually to
> the machine (`sudo cp`). The workflow does **not** overwrite these root-owned files — it only
> swaps `dist/`, `drizzle/`, `web-dist/`, and `node_modules/` in `/opt/openkeep`.

## Attachments in an S3 bucket (optional)

By default attachments live in `STORAGE_DIR` (`/var/lib/openkeep`). To keep them in an
S3-compatible bucket instead, set `STORAGE_DRIVER=s3` and the `S3_*` variables in
`/etc/openkeep/openkeep.env` (commented template in `openkeep.env.example`; every variable
is explained in `docs/DEPLOYMENT.md`, "Attachment storage on S3 / MinIO"). The service
refuses to start if the bucket is missing or the credentials are wrong, so a bad value
shows up at `systemctl restart`, not at the first upload. `STORAGE_DIR` stays in use for
the temporary import/export zips, and the unit's `ReadWritePaths` must keep covering it.

Moving the existing files is a one-off command run as the service user, with the same
environment file the service reads (the deploy swaps `dist/` but leaves the CLI in it):

```bash
sudo -u openkeep bash -c 'set -a; . /etc/openkeep/openkeep.env; set +a;
  cd /opt/openkeep && node dist/storage-migrate.js --from disk --to s3 --dry-run'
# then without --dry-run; run it again after stopping the service, before switching
```

It never modifies the source, skips what is already in the bucket, verifies every object by
reading it back, and is safe to re-run after an interruption. The full switch-over order and
recovery notes are in `docs/DEPLOYMENT.md`.
