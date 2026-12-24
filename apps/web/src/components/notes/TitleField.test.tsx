// @vitest-environment happy-dom
import type { Label } from '@openkeep/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TitleField, type TitleHandle } from './TitleField.js';

const handle = createRef<TitleHandle>();
const onLeave = vi.fn();
const onChange = vi.fn();

function open(title: string, readOnly = false) {
  render(
    <TitleField
      handleRef={handle}
      defaultValue={title}
      label="Title"
      placeholder="Title"
      readOnly={readOnly}
      links={{ labels: [{ id: 'l1', name: 'Work' } as Label], labelHref: (id) => `/#label/${id}` }}
      className=""
      onChange={onChange}
      onLeave={onLeave}
    />,
  );
  const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Title' });
  field.focus();
  return field;
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('the title of a note', () => {
  it('goes on to the note by Enter or ↓ at its end, and breaks the line anywhere else', () => {
    const field = open('Trip to Rome');
    field.setSelectionRange(4, 4);
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(field, { key: 'ArrowDown' })).toBe(true);
    expect(onLeave).not.toHaveBeenCalled();

    field.setSelectionRange(12, 12);
    // Prevented: the title must not take the line break as well.
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false);
    expect(fireEvent.keyDown(field, { key: 'ArrowDown' })).toBe(false);
    expect(onLeave).toHaveBeenCalledTimes(2);
  });

  it('marks its addresses and the note’s labels up, under the words being typed', () => {
    const field = open('Ask #work about example.com, not #play');
    const under = field.parentElement?.querySelector('[aria-hidden]');
    const links = [...(under?.querySelectorAll('a') ?? [])];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['#work', '/#label/l1'],
      ['example.com', 'http://example.com'],
    ]);
    fireEvent.change(field, { target: { value: 'Ask nobody' } });
    expect(onChange).toHaveBeenCalledWith('Ask nobody');
    expect(under?.querySelector('a')).toBeNull();
  });

  it('takes a change from outside without moving the caret', () => {
    const field = open('Trip to Rome');
    field.setSelectionRange(4, 4);
    handle.current?.write('Trip to Paris');
    expect(field.value).toBe('Trip to Paris');
    expect(field.selectionStart).toBe(4);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the keys to itself while it is read only', () => {
    const field = open('Trip to Rome', true);
    field.setSelectionRange(12, 12);
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(true);
    expect(onLeave).not.toHaveBeenCalled();
  });
});
