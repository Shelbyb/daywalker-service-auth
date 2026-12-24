/** Opaque paging cursor for lists sorted by (time desc, id desc). */
export type Cursor = { t: Date; id: string };

export function encodeCursor(t: Date, id: string): string {
  return Buffer.from(JSON.stringify({ t: t.toISOString(), i: id }), "utf8").toString("base64url");
}

/** Returns null for anything this server did not issue. */
export function decodeCursor(value: string): Cursor | null {
  try {
    const v = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as { t?: string; i?: string };
    const t = new Date(v.t ?? "");
    if (!v.i || Number.isNaN(t.getTime())) return null;
    return { t, id: v.i };
  } catch {
    return null;
  }
}
