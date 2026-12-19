import { describe, expect, it, vi } from 'vitest';
import type { Client } from '../src/lib/api';
import {
  type ClipDeps,
  requireReady,
  saveBlankNote,
  saveClip,
  saveImageClip,
} from '../src/lib/clip';
import { ClipError } from '../src/lib/errors';
import { ImageUnavailable } from '../src/lib/image';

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
    uploadImage: vi.fn(async () => undefined),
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

describe('saveImageClip', () => {
  const imageInput = {
    title: 'Page',
    url: 'https://e.com/a',
    imageUrl: 'https://cdn.e.com/pic.png',
  };
  const image = { bytes: new Uint8Array([1, 2, 3]), mime: 'image/png', name: 'pic.png' };

  it('creates the note with the page link and uploads the image as its attachment', async () => {
    const { deps, client } = setup();
    const result = await saveImageClip(imageInput, async () => image, deps);
    expect(client.createNote).toHaveBeenCalledWith({
      title: 'Page',
      bodyHtml: '<p><a href="https://e.com/a">https://e.com/a</a></p>',
    });
    expect(client.uploadImage).toHaveBeenCalledWith(NOTE_ID, image);
    expect(result).toMatchObject({ noteId: NOTE_ID, imageAttached: true, imageWarning: null });
  });

  it('still saves the note, linking the image, when its bytes cannot be had', async () => {
    const { deps, client } = setup();
    const result = await saveImageClip(
      imageInput,
      async () => {
        throw new ImageUnavailable('unreachable', 'the website does not let the extension read it');
      },
      deps,
    );
    expect(client.uploadImage).not.toHaveBeenCalled();
    expect(client.createNote).toHaveBeenCalledWith({
      title: 'Page',
      bodyHtml:
        '<p><a href="https://e.com/a">https://e.com/a</a></p><p><a href="https://cdn.e.com/pic.png">https://cdn.e.com/pic.png</a></p>',
    });
    expect(result.imageAttached).toBe(false);
    expect(result.imageWarning).toContain('does not let the extension read it');
    expect(result.imageWarning).toContain('links to it instead');
  });

  it('reports an upload the instance refused, keeping the note', async () => {
    const { deps } = setup({
      client: {
        uploadImage: vi.fn(async () => {
          throw new ClipError('quota', 'Your storage quota is full.', 413);
        }),
      },
    });
    const result = await saveImageClip(imageInput, async () => image, deps);
    expect(result.noteId).toBe(NOTE_ID);
    expect(result.imageAttached).toBe(false);
    expect(result.imageWarning).toBe(
      'The note was saved, but the image could not be attached: Your storage quota is full.',
    );
  });

  it('does not touch the instance when it is not set up', async () => {
    const { deps, client } = setup({ settings: null });
    const getImage = vi.fn(async () => image);
    await expect(saveImageClip(imageInput, getImage, deps)).rejects.toMatchObject({
      code: 'not_configured',
    });
    expect(getImage).not.toHaveBeenCalled();
    expect(client.createNote).not.toHaveBeenCalled();
  });
});

describe('saveBlankNote', () => {
  it('creates a note from what was typed, with no page link', async () => {
    const { deps, client } = setup();
    const result = await saveBlankNote({ title: 'Idea', text: 'first\n\nsecond' }, 'label-1', deps);
    expect(client.createNote).toHaveBeenCalledWith({
      title: 'Idea',
      bodyHtml: '<p>first</p><p>second</p>',
    });
    expect(client.attachLabel).toHaveBeenCalledWith(NOTE_ID, 'label-1');
    expect(result.noteId).toBe(NOTE_ID);
  });

  it('never creates an empty note', async () => {
    const { deps, client } = setup();
    await expect(saveBlankNote({ title: '  ', text: '\n ' }, null, deps)).rejects.toMatchObject({
      code: 'invalid_note',
    });
    expect(client.createNote).not.toHaveBeenCalled();
  });
});
