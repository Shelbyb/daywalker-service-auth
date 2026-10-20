import { NextResponse } from "next/server";
import { checkRateLimit } from "../rate-limit";

/** Shared request handling for the OAuth endpoints that are not the token endpoint. */

export const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;

export const oauthError = (status: number, code: string, message: string) =>
  NextResponse.json({ error: code, message }, { status, headers: NO_STORE });

/**
 * OAuth endpoints are specified to take `application/x-www-form-urlencoded`, but every other
 * endpoint here speaks JSON and the SDK signs JSON bodies, so both are accepted.
 */
export function parseOAuthBody(rawBody: Buffer, contentType: string): Record<string, unknown> | null {
  if (rawBody.length === 0) return {};
  const text = rawBody.toString("utf8");
  if (contentType.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(text));
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Per-caller sliding window. These endpoints are cheap but must not become an oracle to brute-force. */
export const OAUTH_RATE_LIMIT_PER_MINUTE = 120;

export async function limitCaller(endpoint: string, keyId: string) {
  const result = await checkRateLimit(`oauth:${endpoint}:${keyId}`, OAUTH_RATE_LIMIT_PER_MINUTE, 60);
  if (result.allowed) return null;
  return NextResponse.json(
    { error: "rate_limit_exceeded", message: "Too many requests; slow down and retry after the window resets" },
    {
      status: 429,
      headers: {
        ...NO_STORE,
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(result.reset),
        ...(result.retryAfter ? { "Retry-After": String(result.retryAfter) } : {}),
      },
    }
  );
}
