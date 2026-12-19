import { escapeHtml } from '@openkeep/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { user } from '../../db/schema/auth.js';
import { noteItems, noteMembers, notes } from '../../db/schema/notes.js';
import { userSettings } from '../../db/schema/settings.js';
import type { Mailer } from '../../lib/mailer.js';
import { fromAddress } from '../../lib/mailer.js';

/**
 * Keep mails a new collaborator (Help Center 16914649: "Collaborators receive a
 * notification email"). Measured in pt-BR on 2026-12-19: from "<owner> (via
 * Google Keep)", subject "Nota compartilhada com você", "<owner> (<address>)
 * compartilhou uma nota com você.", the note's text, an "Abrir no Keep" button
 * and a one-line footer. OpenKeep says its own name where Keep says Google's
 * (a brand difference); the English and Spanish wording was not observed.
 */

export interface ShareEmailJob {
  noteId: string;
  recipientId: string;
  ownerId: string;
}

export type EnqueueShareEmail = (job: ShareEmailJob) => Promise<void>;

interface Strings {
  subject: string;
  intro: (name: string, address: string) => string;
  open: string;
  footer: string;
}

const STRINGS: Record<'en' | 'pt-BR' | 'es', Strings> = {
  // Unverified: Keep's English template was not captured.
  en: {
    subject: 'Note shared with you',
    intro: (name, address) => `${name} (${address}) shared a note with you.`,
    open: 'Open in OpenKeep',
    footer: 'OpenKeep: capture what’s on your mind, wherever you are.',
  },
  // Observed on keep.google.com (brand replaced).
  'pt-BR': {
    subject: 'Nota compartilhada com você',
    intro: (name, address) => `${name} (${address}) compartilhou uma nota com você.`,
    open: 'Abrir no OpenKeep',
    footer: 'OpenKeep: registre suas ideias, onde quer que esteja.',
  },
  // Unverified translation.
  es: {
    subject: 'Nota compartida contigo',
    intro: (name, address) => `${name} (${address}) ha compartido una nota contigo.`,
    open: 'Abrir en OpenKeep',
    footer: 'OpenKeep: guarda tus ideas, estés donde estés.',
  },
};

function stringsFor(language: string | null): Strings {
  if (language === 'pt-BR' || language?.startsWith('pt')) return STRINGS['pt-BR'];
  if (language?.startsWith('es')) return STRINGS.es;
  return STRINGS.en;
}

/** Enough of the note to recognise it; the rest is one click away. */
const MAX_NOTE_CHARS = 2000;

export interface ShareEmailInput {
  ownerName: string;
  ownerEmail: string;
  recipientEmail: string;
  language: string | null;
  title: string;
  /** Plain text of the body, or the checklist items as lines. */
  lines: string[];
  link: string;
  from: string;
}

export interface ShareEmailMessage {
  from: { name: string; address: string };
  to: string;
  subject: string;
  text: string;
  html: string;
}

export function buildShareEmail(input: ShareEmailInput): ShareEmailMessage {
  const s = stringsFor(input.language);
  const name = input.ownerName.trim() || input.ownerEmail;
  let budget = MAX_NOTE_CHARS;
  const lines: string[] = [];
  for (const line of input.lines) {
    if (budget <= 0) break;
    const cut = line.length > budget ? `${line.slice(0, budget)}…` : line;
    lines.push(cut);
    budget -= cut.length;
  }
  if (budget <= 0 && lines.length < input.lines.length) lines.push('…');
  const intro = s.intro(name, input.ownerEmail);

  const text = [
    intro,
    '',
    ...(input.title ? [input.title] : []),
    ...lines,
    '',
    `${s.open}: ${input.link}`,
    '',
    s.footer,
  ].join('\n');

  const html = `<!DOCTYPE html><html><body style="font-family:Roboto,Arial,sans-serif;color:#202124">
<p>${escapeHtml(intro)}</p>
<div style="border:1px solid #e0e0e0;border-radius:8px;padding:12px 16px;margin:16px 0;max-width:520px">
${input.title ? `<p style="font-weight:500;font-size:16px;margin:0 0 8px">${escapeHtml(input.title)}</p>` : ''}${lines
  .map((l) => `<p style="margin:0">${escapeHtml(l) || '&nbsp;'}</p>`)
  .join('')}
</div>
<p><a href="${escapeHtml(input.link)}" style="display:inline-block;background:#1a73e8;color:#fff;text-decoration:none;padding:8px 24px;border-radius:4px;font-weight:500">${escapeHtml(s.open)}</a></p>
<p style="color:#5f6368;font-size:12px">${escapeHtml(s.footer)}</p>
</body></html>`;

  return {
    from: { name: `${name} (via OpenKeep)`, address: input.from },
    to: input.recipientEmail,
    subject: s.subject,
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
      ownerId: notes.ownerId,
    })
    .from(notes)
    .innerJoin(
      noteMembers,
      and(eq(noteMembers.noteId, notes.id), eq(noteMembers.userId, job.recipientId)),
    )
    .where(eq(notes.id, job.noteId))
    .limit(1);
  if (!row || row.trashedAt !== null || row.ownerId !== job.ownerId) return 'skipped';

  // The owner's own protection hides the words from every surface; mail is one.
  const [ownerMember] = await db
    .select({ locked: noteMembers.locked })
    .from(noteMembers)
    .where(and(eq(noteMembers.noteId, job.noteId), eq(noteMembers.userId, job.ownerId)))
    .limit(1);
  const hidden = ownerMember?.locked ?? false;

  const [owner] = await db
    .select({ name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, job.ownerId))
    .limit(1);
  const [recipient] = await db
    .select({ email: user.email, language: userSettings.language })
    .from(user)
    .leftJoin(userSettings, eq(userSettings.userId, user.id))
    .where(eq(user.id, job.recipientId))
    .limit(1);
  if (!owner || !recipient) return 'skipped';

  let lines: string[] = [];
  if (!hidden) {
    if (row.type === 'list') {
      const items = await db
        .select({ text: noteItems.text, checked: noteItems.checked })
        .from(noteItems)
        .where(eq(noteItems.noteId, job.noteId))
        .orderBy(asc(noteItems.position), asc(noteItems.id));
      lines = items.map((i) => `${i.checked ? '☑' : '☐'} ${i.text}`);
    } else {
      lines = row.bodyText.split('\n');
    }
  }

  const kind = row.type === 'list' ? 'LIST' : 'NOTE';
  const message = buildShareEmail({
    ownerName: owner.name,
    ownerEmail: owner.email,
    recipientEmail: recipient.email,
    language: recipient.language,
    title: hidden ? '' : row.title,
    lines,
    link: `${config.APP_URL.replace(/\/+$/, '')}/#${kind}/${job.noteId}`,
    from: fromAddress(config),
  });
  await mailer.sendMail(message);
  return 'sent';
}
