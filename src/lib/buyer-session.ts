import { cookies } from "next/headers";
import { COOKIE_NAME, verifySession } from "@/lib/auth";

/**
 * Whether the request that renders a hosted page carries a valid session cookie. Server components
 * only: the cookie is httpOnly, so the client never reads it.
 */
export async function getBuyerSignedIn(): Promise<boolean> {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return false;
  return (await verifySession(token)) !== null;
}
