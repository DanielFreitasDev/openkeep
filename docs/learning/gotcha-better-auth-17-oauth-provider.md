---
name: Better Auth 1.7's OAuth provider has five traps for an MCP server
description: MCP clients get JWTs unless disableJwtPlugin; two models collide with 1.6 tables; the token endpoint enforces the registered auth method; cookie POSTs need an Origin; HTTP LAN resources fail the boot
type: project
category: gotcha
date: 2026-12-19
---
`@better-auth/mcp` (on `@better-auth/oauth-provider`) works for OpenKeep only with a handful of settings and shims whose need is invisible until something breaks.

**Problem/Context:** better-auth 1.7.31, `@better-auth/mcp` 1.7.31, R01 of the roadmap.
- The provider signs a JWT access token whenever the request names a `resource`, and every MCP client sends one. A JWT cannot be revoked before it expires, so `disableJwtPlugin: true` is what keeps disconnect immediate. Opaque tokens are then stored as base64url(SHA-256) without padding — computable in SQL, which is how migration 0026 carried 1.6's plaintext tokens across.
- Its `oauthAccessToken` and `oauthConsent` models share their names with the 1.6 tables. The Drizzle adapter maps by the property name in the schema object, so the new tables can be `oauth_access_token_v2`/`oauth_consent_v2` while the old ones stay.
- The token endpoint refuses a client that authenticates with a method other than the one registered (`client_secret_basic` vs `_post`). 1.6 never stored that choice, hence the Basic shim in `src/plugins/auth.ts` for migrated confidential clients.
- Better Auth refuses a POST that carries a cookie but no `Origin` (`MISSING_OR_NULL_ORIGIN`, 403). Tests that play an OAuth *client* must use a cookie-less request context (Playwright's `request` fixture), not `page.request`.
- `validateMcpResource` throws at boot for a non-HTTPS, non-loopback `resource`: an instance on `http://host.lan` would not start, so OpenKeep switches the plugin off there (`oauthServerEnabled`).
- Access tokens are bound to the approving browser session and revoked when it signs out; only an `offline_access` refresh token outlives it.

**Why it matters:** each one passes typecheck and fails later — at disconnect (tokens keep working), at migration (name clash), at a connector's next refresh (401 `invalid_client`), in tests (403), or at boot on a LAN install.

**How to apply:** keep `disableJwtPlugin`, the `_v2` names, the Basic shim and the HTTPS gate when touching `src/auth/auth.ts`. Register `twoFactor` before the OAuth plugin so its after-sign-in hook runs first. Read the provider's source (`node_modules/@better-auth/oauth-provider/dist/authorize-*.mjs`); its docs page omits most options.

**Evidence:** `apps/server/test/integration/oauth.test.ts` (13 tests) and `oauth-migration.test.ts` (8); removing the Basic shim fails 2 of the latter. `e2e/tests/oauth-connect.spec.ts` failed with 403 until it switched to the `request` fixture.
