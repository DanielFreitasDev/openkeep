import { labelPath } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { labelPaths } from '../src/lib/labels';

const labels = [
  { id: 'b', name: 'Ideas', parentId: 'a', position: 'a0' },
  { id: 'a', name: 'Work', parentId: null, position: 'a0' },
  { id: 'c', name: 'Ideas', parentId: null, position: 'a1' },
  { id: 'd', name: 'archive', parentId: 'a', position: 'a1' },
];

describe('labelPaths', () => {
  it('names labels by path, like the rest of OpenKeep, sorted case-insensitively', () => {
    expect(labelPaths(labels).map((l) => l.path)).toEqual([
      'Ideas',
      'Work',
      'Work/archive',
      'Work/Ideas',
    ]);
  });

  it('agrees with the shared helper the web app uses', () => {
    for (const { id, path } of labelPaths(labels)) expect(path).toBe(labelPath(labels, id));
  });

  it('survives a cycle in corrupt data', () => {
    const cyclic = [
      { id: 'x', name: 'X', parentId: 'y', position: 'a' },
      { id: 'y', name: 'Y', parentId: 'x', position: 'a' },
    ];
    expect(labelPaths(cyclic)).toHaveLength(2);
  });
});
