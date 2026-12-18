# Security Policy

## Supported versions

OpenKeep ships continuously. Every release is cut from `main` and there are no maintenance branches, so security fixes land in a new release and only the latest one is supported. Keep self-hosted instances current; the `ghcr.io/danielfreitasdev/openkeep:1` image tag always points to the latest 1.x release.

| Version | Supported |
| --- | --- |
| Latest release | ✅ |
| Older releases | ❌ (upgrade first) |

## Reporting a vulnerability

**Please do not report security issues in public issues, discussions or pull requests.**

Report them privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** ([direct link](https://github.com/DanielFreitasDev/openkeep/security/advisories/new)). Only the maintainers can see the report.

Include as much as you can:

- the affected version or commit, and how the instance runs (Docker image or native, behind which reverse proxy);
- the class of vulnerability and its impact, for example "one account can read another account's notes";
- step-by-step reproduction, a proof of concept or a failing test;
- a suggested fix, if you have one.

## What to expect

The maintainer confirms the report, investigates it and keeps you updated in the private advisory. Once a fix is released, the advisory is published and credits you, unless you prefer to stay anonymous. Please allow reasonable time for a fix before disclosing anything publicly.

## Scope

In scope: the API server, the web app, the MCP server and the published Docker image.

Out of scope:

- weaknesses in a self-hoster's own infrastructure (reverse proxy, TLS, an exposed database); the recommended setup is in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md);
- vulnerabilities in third-party dependencies, which belong upstream. Do tell us if OpenKeep is exploitable through one.

## How OpenKeep is built to be safe

- The SPA and the API share one origin, with no CORS, and the served SPA carries a strict Content Security Policy.
- Every note access goes through a single authorization check against the note's membership row.
- WebSocket connections are authenticated before the upgrade is accepted.
- Outgoing webhooks are signed, so receivers can verify they came from your instance.
- Supply chain: dependency install scripts are blocked unless allowlisted, CI runs `pnpm audit`, and release images carry build provenance attestations.
