# Offline behavior

Each origin and user has its own SQLite file. Schema 1 stores notes and labels. Schema 2 adds uploads. The first unsent edit retains its last canonical base. A transaction updates the local value, revision and dirty flag together. The board reads the local projection and can search it without a connection.

Sync serializes foreground and worker passes. It persists the creation payload before POST and probes the client UUID when resuming. Field patches carry the server's UTF-16 content fingerprint and base text so the existing three-way merge can run. A late acknowledgement advances the base without replacing a newer revision. A refresh keeps dirty rows. Trash is reversible, permanent deletion requires another action and a remote trash check.

The upload queue keeps private copies. Images, audio and files carry a stable upload UUID. Item creation includes a unique position to reconcile a lost response. Drawings lack an equivalent idempotency key. The client records the attachment set before POST and stops on an ambiguous change. WorkManager retries connectivity and transient server errors with its default exponential backoff. Its scheduling is inexact.

## Recovery boundaries

- Sign in to the original origin and account to recover its drafts. Do not clear application storage or uninstall. Use Sync in the drawer and verify the result on the Web.
- Concurrent edits to the same checklist field, a missing remote note or ambiguous drawing can leave a conflict. Keep local content intact. Review List Changes compares simultaneous checklist edits. Keep Both preserves the server version and saves the device list as a private copy. The original retains attachments, ownership and collaborators. Other conflicts still need individual recovery.
- A shared note can be revoked while offline. A disconnected copy cannot learn about that until reconnection. Sign-out retains private cache files for later recovery on that device.
- Collaboration, label management, AI, transcription, OCR and version operations require a connection. The cache is not a complete backup. Storage pressure, cancellation during conversion and large queues need further fault injection.
