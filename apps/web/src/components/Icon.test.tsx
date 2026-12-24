// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Icon } from './Icon.js';

const ARROW = '<svg><path d="M0 0" /></svg>';

describe('Icon', () => {
  afterEach(cleanup);

  it('keeps its drawing through a render, so a click that is under way is not lost', () => {
    const { container, rerender } = render(<Icon svg={ARROW} size={18} />);
    const drawing = container.querySelector('svg');
    rerender(<Icon svg={ARROW} size={18} className="opacity-54" />);
    expect(container.querySelector('svg')).toBe(drawing);
    rerender(<Icon svg="<svg></svg>" size={18} />);
    expect(container.querySelector('svg')).not.toBe(drawing);
  });
});
