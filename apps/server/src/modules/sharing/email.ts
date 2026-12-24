import { escapeHtml } from '@openkeep/shared';
import { and, asc, eq, or } from 'drizzle-orm';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { user } from '../../db/schema/auth.js';
import { noteItems, noteMembers, notes } from '../../db/schema/notes.js';
import { userSettings } from '../../db/schema/settings.js';
import type { Mailer } from '../../lib/mailer.js';
import { fromAddress } from '../../lib/mailer.js';

/**
 * Keep mails a new collaborator (Help Center 16914649: "Collaborators receive a
 * notification email"). Observed on keep.google.com 2026-12-19, sharing both
 * ways between an English and a Portuguese account:
 *
 * - The subject, the sentence, the button and the footer are in the
 *   recipient's language; the "via" in the sender's name is in the sender's
 *   ("<name> (via Google Keep)", "<name> (pelo Google Keep)").
 * - From a no-reply address, with the owner as Reply-To.
 * - Subject "Note shared with you", followed by `: "<title>"` when the note
 *   has a title.
 * - "<name> (<address>) shared a note with you.", the note's title (else its
 *   text) at 22px, an "Open in Keep" button and a footer band.
 *
 * OpenKeep says its own name and shows its own icon where Keep says and shows
 * Google's (brand differences). Keep writes the owner's given name in the
 * sentence; OpenKeep keeps one display name and writes it whole. The Spanish
 * wording was not observed.
 */

export interface ShareEmailJob {
  noteId: string;
  recipientId: string;
  /** Who shared it: the owner, or someone who edits it. The name is the queued jobs'. */
  ownerId: string;
}

export type EnqueueShareEmail = (job: ShareEmailJob) => Promise<void>;

interface Strings {
  subject: string;
  /** `name` and `address` arrive escaped (html) or raw (text), as the caller needs. */
  intro: (name: string, address: string) => string;
  open: string;
  /** What follows the brand in the footer band, as Keep words it (EN has no colon). */
  footer: string;
  /** The sender's "via", in the sender's own language. */
  via: string;
}

const STRINGS: Record<'en' | 'pt-BR' | 'es', Strings> = {
  // Observed on keep.google.com (brand replaced).
  en: {
    subject: 'Note shared with you',
    intro: (name, address) => `${name} (${address}) shared a note with you.`,
    open: 'Open in OpenKeep',
    footer: ' Save your thoughts, wherever you are.',
    via: 'via',
  },
  // Observed on keep.google.com (brand replaced).
  'pt-BR': {
    subject: 'Nota compartilhada com você',
    intro: (name, address) => `${name} (${address}) compartilhou uma nota com você.`,
    open: 'Abrir no OpenKeep',
    footer: ': registre suas ideias, onde quer que esteja.',
    via: 'pelo',
  },
  // Unverified translation.
  es: {
    subject: 'Nota compartida contigo',
    intro: (name, address) => `${name} (${address}) ha compartido una nota contigo.`,
    open: 'Abrir en OpenKeep',
    footer: ': guarda tus ideas, estés donde estés.',
    via: 'via',
  },
};

function stringsFor(language: string | null): Strings {
  if (language === 'pt-BR' || language?.startsWith('pt')) return STRINGS['pt-BR'];
  if (language?.startsWith('es')) return STRINGS.es;
  return STRINGS.en;
}

/** One line of the note under the sentence; the rest is one click away. */
const MAX_TEXT_CHARS = 100;

function oneLine(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > MAX_TEXT_CHARS ? `${line.slice(0, MAX_TEXT_CHARS)}…` : line;
}

export interface ShareEmailInput {
  ownerName: string;
  ownerEmail: string;
  /** The owner's interface language: the "via" in the sender's name. */
  ownerLanguage: string | null;
  recipientEmail: string;
  /** The recipient's interface language: everything else. */
  language: string | null;
  title: string;
  /** The note's first line of text (or first item), shown when it has no title. */
  text: string;
  link: string;
  /** The instance's address: its icon and the footer's link. */
  appUrl: string;
  from: string;
}

export interface ShareEmailMessage {
  from: { name: string; address: string };
  replyTo: { name: string; address: string };
  to: string;
  subject: string;
  text: string;
  html: string;
}

