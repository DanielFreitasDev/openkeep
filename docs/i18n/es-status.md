# Spanish (`es`) — verification status

**Verified against keep.google.com on 2026-12-19.** The account's language was set to Spanish (Spain) and 17 UI states plus the keyboard-shortcuts dialog were read off the screen (accessibility tree, visible text, tooltips, placeholders). Every string read there is in [`docs/parity/keep-strings/es.json`](../parity/keep-strings/es.json) and compared character by character by `apps/web/src/i18n/keep-strings.test.ts` and `e2e/tests/keep-strings.spec.ts`; the "Verified" section below lists those keys. The rest is still **unverified**: written from memory of Keep's Spanish interface (marked **K**) or a free translation for an OpenKeep-only surface (**F**, informal "tú", needs only a read-through).

How to verify more: see "Verifying against keep.google.com" in [CONTRIBUTING.md](../../CONTRIBUTING.md#translations). Punctuation follows Keep exactly (single "…" character, no space before it; Keep's no-break spaces in the shortcut descriptions, "Mayús\u00a0+\u00a0j").

## Verified (2026-12-19)

Read off Keep in Spanish and matched literally:

- **shell**: `mainMenu`, `searchLabel` ("Búsqueda"), `searchPlaceholder` ("Busca lo que quieras"), `clearSearch`, `refresh`, `listView`, `settingsMenu`/`settings` ("Ajustes"), `navNotes`, `navReminders`, `editLabels`/`editLabelsTip`, `navArchive` ("Notas archivadas", the drawer row and the view's name), `navArchiveTip` ("Archivadas", its accessible name), `navTrash`, `openSourceLicenses` ("Licencias de software libre"), `enableDarkTheme` ("Habilitar tema oscuro"), `sendFeedback`, `help`, `appDownloads` ("Descargas de la aplicación"), `keyboardShortcuts` ("Combinaciones de teclas"), `switchedToView` ("Se ha cambiado a la vista …").
- **notes**: `takeANote` ("Añade una nota…"), `title`, `newList` ("Nueva lista"), `newNoteWithDrawing` ("Nota nueva con dibujo" — Keep's own word order), `newNoteWithImage` ("Nueva nota con imagen"), `selectNote`, `selectArchivedNote` ("Seleccionar la nota archivada"), `selectTrashedNote` ("Seleccionar la nota enviada a la papelera"), `pinNote` ("Fijar"), `backgroundOptions`, `addImage`, `archiveNote`, `unarchiveNote`, `more`, `makeACopy` ("Crear una copia"), `deleteNote` ("Eliminar la nota"), `paletteLabel`, `colorGroup`, `backgroundGroup`, every `color_*` (Predeterminado, Coral, Melocotón, Arena, Menta, Salvia, Gris niebla, Azul oscuro, Azul purpúreo, Salmón, Arcilla, Tiza) and every `background_*` (Supermercados, Comida, Música, Recetas, Notas, Sitios, Viajes, Vídeo, Celebración).
- **editor**: `formattingOptions`, `undo`, `redo`, `listItemName` ("elemento de lista"), `listItemPlaceholder`, `deleteItem` ("Eliminar"), `addListItem`, `convertedToList`, `addDrawing`, `hideCheckboxes`, `copyToGoogleDocs`, `versionHistory`, `tipIndent`, `tipGotIt` ("Entendido"), `tipPin` ("Fija tus notas importantes en la parte superior."); the Copy to Google Docs snackbars `copyingToGoogleDocs` ("Copiando a Documentos de Google" — "a", where the menu item says "en"), `copiedToGoogleDocs` ("Copiado a Documentos de Google"), `openDoc` ("Abrir documento") and `copyToGoogleDocsFailed` ("No se ha podido copiar a Documentos de Google"), read online and offline.
- **reminders**: `addReminder` ("Recordármelo"), `remindLater`, `savedInGoogleTasks` ("Tus recordatorios se guardan en Google Tasks"), `laterToday` ("Hoy más tarde"), `tomorrow`, `nextWeek` ("Próxima semana"), `pickDateTime`, `emptyState` ("Las notas con próximos recordatorios aparecerán aquí").
- **search**: `typesSection`, `filtersRegion` ("Filtros de búsqueda de Tipos"), `type_list`, `type_image`, `type_drawing`, `type_reminder` ("Recordatorios"), `thingsSection` ("Cosas"), every `thing_*` (Libros, Comida, Películas, Música, Sitios, Viajes, Televisión), `more`/`less` ("Más"/"Menos"), `peopleSection` ("Personas"), `colorsSection` ("Colores").
- **labels**: `editLabelsTitle`, `createLabel` ("Crear etiqueta"), `createLabelAction`, `addLabel`.
- **trash**: `bannerWeek`, `emptyTrashAction`, `deleteForever` ("Eliminar definitivamente"), `restore`.
- **settings**: `title`, `notesAndLists`, `addToBottom`, `moveChecked` ("Mover elementos marcados al final"), `richPreviews` ("Vistas previas enriquecidas de enlaces"), `sharing` ("Compartida con" — Keep's heading, odd as it is), `enableSharing` ("Habilitar opción para compartir").
- **sharing**: `collaborator`. **common**: `cancel`, `close`, `done` ("Hecho"), `save` ("Guardar").
- **shortcuts**: the dialog title, `keep_table`, the four `keep_group_*`, every row title `keep_*` and every row description `keep_*_desc` (27 rows; the keys are printed the same in every language).
- **Dates**: "Editada: 10:06", "Fecha de creación: 10:06" (`locales.ts`).
- **Without a connection** (read off Keep in Spanish on 2026-12-19): **common** `offlineAnnouncement` ("No tienes conexión. Puede que algunas funciones no estén disponibles."); **notes** `newListUnavailable` ("La opción de nueva lista no está disponible"), `drawingUnavailable` ("El dibujo no está disponible") and `imageUploadsUnavailable` ("La subida de imágenes no está disponible").
- **Image text, drawing editor and image viewer** (read off Keep in Spanish on 2026-12-19, the drawing menus and two messages from Keep's loaded Spanish JS): **editor** `grabImageText` ("Texto de imagen guardado", Keep's own wording for the action), `grabImageTextFailed`, `imageTextGrabbed`, `newTextAddedToEnd` ("Nuevo texto añadido"); **notes** `removeImage` ("Quitar imagen"), the viewer's `viewerShowing`, `viewerClose`, `viewerPrint`, `viewerEditDrawing`, `viewerZoomIn`, `viewerZoomOut` and `resetZoom` (Keep's viewer is not translated: it says "Showing viewer.", "Close", "Print"… in Spanish too) and `imageIcon` ("Imagen icon", half-translated by Keep); **drawing** `lasso`, `eraser` ("Goma de borrar"), `pen` ("Herramienta de caligrafía"), `marker` ("Rotulador"), `highlighter` ("Subrayador"), `grid` ("Abrir las opciones de cuadrícula"), `openEraserOptions`, the three `openPalette_*`, `fullscreen`, `more`, `clearPage`, the four `grid_*` ("Cuadros", "Puntos", "Rayas", "Nada"), `newDrawing` ("Nuevo dibujo"), `exportAsImage`, `deleteCurrentDrawing` and `tipMoreSpace`. `tipUndoRedo` and the untitled viewer title `photoNote` ("Nota con foto") were read in a second Spanish window, and `imageDeleted`/`drawingDeleted` ("Imagen eliminada"/"Dibujo eliminado") come from Keep's Spanish JS.
- **Documented, not captured**: `checkboxesShown`/`checkboxesHidden` ("Casillas mostradas"/"Casillas ocultas"), from the Help Center article 16914649 in Spanish.

## Not yet captured in Spanish (still unverified)

No capture shows these surfaces in Spanish (most are not captured in any language; see the catalog for English and Portuguese): snackbars and undo messages; error and permission messages; the label picker, the format bar, the collaborators dialog and its owner line, version history, the reminder date/time picker and its times ("6:00 PM" style rules are verified for English and Portuguese only); the reminder chip; the unpin name (`unpinNote` "Dejar de fijar" and `disableDarkTheme` "Inhabilitar tema oscuro" are inferred from their verified twins); the selected-note names; the label view's empty state; the archive and trash empty states; the dark-theme card; the drawing editor and image viewer; Keep's mobile layer.

## Unverified, by namespace

Keys already listed under "Verified" are left out here.

### notes
- **K**: `pinnedSection` "Fijadas", `othersSection` "Otras", `archivedSection` "Archivadas", `unpinNote` "Dejar de fijar" (inferred from "Fijar"), `selectPinnedNote`, `emptyStateNotes`, `emptyStateArchive`, `noteArchived`, `noteTrashed`, `noteRestored`, `noteUnarchived`, `bulkPin`/`bulkUnpin`, `promoDarkTitle`/`promoDarkBody`/`promoGotIt`/`promoTurnOn`, `background_none`.
- **K, wording not read off Keep in any language**: `skipToMain` "Saltar al contenido principal" (A11Y-05; the Help Center names a skip-to-main-content link without quoting it).
- **F**: templates, merge, protection (PIN/lock), storage-full messages, selection counters, image/audio/file removal, `emptyNoteDiscarded`.

### shell
- **K**: `gridView`, `disableDarkTheme` "Inhabilitar tema oscuro" (inferred from "Habilitar tema oscuro"), `signOut` "Cerrar sesión", `goBack`.
- **F**: `navTemplates`, sort options, `createText`…`createRecording`, `importExport`, `apiTokens`, `webhooks`, `administration`, `openkeepExtras`, `account`, `emptyView`.

### common
- **F**: the rest (OpenKeep's own chrome); `undo` "Deshacer" and `back` "Atrás" are the usual Keep forms (**K**).

### auth
- **F**: all. Keep delegates sign-in to Google, so no Keep reference exists.

### editor
- **K**: `titlePlaceholder` "Título", `notePlaceholder` "Nota", `formatH1`…`formatH3` "Encabezado N" (Keep's shortcut help says "Título 1"/"Título 2"; the format bar itself was not captured in Spanish), `formatNormal`, `formatBold` "Negrita", `formatItalic` "Cursiva", `formatUnderline`, `formatStrike`, `formatClear` "Borrar formato", `versionHistoryHint`, `currentVersion`, `dismiss`, `completedItems_*`, `addToNote`, `takePhoto`, `recordAudio`, `showCheckboxes`, `uncheckAllItems`, `deleteCheckedItems`, `dragItem`, `micDenied`, `recordingFailed`.
- **F**: tables, find in note, markdown download, print, note linking and mentions, word/character counts, `keepCheckedItems`.

### labels
- **K**: `clearName`, `deleteLabel`, `renameLabel`, `enterLabelName` "Introduce el nombre de la etiqueta", `labelNote`, `changeLabels`, `createNamed`, `deleteLabelConfirm`, `emptyLabelView`.
- **F**: nesting/ordering, emoji and colour styling, `labelNotes`.

### reminders
- **K**: `editReminder`, `deleteReminder`, `repeat` "Repetir", recurrence names, `slot*` (Mañana/Tarde/Noche), `addDate`, `addTime`.
- **K, Spanish not read off Keep** (REM-02, measured in English and Portuguese on 2026-12-19): the task chip `taskSetFor` "Tarea programada para {{when}}", its × `deleteTask` "Eliminar tarea" and `deleteTaskFor` "Eliminar tarea de {{title}}".
- **F**: `savedHere` ("Tus recordatorios se guardan en OpenKeep", shaped like Keep's line), `slotNight` "Madrugada", `firedToast`, `repeatInterval`/`repeatUnit`, `previousMonth`/`nextMonth`, `unit*`. The calendar view (an OpenKeep extra, `view*` and `calendar*`) is a free translation too.

### search
- **K**: `labelsSection`, `type_url`, `type_audio`, `noResults`.
- **F**: operators (`op_*`), chips, saved searches, `type_file`.

### settings
- **K**: `themeLabel`, `themeLight`/`themeDark`/`themeSystem`, `reminderDefaults`, `morning`/`afternoon`/`evening`.
- **F**: calendar feed, storage, danger zone / delete all, protected notes and PIN, error reports.

### sharing
- **K**: `title` "Colaboradores", `emailPlaceholder` "Persona o correo electrónico con quien compartir", `invite` "Compartir", `role_*`, `ownerBadge`.
- **K, Spanish not read off Keep** (SHARE-02, measured in English and Portuguese on 2026-12-19): the band `sharedFrom` "Compartida por" and Keep's question `pendingTitle` "Se ha compartido esta nota contigo", `pendingBody`, `pendingDelete` "Eliminar nota", `pendingOpen` "Abrir nota", `pendingCancel` "Cancelar". `sharedFromLabel` (the band read out with the card) is **F**.
- **F**: public link section, `viewOnly`, `shareCount_*`, `leave`, `remove`.

### shortcuts
- **F**: the OpenKeep-only rows (`nav*`, `move*`, `compose*`, formatting, `quickLabel`, `linkNote`, `group_extras`).

### trash
- **K**: `banner_*`, `emptyStateTrash` "No hay notas en la papelera.", `noteInTrash`.
- **F**: the two confirm strings.

### drawing
- **K**: `drawing` "Dibujo", `color`, `size`; the toolbar, its menus and the tip are verified (above); the rest **F**.

## oauth, apiTokens, webhooks, admin, importExport, ai
- **F**: all. OpenKeep-only surfaces; no Keep counterpart (`importExport` has none either, Keep uses Google Takeout; `ai` is OpenKeep's own opt-in AI, not Keep's Gemini).

## Plural forms
Spanish needs `_one`, `_many` and `_other` (CLDR: `many` covers exact millions, "1 000 000 de notas"). The `_many` strings add the "de" Spanish grammar requires there; they are unverified by a native reader.

## Dates (not in the JSON files)
`apps/web/src/i18n/locales.ts` holds Spanish's date patterns. Verified: "Editada: 10:06" and "Fecha de creación: 10:06" for today's stamps. Unverified: "ayer, 19:11" for yesterday's, "14 mar, 10:00" for history stamps, single-digit hours ("08:00" is kept, as before; Keep's Spanish was only seen with two-digit hours).

## Server-side text and the service worker
The server localizes one message: the "Note shared with you" email (SHARE-04) is written in the language the recipient's browser last used (`user_settings.language`, mirrored by the web app). Its Portuguese is Keep's, measured; its English and Spanish (`apps/server/src/modules/sharing/email.ts`) are unverified. Everything else is not localized: the reset-password email, the calendar feed (calendar name, event summaries) and API error messages are English for every user, Portuguese included. Push notifications carry the note title; the fixed words around it ("Reminder", "OpenKeep reminder") are hard-coded English in `apps/web/src/sw.ts`, outside i18next. Localizing any of these needs a per-user language the server does not store yet, so it is left as a follow-up.

## emailToNote
- **F**: all strings (an OpenKeep extra Keep does not have), plus `shell:emailToNote`.

## security
- **F**: all strings (OpenKeep's own account security: passkeys and 2-Step Verification), plus `shell:security` and the sign-in strings added to `auth` for SSO, two-step and passkeys.
