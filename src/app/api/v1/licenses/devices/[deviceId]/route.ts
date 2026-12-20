import { NextResponse } from "next/server";
import { deactivateDevice } from "@/lib/licenses";
import { badString, readJson, requireBearer, NO_STORE } from "../../_shared";

export const dynamic = "force-dynamic";

/** DELETE { token } /devices/:deviceId — removes a device from the license. */
export async function DELETE(request: Request, ctx: { params: Promise<{ deviceId: string }> }) {
  const caller = await requireBearer(request);
  if (caller instanceof NextResponse) return caller;
  const { deviceId } = await ctx.params;
  const body = await readJson(request);
  const bad = badString(body, "token", 8192);
  if (bad) return bad;

  const result = await deactivateDevice({ token: body.token as string, applicationUuid: caller.applicationUuid, deviceId });
  if (!result.ok) {
    return NextResponse.json({ error: result.error, message: result.message, reason: result.reason }, { status: result.status, headers: NO_STORE });
  }
  return NextResponse.json({ limits: result.limits }, { status: 200, headers: NO_STORE });
}
