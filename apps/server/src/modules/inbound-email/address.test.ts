import { describe, expect, it } from 'vitest';
import { generateInboundToken, inboundAddress, parseRecipient } from './address.js';

describe('inbound address', () => {
  it('issues lowercase base32 tokens that are not repeated', () => {
    const tokens = new Set(Array.from({ length: 200 }, generateInboundToken));
    expect(tokens.size).toBe(200);
    for (const token of tokens) expect(token).toMatch(/^[a-z2-7]{26}$/);
  });

  it('round-trips an address through the parser, ignoring case and brackets', () => {
    const token = generateInboundToken();
    const address = inboundAddress(token, 'notes.example.com');
    expect(address).toBe(`notes+${token}@notes.example.com`);
    expect(parseRecipient(address, 'notes.example.com')).toEqual({ ok: true, token });
    expect(parseRecipient(`<${address.toUpperCase()}>`, 'notes.example.com')).toEqual({
      ok: true,
      token,
    });
    expect(parseRecipient(`${address}.`, 'notes.example.com').ok).toBe(true);
  });

  it('names the reason when the domain or the shape is wrong', () => {
    const token = generateInboundToken();
    expect(parseRecipient(`notes+${token}@other.example`, 'notes.example.com')).toEqual({
      ok: false,
      reason: 'domain',
    });
    expect(parseRecipient(`${token}@notes.example.com`, 'notes.example.com')).toEqual({
      ok: false,
      reason: 'format',
    });
    expect(parseRecipient('notes+short@notes.example.com', 'notes.example.com')).toEqual({
      ok: false,
      reason: 'format',
    });
    expect(parseRecipient('not-an-address', 'notes.example.com')).toEqual({
      ok: false,
      reason: 'format',
    });
    // 8 and 9 are outside the alphabet, so a token cannot hide an easy-to-misread digit.
    expect(
      parseRecipient(`notes+${'8'.repeat(26)}@notes.example.com`, 'notes.example.com').ok,
    ).toBe(false);
  });
});
