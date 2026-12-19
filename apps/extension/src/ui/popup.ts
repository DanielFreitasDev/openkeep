import { createClient } from '../lib/api';
import { requireReady, saveBlankNote, saveClip } from '../lib/clip';
import { ClipError } from '../lib/errors';
import { labelPaths } from '../lib/labels';
import { readPage } from '../lib/page';
import { loadState } from '../lib/settings';
import { originPattern } from '../lib/url';
import { el, showBanner } from './dom';

const errorBox = el('error');
const grantButton = el<HTMLButtonElement>('grant');
const optionsButton = el<HTMLButtonElement>('open-options');
const loading = el('loading');
const form = el<HTMLFormElement>('form');
const titleInput = el<HTMLInputElement>('title');
const sourceLine = el('source');
const selectionGroup = el('selection-group');
const useSelection = el<HTMLInputElement>('use-selection');
const selectionPreview = el('selection-preview');
const commentInput = el<HTMLTextAreaElement>('comment');
const labelSelect = el<HTMLSelectElement>('label');
const labelHint = el('label-hint');
const saveButton = el<HTMLButtonElement>('save');
const done = el('done');
const doneText = el('done-text');
const doneWarning = el('done-warning');
const openNote = el<HTMLAnchorElement>('open-note');
const heading = el('heading');
const commentLabel = el('comment-label');
const commentHint = el('comment-hint');

/**
 * `?blank=1`: the toolbar menu's "New blank note". Nothing about the page is
 * read or linked, and nothing exists in OpenKeep until the person saves.
 */
const blank = new URLSearchParams(location.search).get('blank') === '1';

let pageUrl = '';
let selectionText = '';

function fail(err: unknown): void {
  const clip = err instanceof ClipError ? err : null;
  showBanner(
    errorBox,
    'error',
    clip ? clip.message : 'Something went wrong while talking to OpenKeep.',
  );
  grantButton.hidden = clip?.code !== 'permission_missing';
  optionsButton.hidden = !clip?.needsSettings;
}

function clearError(): void {
  errorBox.hidden = true;
}

/** The tab the popup acts on: `?tab=<id>` when given, else the active tab of this window. */
async function targetTab(): Promise<chrome.tabs.Tab> {
  const wanted = Number(new URLSearchParams(location.search).get('tab'));
  if (Number.isInteger(wanted) && wanted > 0) return chrome.tabs.get(wanted);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new ClipError('unexpected', 'There is no active tab to save.');
  return tab;
}

async function loadLabels(): Promise<void> {
  const { settings, lastLabelId } = await loadState();
  if (!settings) return;
  try {
    const labels = labelPaths(await createClient(settings).listLabels());
    for (const { id, path } of labels) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = path;
      labelSelect.append(option);
    }
    if (lastLabelId && labels.some((l) => l.id === lastLabelId)) labelSelect.value = lastLabelId;
  } catch (err) {
    labelHint.hidden = false;
    labelHint.textContent = `Labels could not be loaded${err instanceof ClipError ? `: ${err.message}` : '.'}`;
  }
}

async function init(): Promise<void> {
  clearError();
  loading.hidden = false;
  form.hidden = true;
  try {
    await requireReady();
    if (blank) {
      heading.textContent = 'New blank note';
      document.title = 'New blank note';
      commentLabel.textContent = 'Note';
      commentHint.remove();
      commentInput.rows = 8;
      sourceLine.hidden = true;
      selectionGroup.hidden = true;
      form.hidden = false;
      loading.hidden = true;
      titleInput.focus();
      await loadLabels();
      return;
    }
    const page = await readPage(await targetTab());
    pageUrl = page.url;
    selectionText = page.selection.trim();
    titleInput.value = page.title;
    sourceLine.textContent = page.url;
    selectionGroup.hidden = selectionText === '';
    selectionPreview.textContent = selectionText;
    form.hidden = false;
    loading.hidden = true;
    (selectionText === '' ? commentInput : saveButton).focus();
    await loadLabels();
  } catch (err) {
    loading.hidden = true;
    fail(err);
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void (async () => {
    clearError();
    saveButton.disabled = true;
    saveButton.textContent = 'Saving…';
    try {
      const result = blank
        ? await saveBlankNote(
            { title: titleInput.value, text: commentInput.value },
            labelSelect.value || null,
          )
        : await saveClip(
            {
              title: titleInput.value,
              url: pageUrl,
              selection: useSelection.checked ? selectionText : '',
              comment: commentInput.value,
            },
            labelSelect.value || null,
          );
      form.hidden = true;
      done.hidden = false;
      doneText.textContent = result.truncated
        ? 'Saved to OpenKeep (the text was shortened to fit a note).'
        : 'Saved to OpenKeep.';
      doneWarning.hidden = result.labelWarning === null;
      doneWarning.textContent = result.labelWarning ?? '';
      openNote.href = result.noteUrl;
      openNote.focus();
    } catch (err) {
      fail(err);
      saveButton.disabled = false;
      saveButton.textContent = 'Save to OpenKeep';
    }
  })();
});

// Ctrl/Cmd+Enter saves from the note field.
commentInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    form.requestSubmit();
  }
});

optionsButton.addEventListener('click', () => {
  void chrome.runtime.openOptionsPage();
});

// A click is a user gesture, which `permissions.request` requires.
grantButton.addEventListener('click', () => {
  void (async () => {
    const { settings } = await loadState();
    if (!settings) return;
    const granted = await chrome.permissions.request({ origins: [originPattern(settings.origin)] });
    if (granted) void init();
  })();
});

void init();
