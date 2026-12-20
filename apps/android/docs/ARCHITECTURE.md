# Native client architecture

The single activity hosts Compose navigation, the staggered board, the drawer and sheet actions. Android EditText with typed spans provides native selection, keyboard and rich editing. EditorField maps spans to balanced HTML. EditorMedia handles camera, content URIs, recorder and playback. EditorDrawing keeps editable vector strokes and exports a raster preview. Coil reads authenticated media from private files. The client uses its own notebook artwork and green palette.

Account validates an origin before attaching session cookies. OkHttp has redirects and transparent retries disabled. Only an AES-GCM envelope for the session goes to private preferences, with a device key in Android Keystore. A missing key requires signing in again. User content in SQLite and media files uses the Android application sandbox. It does not have a separate application encryption key. Account changes isolate local data by server and stable user ID. Do not place a server secret in the app or log request bodies.

The API remains the Fastify server with Better Auth and Drizzle/PostgreSQL. Authentication and access control stay there. There are no server migrations for Android. See [API](API.md) and [offline recovery](OFFLINE.md). Foreground socket events invalidate local projections. A timed refresh handles dropped events. WorkManager handles network recovery and reminder delivery. The launcher uses dynamic shortcuts and RemoteViews.

The CI workflow compiles and tests without distribution credentials. The custom semantic-release prepare step builds the versioned checkout after generating the Web version commit. Distribution credentials are materialized outside the checkout only by the trusted release job. See [release operations](RELEASE.md).
