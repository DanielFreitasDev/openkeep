---
name: Authenticate WebSockets in preValidation, not in the handler
description: @fastify/websocket upgrades inside the handler, so checks there let unauthenticated clients finish the handshake
type: project
category: bug
date: 2026-12-18
---
WebSocket routes check the Origin and the session cookie in a throwing `preValidation` hook, so a rejected request stays plain HTTP with a 401/403.

**Problem/Context:** checking credentials inside the route handler let clients complete the handshake and only then receive a close frame, because `@fastify/websocket` performs the upgrade inside the handler.
**Why it matters:** an accepted upgrade is an open socket for an unauthenticated client, however briefly.
**How to apply:** follow the same pattern for any new WebSocket route. Browsers cannot set an `Authorization` header on a WebSocket, so the route is session-only; personal access tokens do not apply there.
**Evidence:** commit bb1280b (2026-07-30). `preValidation: authenticate` on `/api/ws` in `apps/server/src/realtime/ws.ts`.
