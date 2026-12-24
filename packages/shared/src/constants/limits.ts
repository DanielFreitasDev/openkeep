/** Content and account limits (Keep parity where known, sane caps elsewhere). */
export const LIMITS = {
  /** Keep rejects titles beyond ~999 chars. */
  noteTitleMax: 999,
  /** Plain text. Keep's help says 19,999; its editor takes 20,000 (2026-12-22). */
  noteBodyTextMax: 20_000,
  /** Backstop for the sanitized HTML representation of the body. */
  noteBodyHtmlMax: 100_000,
  /** Checklist item text cap. */
  itemTextMax: 1_000,
  /**
   * Backstop for an item's rich form (COMP-02): even with every character
   * formatted differently from its neighbours, 1,000 characters fit.
   */
  itemHtmlMax: 32_000,
  /** ~1,000 checklist items per note (Keep parity). */
  itemsPerNoteMax: 1_000,
  /** Notes named in one "Empty trash": a longer trash takes more than one. */
  emptyTrashIdsMax: 10_000,
  /** Keep's help says 50 labels; its web app takes 100 (2026-12-22). */
  labelsPerUserMax: 100,
  /** Personal access tokens (MCP/API) per account. */
  apiTokensPerUserMax: 10,
  /**
   * Outgoing webhooks per account. Low on purpose: every note change fans out
   * to all of them, and a self-hosted box is the one paying for the sockets.
   */
  webhooksPerUserMax: 5,
  /** Addresses one account may allow to write to its note-by-email address. */
  inboundSendersPerUserMax: 10,
  /** Loose `.md` files in one markdown import (the route, the dialog and MCP). */
  markdownFilesPerImportMax: 100,
  /** Saved searches per account — sidebar shortcuts, so a list that still reads. */
  savedSearchesPerUserMax: 20,
  savedSearchNameMax: 60,
  /** A search query string (free text plus operators). */
  searchQueryMax: 500,
  labelNameMax: 255,
  /** What Keep's own fields let one type as a label's name. */
  labelNameTyped: 50,
  /**
   * A label *path* (`Work/Clients/ACME`). Depth is free, so this is only a
   * backstop: the cap on labels already bounds how deep a chain can go.
   */
  labelPathMax: 1_024,
  attachmentsPerNoteMax: 25,
  /** Link previews one note shows, and how long an address with one may be. */
  linkPreviewsPerNoteMax: 20,
  linkUrlMax: 2_000,
  /** Previews taken off a note, remembered so they stay off. */
  hiddenLinksMax: 500,
  /**
   * Characters of text kept per attachment (OCR of an image, transcript of a
   * recording) — the body's own ceiling, so grabbing it can always fit.
   */
  attachmentTextMax: 20_000,
  /** Besides the owner: Keep shares a note among 50 people in all (its script, 2026-12-22). */
  collaboratorsPerNoteMax: 49,
  /** Upload caps: 10 MB and 25 megapixels per image, a mega being 1024 × 1024 as in Keep. */
  imageMaxBytes: 10 * 1024 * 1024,
  imageMaxPixels: 25 * 1024 * 1024,
  /** Audio attachments (Takeout imports and browser recordings). */
  audioMaxBytes: 20 * 1024 * 1024,
  /**
   * A single browser recording stops itself here (10 min). Opus at the
   * recorder's bitrate reaches the byte cap only after hours, so the ceiling
   * that actually matters is a tab left recording by accident.
   */
  audioRecordingMaxSeconds: 600,
  /**
   * Any other file (PDF, office document, archive, text). Higher than an image
   * because a scanned PDF is routinely tens of megabytes, and the ceiling is
   * about a self-hosted disk rather than about what the pipeline can chew.
   */
  fileMaxBytes: 25 * 1024 * 1024,
  /** Displayed filename cap (chip label and Content-Disposition). */
  attachmentFilenameMax: 200,
  /** Takeout archives carry full-size photos — far beyond the image cap. */
  importZipMaxBytes: 512 * 1024 * 1024,
  /**
   * Drawings: what the vectors of one may weigh. A handwritten stroke is about
   * half a kilobyte of JSON, so either cap is some pages of writing; the editor
   * offers a new drawing before it gets there, as Keep does.
   */
  drawingStrokesMax: 10_000,
  drawingPointsPerStrokeMax: 10_000,
  drawingDataMaxBytes: 8 * 1024 * 1024,
  /** Page side ceiling — where a canvas stops growing under the pen. */
  drawingSideMax: 8_192,
  /** Default trash retention before permanent purge, in days (Keep parity; TRASH_RETENTION_DAYS overrides). */
  trashRetentionDays: 7,
  /** Version snapshots kept per note (oldest pruned). */
  versionsPerNoteMax: 50,
  /** "Help me create a list": the request typed into the composer. */
  aiPromptMax: 500,
  /** Items a drafted list may hold — a list to read, not the 1,000-item ceiling. */
  aiListItemsMax: 50,
  /**
   * Characters of text before a note counts as long enough to summarize or
   * title: below it the person can read the note faster than review a draft.
   */
  aiAssistMinChars: 200,
} as const;
