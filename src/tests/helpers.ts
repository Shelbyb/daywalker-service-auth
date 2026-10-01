import { dataStore } from "@/lib/data-store";
import { signToken } from "@/lib/auth";

let counter = 0;

/**
 * Create a real user and return a session JWT for it. Sessions are validated
 * against the database, so tokens for non-existent users are rejected.
 */
export async function createTestSession(role: "ADMIN" | "USER", prefix = role.toLowerCase()) {
  const user = await dataStore.createUser({
    email: `${prefix}_${Date.now()}_${counter++}@test.com`,
    role,
  });
  const token = await signToken({ id: user.id, email: user.email, role });
  return { user, token };
}
