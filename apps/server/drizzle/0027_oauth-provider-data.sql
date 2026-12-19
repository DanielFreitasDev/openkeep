-- Copies the Better Auth 1.6 `mcp` plugin's rows into the 1.7 OAuth provider's
-- tables (0025), so connected assistants keep working across the upgrade.
--
-- Additive only: the 1.6 tables (`oauth_application`, `oauth_access_token`,
-- `oauth_consent`) are left exactly as they are. Every insert skips a row that
-- is already there, so a re-run cannot duplicate anything.
--
-- Clients: the redirect list becomes an array; public clients keep no secret.
-- A confidential client's secret was stored in the clear by 1.6 and the 1.7
-- provider expects its own ciphertext, which SQL cannot produce, so it is
-- copied behind a `legacy-plain:` marker that `storeClientSecret` in
-- src/auth/auth.ts recognizes. The 1.6 tables never recorded which token
-- endpoint authentication a client chose, so confidential ones get the 1.6
-- default (client_secret_basic) and the auth bridge accepts the other form for
-- these clients only.
INSERT INTO "oauth_client" (
  "id", "client_id", "client_secret", "disabled", "scopes", "user_id", "created_at",
  "updated_at", "name", "icon", "redirect_uris", "token_endpoint_auth_method",
  "application_type", "grant_types", "response_types", "require_pkce"
)
SELECT
  a."id",
  a."client_id",
  CASE
    WHEN a."type" = 'public' OR coalesce(a."client_secret", '') = '' THEN NULL
    ELSE 'legacy-plain:' || a."client_secret"
  END,
  a."disabled",
  ARRAY['openid', 'profile', 'email', 'offline_access'],
  a."user_id",
  a."created_at",
  a."updated_at",
  a."name",
  a."icon",
  u."uris",
  CASE
    WHEN a."type" = 'public' OR coalesce(a."client_secret", '') = '' THEN 'none'
    ELSE 'client_secret_basic'
  END,
  -- What the provider's `infer` registration policy would have chosen: a
  -- loopback or custom-scheme callback is a native app.
  CASE WHEN EXISTS (SELECT 1 FROM unnest(u."uris") AS r WHERE r !~ '^https://') THEN 'native' ELSE 'web' END,
  ARRAY['authorization_code', 'refresh_token'],
  ARRAY['code'],
  true
FROM "oauth_application" a
CROSS JOIN LATERAL (
  SELECT coalesce(array_agg(trim(x)) FILTER (WHERE trim(x) <> ''), '{}'::text[]) AS "uris"
  FROM unnest(string_to_array(a."redirect_urls", ',')) AS x
) u
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Consents: only the given ones (1.7 stores no refusals), one per client and
-- user — the newest, which is the grant the user last saw.
INSERT INTO "oauth_consent_v2" ("id", "client_id", "user_id", "scopes", "created_at", "updated_at")
SELECT DISTINCT ON (c."client_id", c."user_id")
  c."id",
  c."client_id",
  c."user_id",
  array_remove(string_to_array(trim(c."scopes"), ' '), ''),
  c."created_at",
  c."updated_at"
FROM "oauth_consent" c
JOIN "oauth_client" n ON n."client_id" = c."client_id"
WHERE c."consent_given"
ORDER BY c."client_id", c."user_id", c."created_at" DESC
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Live refresh tokens. 1.6 kept tokens in the clear; 1.7 looks them up by
-- base64url(SHA-256(token)) without padding, which is what this computes.
-- 1.6 refused to refresh without `offline_access`, so only those are carried.
INSERT INTO "oauth_refresh_token" ("id", "token", "client_id", "user_id", "scopes", "expires_at", "created_at")
SELECT
  'legacy-' || t."id",
  rtrim(translate(encode(sha256(convert_to(t."refresh_token", 'UTF8')), 'base64'), '+/', '-_'), '='),
  t."client_id",
  t."user_id",
  array_remove(string_to_array(trim(t."scopes"), ' '), ''),
  t."refresh_token_expires_at",
  t."created_at"
FROM "oauth_access_token" t
JOIN "oauth_client" n ON n."client_id" = t."client_id"
WHERE t."user_id" IS NOT NULL
  AND t."refresh_token_expires_at" > now()
  AND 'offline_access' = ANY (string_to_array(t."scopes", ' '))
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Live access tokens, hashed the same way and linked to their refresh token.
INSERT INTO "oauth_access_token_v2" ("id", "token", "client_id", "user_id", "scopes", "expires_at", "created_at", "refresh_id")
SELECT
  'legacy-' || t."id",
  rtrim(translate(encode(sha256(convert_to(t."access_token", 'UTF8')), 'base64'), '+/', '-_'), '='),
  t."client_id",
  t."user_id",
  array_remove(string_to_array(trim(t."scopes"), ' '), ''),
  t."access_token_expires_at",
  t."created_at",
  r."id"
FROM "oauth_access_token" t
JOIN "oauth_client" n ON n."client_id" = t."client_id"
LEFT JOIN "oauth_refresh_token" r ON r."id" = 'legacy-' || t."id"
WHERE t."user_id" IS NOT NULL
  AND t."access_token_expires_at" > now()
ON CONFLICT DO NOTHING;
