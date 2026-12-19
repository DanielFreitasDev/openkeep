/**
 * A short fingerprint of a note field, shared by the client and the server so
 * an offline write can say which version of the text it was made on
 * (DECISIONS #63). Two independent 32-bit FNV-1a lanes over the UTF-16 code
 * units, printed as 16 hex digits.
 *
 * Deliberately not a cryptographic digest: `crypto.subtle` exists only in
 * secure contexts, and a self-hosted instance reached over plain http on a LAN
 * would lose the conflict check altogether. Nothing here is a secret or an
 * authenticator — a collision only means one conflict goes undetected and the
 * edit falls back to the field-level last-writer rule it had before.
 */
export function contentHash(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ value.length;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
