import { NextResponse } from "next/server";
import { resolveClientBearer, type ClientBearerCaller } from "@/lib/client-bearer";

export const NO_STORE = { "Cache-Control": "no-store" };

export async function requireBearer(request: Request): Promise<ClientBearerCaller | NextResponse> {
  const caller = await resolveClientBearer(request);
  if (!caller) {
    return NextResponse.json(
      { error: "Unauthorized", message: "A valid bearer token is required. Get one from POST /api/v1/licenses/token." },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer error="invalid_token"', ...NO_STORE } }
    );
  }
  return caller;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  return ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
}

/** Returns an error response for a field that is missing or not a non-empty string of at most `max` characters. */
export function badString(body: Record<string, unknown>, field: string, max: number): NextResponse | null {
  const v = body[field];
  if (typeof v !== "string" || v.length === 0 || v.length > max) {
    return NextResponse.json({ error: "Bad Request", message: `${field} is required` }, { status: 400, headers: NO_STORE });
  }
  return null;
}
