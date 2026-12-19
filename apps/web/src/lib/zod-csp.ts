import { config } from 'zod';

/**
 * Zod 4 compiles object parsers with `new Function` when it may, and finds out
 * whether it may by trying `Function('')` once. Under the production CSP
 * (`script-src 'self'`, no `'unsafe-eval'`) that probe is refused, and Firefox
 * reports every refusal as a CSP violation in the console (Chromium stays
 * quiet). Jitless mode skips the probe and the compiler altogether, so the CSP
 * stays strict and the console stays clean. Imported first by main.tsx, before
 * any schema can parse.
 */
config({ jitless: true });
