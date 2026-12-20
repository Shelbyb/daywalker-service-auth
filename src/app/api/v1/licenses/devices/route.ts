import { NextResponse } from "next/server";
import { activateDevice } from "@/lib/licenses";
import { badString, readJson, requireBearer, NO_STORE } from "../_shared";

export const dynamic = "force-dynamic";

/** POST { token, deviceId } — activates a device. At a limit the license enforces, returns 409 device_limit_reached with renew and remove links. */
export async function POST(request: Request) {
  const caller = await requireBearer(request);
  if (caller instanceof NextResponse) return caller;
  const body = await readJson(request);
  const badToken = badString(body, "token", 8192) ?? badString(body, "deviceId", 200);
  if (badToken) return badToken;

  const result = await activateDevice({ token: body.token as string, applicationUuid: caller.applicationUuid, deviceId: body.deviceId as string });
  if (!result.ok) {
    const { ok: _ok, status, ...rest } = result;
    return NextResponse.json(rest, { status, headers: NO_STORE });
  }
  return NextResponse.json({ limits: result.limits }, { status: 200, headers: NO_STORE });
}
