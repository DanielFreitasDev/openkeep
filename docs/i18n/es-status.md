# Spanish (`es`) — verification status

**Everything below is unverified.** The Spanish files in `apps/web/src/i18n/locales/es/` were written from memory of Google Keep's Spanish interface (the neutral Spain/LatAm wording keep.google.com shows for `hl=es`), not read off the live site. The maintainer verifies each "Keep's wording" string against keep.google.com in Spanish; a string that matches moves into `apps/web/src/i18n/keep-wording.test.ts` and out of this list. Free translations are natural neutral Spanish, informal "tú", and need only a read-through.

How to verify: see "Verifying against keep.google.com" in [CONTRIBUTING.md](../../CONTRIBUTING.md#translations). Punctuation follows Keep exactly (single "…" character, no space before it).

Legend: **K** = believed to be Keep's wording (verify). **F** = free translation (OpenKeep-only surface, or Keep's wording not known).

## notes
- **K**: `takeANote` "Crear una nota…", `title` "Título", `pinnedSection` "Fijadas", `othersSection` "Otras", `archivedSection` "Archivadas", `pinNote`/`unpinNote` "Fijar nota"/"Dejar de fijar nota", `unarchiveNote` "Desarchivar", `archiveNote` "Archivar", `more` "Más", `deleteNote`, `makeACopy` "Hacer una copia", `addImage`, `selectNote`, `emptyStateNotes`, `emptyStateArchive`, `noteArchived`, `noteTrashed`, `noteRestored`, `noteUnarchived`, `bulkPin`/`bulkUnpin`.
- **K, but the mapping is the least certain**: the colour names. Keep's pt-BR names its colours by hue ("Vermelho", "Laranja", …); `color_*` follows the same hues in Spanish (Rojo, Naranja, Amarillo, Verde, Verde azulado, Azul, Azul oscuro, Morado, Rosa, Marrón, Gris), as does `color_default` "Predeterminado".
- **K (accessible names)**: `backgroundOptions`, `paletteLabel`, `colorGroup`, `backgroundGroup`, `promoDarkTitle`/`promoDarkBody`/`promoGotIt`/`promoTurnOn`; the `background_*` names (Compras, Comida, Música, Recetas, Notas, Lugares, Viajes, Vídeo, Celebración) are a guess.
- **F**: templates, merge, protection (PIN/lock), storage-full messages, selection counters, image/audio/file removal, `emptyNoteDiscarded`, `newNoteWith*`.

## shell
- **K**: `navNotes` "Notas", `navReminders` "Recordatorios", `navArchive` "Archivo", `navTrash` "Papelera", `editLabels`/`editLabelsTip` "Editar etiquetas", `navArchiveTip` "Archivadas", `searchPlaceholder` "Buscar", `searchLabel` "Búsqueda", `refresh` "Actualizar", `gridView`/`listView`, `settings` "Ajustes", `keyboardShortcuts` "Combinaciones de teclas", `sendFeedback` "Enviar comentarios", `signOut` "Cerrar sesión", `help` "Ayuda", `appDownloads`, `openSourceLicenses`, `enableDarkTheme`/`disableDarkTheme`, `mainMenu`, `goBack`.
- **K, wording not read off Keep in any language**: `skipToMain` "Saltar al contenido principal" (A11Y-05; the Help Center names a skip-to-main-content link without quoting it).
- **F**: `navTemplates`, sort options, `createText`…`createRecording`, `importExport`, `apiTokens`, `webhooks`, `administration`, `openkeepExtras`, `account`, `emptyView`.

