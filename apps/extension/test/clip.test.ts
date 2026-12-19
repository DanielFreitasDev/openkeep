import { describe, expect, it, vi } from 'vitest';
import type { Client } from '../src/lib/api';
import { type ClipDeps, requireReady, saveClip } from '../src/lib/clip';
import { ClipError } from '../src/lib/errors';

const SETTINGS = { origin: 'https://keep.example.com', token: `okp_${'a'.repeat(43)}` };
const NOTE_ID = '0195e5f0-1111-7222-8333-444455556666';

function setup({
  settings = SETTINGS as typeof SETTINGS | null,
  permission = true,
  client = {} as Partial<Client>,
} = {}) {
  const fullClient: Client = {
    verify: vi.fn(),
    listLabels: vi.fn(async () => []),
    createNote: vi.fn(async () => ({ id: NOTE_ID, title: 'T' })),
    attachLabel: vi.fn(async () => undefined),
    ...client,
  };
  const deps: ClipDeps = {
    loadState: vi.fn(async () => ({ settings, lastLabelId: null })),
    rememberLabel: vi.fn(async () => undefined),
    hasPermission: vi.fn(async () => permission),
    createClient: vi.fn(() => fullClient),
  };
  return { deps, client: fullClient };
}

const input = { title: 'Page', url: 'https://e.com/a', selection: 'quoted', comment: 'mine' };

describe('requireReady', () => {
  it('asks the user to set up the extension first', async () => {
    const { deps } = setup({ settings: null });
    await expect(requireReady(deps)).rejects.toMatchObject({ code: 'not_configured' });
  });

  it('notices when the browser no longer grants access to the instance', async () => {
    const { deps } = setup({ permission: false });
    const err = await requireReady(deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ClipError);
    expect(err).toMatchObject({ code: 'permission_missing' });
    expect((err as ClipError).message).toContain('keep.example.com');
    expect(deps.hasPermission).toHaveBeenCalledWith(SETTINGS.origin);
  });
});

describe('saveClip', () => {
  it('creates the note and returns the link that opens it', async () => {
    const { deps, client } = setup();
    const result = await saveClip(input, null, deps);
    expect(result).toMatchObject({
      noteId: NOTE_ID,
      noteUrl: `https://keep.example.com/?note=${NOTE_ID}`,
      title: 'Page',
      labelWarning: null,
    });
    expect(client.createNote).toHaveBeenCalledWith({
      title: 'Page',
      bodyHtml: expect.stringContaining('<blockquote><p>quoted</p></blockquote>'),
    });
    expect(client.attachLabel).not.toHaveBeenCalled();
  });

  it('attaches the chosen label and remembers it', async () => {
    const { deps, client } = setup();
    await saveClip(input, 'label-1', deps);
    expect(client.attachLabel).toHaveBeenCalledWith(NOTE_ID, 'label-1');
    expect(deps.rememberLabel).toHaveBeenCalledWith('label-1');
  });

  it('keeps the note when only the label fails, and says so', async () => {
    const { deps } = setup({
      client: {
        attachLabel: vi.fn(async () => {
          throw new ClipError('invalid_note', 'The label no longer exists.', 404);
        }),
      },
    });
    const result = await saveClip(input, 'gone', deps);
    expect(result.noteId).toBe(NOTE_ID);
    expect(result.labelWarning).toMatch(/saved, but the label could not be added/);
  });

  it('does not touch the network without a grant', async () => {
    const { deps, client } = setup({ permission: false });
    await expect(saveClip(input, null, deps)).rejects.toMatchObject({ code: 'permission_missing' });
    expect(deps.createClient).not.toHaveBeenCalled();
    expect(client.createNote).not.toHaveBeenCalled();
  });

  it('passes a failed save on and never attaches a label to a note that does not exist', async () => {
    const { deps, client } = setup({
      client: {
        createNote: vi.fn(async () => {
          throw new ClipError('unauthorized', 'revoked', 401);
        }),
      },
    });
    await expect(saveClip(input, 'label-1', deps)).rejects.toMatchObject({ code: 'unauthorized' });
    expect(client.attachLabel).not.toHaveBeenCalled();
    expect(deps.rememberLabel).not.toHaveBeenCalled();
  });
});
