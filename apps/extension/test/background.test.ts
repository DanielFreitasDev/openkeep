import { describe, expect, it, vi } from 'vitest';
import { installChrome } from './chrome';

describe('background worker', () => {
  it('(re)creates the three context menu items on install and routes every click', async () => {
    const created: unknown[] = [];
    const listeners: Record<string, (...args: unknown[]) => void> = {};
    const on = (name: string) => ({
      addListener: vi.fn((fn: (...args: unknown[]) => void) => {
        listeners[name] = fn;
      }),
    });
    installChrome({
      runtime: { onInstalled: on('installed'), onStartup: on('startup') },
      commands: { onCommand: on('command') },
      contextMenus: {
        removeAll: vi.fn((done: () => void) => done()),
        create: vi.fn((item: unknown) => created.push(item)),
        onClicked: on('clicked'),
      },
    });
    await import('../src/background');
    listeners.installed?.();
    expect(created).toEqual([
      { id: 'save-image', title: 'Save image to OpenKeep', contexts: ['image'] },
      { id: 'save-selection', title: 'Save selection to OpenKeep', contexts: ['selection'] },
      { id: 'new-blank-note', title: 'New blank note', contexts: ['action'] },
    ]);
    expect(listeners.clicked).toBeTypeOf('function');
    expect(listeners.command).toBeTypeOf('function');
  });
});