export function buildShareEmail(input: ShareEmailInput): ShareEmailMessage {
  const s = stringsFor(input.language);
  const via = stringsFor(input.ownerLanguage).via;
  const name = input.ownerName.trim() || input.ownerEmail;
  const title = oneLine(input.title);
  const shown = title || oneLine(input.text);
  const appUrl = input.appUrl.replace(/\/+$/, '');
  const subject = title ? `${s.subject}: "${title}"` : s.subject;

  const text = [
    s.intro(name, input.ownerEmail),
    ...(shown ? [shown] : []),
    `${s.open}: ${input.link}`,
    `OpenKeep${s.footer}`,
  ].join('\n\n');

  // Keep's markup, measured in Gmail: a 680px column in a #dadce0 frame, the
  // icon at 96px, the sentence at 14px #444, the note at 22px, a yellow
  // 215px button and a #fef7e0 footer band.
  const sentence = s.intro(
    escapeHtml(name),
    `<a href="mailto:${escapeHtml(input.ownerEmail)}">${escapeHtml(input.ownerEmail)}</a>`,
  );
  const html = `<!DOCTYPE html><html><body style="margin:0"><div style="background:white"><div style="border:1px solid #dadce0;font-family:'Google Sans',Roboto,sans-serif;color:#000;line-height:21px;margin:auto;width:90%;min-width:200px;max-width:680px">
<img src="${escapeHtml(appUrl)}/pwa-192.png" alt="OpenKeep logo" height="96" width="96" style="margin-left:auto;margin-right:auto;display:block;margin-top:16px">
<div style="padding:16px 0 0 0;font-size:14px;line-height:18px;color:#444;margin:auto;width:70%;text-align:center">${sentence}</div>
${shown ? `<div style="padding:16px 0 0 0;margin:auto;width:70%;text-align:center;font-size:22px;text-decoration:none;color:#000">${escapeHtml(shown)}</div>\n` : ''}<div style="padding:24px 16px 24px 16px;margin:auto;width:0;min-width:215px"><a href="${escapeHtml(input.link)}" style="background-color:#fbbc04;border-radius:5px;color:black;display:inline-block;font-size:16px;font-weight:500;min-height:36px;line-height:36px;min-width:215px;outline:0;text-align:center;text-decoration:none">${escapeHtml(s.open)}</a></div>
<div style="background-color:#fef7e0;padding:8px"><a href="${escapeHtml(appUrl)}" style="text-decoration:none;color:#3c4043;font-size:14px;font-family:Roboto,sans-serif"><span style="color:#3c4043;font-size:16px;margin-right:10px;font-family:'Google Sans',Roboto,sans-serif;font-weight:500">OpenKeep</span>${escapeHtml(s.footer)}</a></div>
</div></div></body></html>`;

  return {
    from: { name: `${name} (${via} OpenKeep)`, address: input.from },
    replyTo: { name, address: input.ownerEmail },
    to: input.recipientEmail,
    subject,
    text,
    html,
  };
}

/**
 * `share-email` worker body. Reads everything at delivery time: a person
 * removed again before the job ran, or a note gone to the trash, gets nothing.
 * A transport failure is rethrown so pg-boss retries it.
 */
export async function sendShareEmailJob(
  db: Db,
  mailer: Mailer,
  config: Config,
  job: ShareEmailJob,
): Promise<'sent' | 'skipped'> {
  const [row] = await db
    .select({
      title: notes.title,
      bodyText: notes.bodyText,
      type: notes.type,
      trashedAt: notes.trashedAt,
    })
    .from(notes)
    .innerJoin(
      noteMembers,
      and(eq(noteMembers.noteId, notes.id), eq(noteMembers.userId, job.recipientId)),
    )
    .where(eq(notes.id, job.noteId))
    .limit(1);
  if (!row || row.trashedAt !== null) return 'skipped';

  const sharers = await db
    .select({ userId: noteMembers.userId, locked: noteMembers.locked })
    .from(noteMembers)
    .where(
      and(
        eq(noteMembers.noteId, job.noteId),
        or(eq(noteMembers.userId, job.ownerId), eq(noteMembers.role, 'owner')),
      ),
    );
  if (!sharers.some((m) => m.userId === job.ownerId)) return 'skipped';
  // The protection of the owner, or of whoever shares, hides the words from
  // every surface; mail is one.
  const hidden = sharers.some((m) => m.locked);

  const person = (id: string) =>
    db
      .select({ name: user.name, email: user.email, language: userSettings.language })
      .from(user)
      .leftJoin(userSettings, eq(userSettings.userId, user.id))
      .where(eq(user.id, id))
      .limit(1);
  const [[owner], [recipient]] = await Promise.all([person(job.ownerId), person(job.recipientId)]);
  if (!owner || !recipient) return 'skipped';

  let text = '';
  if (!hidden) {
    if (row.type === 'list') {
      const [first] = await db
        .select({ text: noteItems.text })
        .from(noteItems)
        .where(eq(noteItems.noteId, job.noteId))
        .orderBy(asc(noteItems.position), asc(noteItems.id))
        .limit(1);
      text = first?.text ?? '';
    } else {
      text = row.bodyText.split('\n').find((l) => l.trim()) ?? '';
    }
  }

  const kind = row.type === 'list' ? 'LIST' : 'NOTE';
  const appUrl = config.APP_URL.replace(/\/+$/, '');
  const message = buildShareEmail({
    ownerName: owner.name,
    ownerEmail: owner.email,
    ownerLanguage: owner.language,
    recipientEmail: recipient.email,
    language: recipient.language,
    title: hidden ? '' : row.title,
    text,
    link: `${appUrl}/#${kind}/${job.noteId}`,
    appUrl,
    from: fromAddress(config),
  });
  await mailer.sendMail(message);
  return 'sent';
}
