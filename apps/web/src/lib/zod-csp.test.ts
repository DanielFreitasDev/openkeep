import { describe, expect, it, vi } from 'vitest';
import { config, z } from 'zod';
import './zod-csp.js';

describe('zod under the production CSP', () => {
  it('runs jitless, so it never probes for eval', () => {
    expect(config().jitless).toBe(true);
    const probe = vi.spyOn(globalThis, 'Function');
    const schema = z.object({ id: z.string(), n: z.number() });
    expect(schema.parse({ id: 'a', n: 1 })).toEqual({ id: 'a', n: 1 });
    expect(probe).not.toHaveBeenCalled();
    probe.mockRestore();
  });
});
