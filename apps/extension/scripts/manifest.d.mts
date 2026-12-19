export const PERMISSIONS: string[];
export const OPTIONAL_HOST_PERMISSIONS: string[];
// biome-ignore lint/suspicious/noExplicitAny: a manifest is free-form JSON the tests poke at
export type Manifest = Record<string, any>;
export function buildManifest(options: {
  target: 'chromium' | 'firefox';
  version: string;
  e2eHosts?: string[];
}): Manifest;
