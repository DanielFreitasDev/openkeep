/**
 * Instance configuration for the note-by-email receiver, shared by the config
 * that boots the API and the spec that talks to it. Test-only values: the
 * secret guards a throwaway database. Running API on its own (a reused local
 * server)? Start it with these variables set.
 */
export const EMAIL_ENV = {
  INBOUND_EMAIL_DOMAIN: 'notes.example.test',
  INBOUND_EMAIL_HTTP_SECRET: 'e2e-only-inbound-secret-0123456789abcdef',
};