## common
- **F**: all (OpenKeep's own chrome). `undo` "Deshacer", `cancel` "Cancelar", `save` "Guardar", `done` "Hecho", `close` "Cerrar", `back` "Atrás" are the usual Keep forms (**K**, verify).

## auth
- **F**: all. Keep delegates sign-in to Google, so no Keep reference exists.

## editor
- **K**: `titlePlaceholder` "Título", `notePlaceholder` "Nota", `edited` "Editada: {{time}}", `formattingOptions` "Opciones de formato", `formatH1`…`formatH3` "Encabezado N", `formatNormal` "Normal", `formatBold` "Negrita", `formatItalic` "Cursiva", `formatUnderline` "Subrayado", `formatStrike` "Tachado", `formatClear` "Borrar formato", `versionHistory` "Historial de versiones", `versionHistoryHint`, `currentVersion` "Versión actual", `dismiss`, `listItemPlaceholder` "Elemento de lista", `completedItems_*` "elemento(s) completado(s)", `addToNote`, `takePhoto`, `addDrawing`, `recordAudio` (verify each), `showCheckboxes`/`hideCheckboxes` "Mostrar/Ocultar casillas de verificación", `uncheckAllItems`, `deleteCheckedItems`, `deleteItem`, `dragItem`, `tipIndent`, `tipGotIt`, `micDenied`, `recordingFailed`.
- **K, Spanish not read off Keep** (A11Y-05; the Help Center's screen-reader guide documents only the English "Checkboxes shown" / "Checkboxes hidden"): `checkboxesShown` "Casillas de verificación mostradas", `checkboxesHidden` "Casillas de verificación ocultas".
- **F**: tables, find in note, markdown download, print, note linking and mentions, word/character counts, `keepCheckedItems`.

## labels
- **K**: `editLabelsTitle` "Editar etiquetas", `createLabel` "Crear etiqueta nueva", `clearName` "Borrar", `deleteLabel`, `renameLabel`, `enterLabelName` "Introduce el nombre de la etiqueta", `addLabel`, `changeLabels`, `createNamed`, `deleteLabelConfirm`, `emptyLabelView`.
- **F**: nesting/ordering, emoji and colour styling, `labelNote`/`labelNotes`.

## reminders
- **K**: `addReminder` "Recordarme", `deleteReminder`, `laterToday` "Más tarde hoy", `tomorrow` "Mañana", `nextWeek`, `pickDateTime`, `repeat` "Repetir", recurrence names, `emptyState`, `slot*` (Mañana/Tarde/Noche), `savedHere`, `addDate`, `addTime`.
- **K, Spanish not read off Keep** (REM-02, measured in English and Portuguese on 2026-12-19): the task chip `taskSetFor` "Tarea programada para {{when}}", its × `deleteTask` "Eliminar tarea" and `deleteTaskFor` "Eliminar tarea de {{title}}".
- **F**: `slotNight` "Madrugada", `firedToast`, `remindLater`, `repeatInterval`/`repeatUnit`, `previousMonth`/`nextMonth`, `unit*`. The calendar view (an OpenKeep extra, `view*` and `calendar*`) is a free translation too.

## search
- **K**: `typesSection` "Tipos", `labelsSection`, `peopleSection` "Personas", `colorsSection`, `type_*` (Listas, URL, Imágenes, Audio, Dibujos, Recordatorios), `noResults`.
- **F**: operators (`op_*`), chips, saved searches, `type_file`.

## settings
- **K**: `title` "Ajustes", `notesAndLists` "Notas y listas", `addToBottom`, `moveChecked`, `richPreviews`, `themeLabel`, `themeLight`/`themeDark`/`themeSystem`, `reminderDefaults`, `morning`/`afternoon`/`evening`, `sharing`, `enableSharing`.
- **F**: calendar feed, storage, danger zone / delete all, protected notes and PIN.

## sharing
- **K**: `title` "Colaboradores", `collaborator` "Colaborador", `emailPlaceholder` "Persona o correo electrónico con quien compartir", `invite` "Compartir", `role_*`.
- **K, Spanish not read off Keep** (SHARE-02, measured in English and Portuguese on 2026-12-19): the band `sharedFrom` "Compartida por" and Keep's question `pendingTitle` "Se ha compartido esta nota contigo", `pendingBody`, `pendingDelete` "Eliminar nota", `pendingOpen` "Abrir nota", `pendingCancel` "Cancelar". `sharedFromLabel` (the band read out with the card) is **F**.
- **F**: public link section, `viewOnly`, `shareCount_*`, `ownerBadge`, `leave`, `remove`.

## shortcuts
- **K**: the `keep_*` strings are Keep's shortcut help ("Ir a la nota siguiente o anterior", "Crear una nota nueva", "Fijar o dejar de fijar notas", "Terminar de editar", …); verify against the shortcuts dialog (press `?`). Group names "Navegación", "Aplicación", "Acciones", "Editor".
- **F**: the OpenKeep-only rows (`nav*`, `move*`, `compose*`, formatting, `quickLabel`, `linkNote`, `group_extras`) and the dialog title.

## trash
- **K**: `emptyTrashAction` "Vaciar papelera", `restore` "Restaurar", `deleteForever` "Eliminar para siempre", `banner_*`/`bannerWeek` ("Las notas de la papelera se eliminan después de 7 días."), `emptyStateTrash` "No hay notas en la papelera.", `noteInTrash`.
- **F**: the two confirm strings.

## drawing
- **K**: `drawing` "Dibujo", `pen` "Bolígrafo", `marker` "Rotulador", `highlighter` "Resaltador", `eraser` "Borrador", `lasso` "Seleccionar", `color`, `size`; the rest **F**.

## oauth, apiTokens, webhooks, admin, importExport, ai
- **F**: all. OpenKeep-only surfaces; no Keep counterpart (`importExport` has none either, Keep uses Google Takeout; `ai` is OpenKeep's own opt-in AI, not Keep's Gemini).

## Plural forms
Spanish needs `_one`, `_many` and `_other` (CLDR: `many` covers exact millions, "1 000 000 de notas"). The `_many` strings add the "de" Spanish grammar requires there; they are unverified by a native reader.

## Dates (not in the JSON files)
`apps/web/src/i18n/locales.ts` holds Spanish's date patterns: "ayer, 19:11" for yesterday's edits, "Creación: …" for the creation tooltip, "14 mar, 10:00" for history stamps. All **F**; Keep's Spanish forms (for example "Editada: ayer, 19:11", abbreviated months with or without a dot) need checking.

## Server-side text and the service worker
The server localizes one message: the "Note shared with you" email (SHARE-04) is written in the language the recipient's browser last used (`user_settings.language`, mirrored by the web app). Its Portuguese is Keep's, measured; its English and Spanish (`apps/server/src/modules/sharing/email.ts`) are unverified. Everything else is not localized: the reset-password email, the calendar feed (calendar name, event summaries) and API error messages are English for every user, Portuguese included. Push notifications carry the note title; the fixed words around it ("Reminder", "OpenKeep reminder") are hard-coded English in `apps/web/src/sw.ts`, outside i18next. Localizing any of these needs a per-user language the server does not store yet, so it is left as a follow-up.

## emailToNote
- **F**: all strings (an OpenKeep extra Keep does not have), plus `shell:emailToNote`.

## security
- **F**: all strings (OpenKeep's own account security: passkeys and 2-Step Verification), plus `shell:security` and the sign-in strings added to `auth` for SSO, two-step and passkeys.
