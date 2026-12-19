import type { AiListResult } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { draftList } from '../../lib/ai-api.js';
import { KeepSpinner } from '../KeepSpinner.js';
import { aiErrorKey } from './AiReviewDialog.js';

/**
 * "Help me create a list": the request box. Runs the request while open (a
 * Cancel or an unmount aborts it upstream) and hands the draft to the caller,
 * which turns it into an ordinary list — the composer's draft on the desktop,
 * a new note on the phone. A failure keeps the request typed, with the reason.
 */
export function AiListForm({
  onDrafted,
  onCancel,
}: {
  onDrafted: (result: AiListResult) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('ai');
  const [prompt, setPrompt] = useState('');
  const [working, setWorking] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const generate = () => {
    const text = prompt.trim();
    if (text === '' || working) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setWorking(true);
    setErrorKey(null);
    draftList(text, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) onDrafted(result);
      },
      (err: unknown) => {
        if (controller.signal.aborted) return;
        setWorking(false);
        setErrorKey(aiErrorKey(err));
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-2 px-4 pt-3 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        generate();
      }}
    >
      <label htmlFor="ai-list-prompt" className="font-display font-medium text-on-surface text-sm">
        {t('listPromptLabel')}
      </label>
      <input
        id="ai-list-prompt"
        // biome-ignore lint/a11y/noAutofocus: the box opens on request, to be typed in
        autoFocus
        type="text"
        value={prompt}
        maxLength={LIMITS.aiPromptMax}
        placeholder={t('listPromptPlaceholder')}
        readOnly={working}
        onChange={(e) => {
          setPrompt(e.target.value);
          setErrorKey(null);
        }}
        className="w-full rounded border border-(--outline) bg-transparent px-2 py-1.5 font-display text-base text-on-surface outline-none placeholder:text-(--k-composer-hint) focus:border-(--primary)"
      />
      <div aria-live="polite" className="min-h-5 text-sm">
        {working && (
          <span className="flex items-center gap-2 text-on-surface-variant">
            <KeepSpinner className="text-(--primary)" />
            {t('working')}
          </span>
        )}
        {errorKey && (
          <span role="alert" className="text-red-600 dark:text-red-400">
            {t(errorKey)}
          </span>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          className="rounded px-4 py-2 font-medium text-on-surface text-sm outline-none hover:bg-(--surface-hover) focus-visible:bg-(--surface-hover)"
          onClick={onCancel}
        >
          {t('common:cancel')}
        </button>
        <button
          type="submit"
          disabled={working || prompt.trim() === ''}
          className="rounded px-4 py-2 font-medium text-primary text-sm outline-none hover:bg-(--surface-hover) focus-visible:bg-(--surface-hover) disabled:opacity-50"
        >
          {t('create')}
        </button>
      </div>
    </form>
  );
}
