/**
 * Password length limits that the browser forms also use. Kept free of server-only imports so client
 * components can read them. src/lib/password.ts enforces the same values on the server.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 72;
