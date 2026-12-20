/**
 * CORS for the consent endpoints only. A browser on a customer's site may call them, but only from an
 * origin the application has registered. Nothing else is opened up, and the origin is never reflected
 * unless it's on that list.
 */

export const MAX_ALLOWED_ORIGINS = 20;

/** https origins with a host, or http://localhost for development. No paths, queries or wildcards. */
export function normalizeOrigin(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const isLocal = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (url.protocol !== "https:" && !isLocal) return null;
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) return null;
  if (url.hostname.includes("*")) return null;
  return url.origin;
}

export function corsHeadersFor(requestOrigin: string | null, allowed: string[], credentials: boolean): Record<string, string> {
  const headers: Record<string, string> = { Vary: "Origin" };
  if (!requestOrigin) return headers;
  const normalized = normalizeOrigin(requestOrigin);
  if (!normalized || !allowed.includes(normalized)) return headers;
  headers["Access-Control-Allow-Origin"] = normalized;
  if (credentials) headers["Access-Control-Allow-Credentials"] = "true";
  headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
  headers["Access-Control-Allow-Headers"] = "Content-Type";
  headers["Access-Control-Max-Age"] = "600";
  return headers;
}
