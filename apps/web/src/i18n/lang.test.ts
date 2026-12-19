// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n, { initI18n } from './index.js';

describe('document language', () => {
  afterEach(() => {
    document.documentElement.lang = 'en';
  });

  it('follows the language at init and on languageChanged', async () => {
    await initI18n('pt-BR');
    expect(document.documentElement.lang).toBe('pt-BR');

    await i18n.changeLanguage('en');
    expect(document.documentElement.lang).toBe('en');

    await i18n.changeLanguage('pt-BR');
    expect(document.documentElement.lang).toBe('pt-BR');

    await i18n.changeLanguage('es');
    expect(document.documentElement.lang).toBe('es');
  });

  it('starts in Spanish when asked to', async () => {
    await initI18n('es');
    expect(document.documentElement.lang).toBe('es');
    expect(i18n.t('takeANote', { ns: 'notes' })).toBe('Crear una nota…');
  });

  it('warns about a key the active language lacks, then falls back to English', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await initI18n('es');
    expect(i18n.t('noSuchKey', { ns: 'notes', defaultValue: 'fallback' })).toBe('fallback');
    expect(warn).toHaveBeenCalledWith('[i18n] missing key notes:noSuchKey');
    warn.mockRestore();
  });
});
