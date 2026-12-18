// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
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
  });
});
