# Spanish (`es`): verification status

**Verified against Google Keep on 2026-12-22.** Every Spanish string whose English text is one of Keep's was compared with the Spanish that keep.google.com itself serves (its script, loaded with the account's language set to Spanish, Spain), on top of the 17 states and the keyboard-shortcuts dialog read off the screen on 2026-12-19.

| Group | Strings | What it means |
|---|---|---|
| Keep's | 646 | Equal to Keep's Spanish, character by character. [`docs/parity/keep-strings/es.json`](../parity/keep-strings/es.json) holds 603 of Keep's texts with the state and place each one shows in, and `apps/web/src/i18n/keep-strings.test.ts` and `e2e/tests/keep-strings.spec.ts` compare them on every run. |
| Different on purpose | 14 | Keep has the English words, but in another meaning, or its Spanish is broken. Listed below. |
| OpenKeep's own | 561 | Features Keep does not have. Free translations in the informal "tú", **not reviewed by a native reader**. |

`_many` forms are not counted. To check a string again, or to add one, see "Verifying against keep.google.com" in [CONTRIBUTING.md](../../CONTRIBUTING.md#translations). Punctuation follows Keep exactly: the single "…" character with no space before it, and its no-break spaces ("Mayús\u00a0+\u00a0j").

## Different on purpose

| Key | OpenKeep | Keep's Spanish for the same English words | Why |
|---|---|---|---|
| `notes:deleteSomeShared` | "…los usuarios con los **que** se hayan compartido…" | "…los usuarios con los se hayan compartido…" | Keep's sentence lost a word. |
| `editor:formatStrike`, `shortcuts:strikethrough` | "Tachado" | "Tachar" (Google Docs' menu) | A state in the format bar, like Keep's "Subrayado"; Keep has no strikethrough. |
| `editor:formatH3` | "Encabezado 3" | "Heading 3" (untranslated) | Follows Keep's "Encabezado 1" and "Encabezado 2". |
| `editor:tableRowAbove`, `editor:tableRowBelow` | "Insertar fila arriba", "Insertar fila abajo" | "Insertar fila encima", "Insertar fila debajo" (Google Docs) | Tables are an OpenKeep extra. |
| `reminders:viewCalendar` | "Calendario" | "Calendar" (the product's name) | The calendar view is an OpenKeep extra. |
| `search:type_file` | "Archivos" | "Files" (untranslated) | File attachments are an OpenKeep extra. |
| `security:twoStepOn` | "Activada" | "Fecha" (the "On" of a repeat's end date) | Another meaning of "On". |
| `settings:deleteAllWord`, `settings:deleteAllConfirm` | "ELIMINAR", "Eliminar para siempre" | "DELETE", "Eliminar definitivamente" | Deleting all notes is an OpenKeep extra. |
| `sharing:keepAdded` | "Añadido" | "Se ha añadido a" (followed by a name) | A state here, a sentence there. |
| `ai:tryAgain` | "Volver a intentarlo" | "Reintentar" | The AI suggestions are an OpenKeep extra. |

The image viewer's "Showing viewer.", "Close", "Print", "Zoom in", "Zoom out" and "Imagen icon" look wrong and are right: Keep does not translate them.

## OpenKeep's own strings

Free translations, by file. A native reader's corrections are welcome.

- **All of**: `emailToNote`, `google`, `importExport`, `oauth`, and all but a few shared words of `admin`, `ai`, `apiTokens`, `auth` (Keep leaves signing in to Google), `security` and `webhooks`.
- **notes**: templates, merging, protected notes and their PIN, transcripts, file attachments, storage-full and upload messages of our own (`cannotUploadFile`, `tooManyAttachments`, `mediaUploadFailed`), `emptyNoteDiscarded`, the names of a picture without text (`imageAlt_*`, `drawingAlt_*`), `playbackPosition`.
- **editor**: find in note, word and character counts, Markdown download, lists, quotes, code and tables in the format bar, note linking and mentions, recording in the browser, `addToNote`, `takePhoto`, `addCheckboxes`, `addText`, `dragItem`.
- **reminders**: the calendar view, `deleteReminder`, `savedHere` (shaped like Keep's line about Google Tasks), `firedToast`, the names of the two repeat fields.
- **search**: typed operators, filter chips and saved searches. **labels**: nesting, manual order, emoji and `nameHasSlash`. **settings**: theme choice, calendar feed, storage, deleting all notes, protected notes, error reports.
- **sharing**: the public link, roles, people found in a Google Takeout import, `leave`, `refusedFor`. **shell**: sort options, templates, account and the pages of the extras, `skipToMain` ("Saltar al contenido principal"; the Help Center names Keep's link without quoting it).
- **shortcuts**: the rows only the extras show. **drawing**: `fitToScreen`, `drawOnImage`, `editDrawing`, `deleteSelection`, `gridMenu`, `loadFailed`. **trash**: the retention banner for a number of days other than Keep's seven. **common**: loading, saving and update messages.

## Plural forms

Spanish needs `_one`, `_many` and `_other` (CLDR: `many` covers exact millions, "1 000 000 de notas"). The `_many` strings add the "de" Spanish grammar requires there; Keep has no such form, so they are our own.

## Dates (not in the JSON files)

`apps/web/src/i18n/locales.ts` holds Spanish's date patterns, all equal to the ones in Keep's Spanish script: "Editada: 10:06", "Editada: ayer, 19:11", "Editada: 14 mar", "Fecha de creación: 10:06", a clock without a leading zero ("8:00") and weeks that start on Monday.

## Server-side text and the service worker

The server localizes one message: the "Note shared with you" email (SHARE-04) is written in the language the recipient's browser last used (`user_settings.language`, mirrored by the web app). Its Portuguese is Keep's, measured; its English and Spanish (`apps/server/src/modules/sharing/email.ts`) are unverified. Everything else is not localized: the reset-password email, the calendar feed (calendar name, event summaries) and API error messages are English for every user, Portuguese included. Push notifications carry the note title; the fixed words around it ("Reminder", "OpenKeep reminder") are hard-coded English in `apps/web/src/sw.ts`, outside i18next. Localizing any of these needs a per-user language the server does not store yet, so it is left as a follow-up.
