// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as layout from '../lib/layout.js';
import { TooltipHost } from './Tooltip.js';

const nextFrame = () => act(async () => void (await new Promise((r) => requestAnimationFrame(r))));
const tip = () => screen.queryByTestId('tooltip')?.textContent;
const focus = (name: string) => act(() => screen.getByRole('button', { name }).focus());

describe('the focus a script gives', () => {
  beforeEach(() => {
    // As after a click: the browser draws no focus ring, and so no tip either.
    const { matches } = Element.prototype;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
      return selector !== ':focus-visible' && matches.call(this, selector);
    });
    render(
      <>
        <button type="button" aria-label="Pin" data-tooltip="Pin" />
        <button
          type="button"
          aria-label="Go back"
          data-tooltip="Go back"
          data-tooltip-on-focus=""
        />
        <button
          type="button"
          aria-label="Collaborator"
          data-tooltip="Collaborator"
          data-tooltip-on-focus="rest"
        />
        <p>words</p>
        <TooltipHost />
      </>,
    );
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('brings the tip of a button that asks for it, and of no other', async () => {
    focus('Pin');
    await nextFrame();
    expect(tip()).toBeUndefined();
    focus('Go back');
    await nextFrame();
    expect(tip()).toBe('Go back');
    // The pointer resting somewhere without a tip of its own does not take it away.
    fireEvent.pointerOver(screen.getByText('words'));
    expect(tip()).toBe('Go back');
    focus('Pin');
    expect(tip()).toBeUndefined();
  });

  it('brings it as late as under the pointer where it is asked to wait', () => {
    vi.useFakeTimers();
    focus('Collaborator');
    act(() => vi.advanceTimersByTime(199));
    expect(tip()).toBeUndefined();
    act(() => vi.advanceTimersByTime(1));
    expect(tip()).toBe('Collaborator');
    vi.useRealTimers();
  });

  it('brings none for a press, nor in the phone layout', async () => {
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Go back' }));
    focus('Go back');
    await nextFrame();
    expect(tip()).toBeUndefined();
    fireEvent.pointerUp(document.body);

    focus('Pin');
    vi.spyOn(layout, 'isPhoneLayout').mockReturnValue(true);
    focus('Go back');
    await nextFrame();
    expect(tip()).toBeUndefined();
  });
});
