import type { License } from "@prisma/client";
import type { Ctx } from "./licensing";
import { ApiError } from "./errors";

/** Loads a license by id across accounts. Admin routes use this, since admins act on any account. */
export async function findLicenseForAdmin(ctx: Ctx, id: string): Promise<License> {
  const license = await ctx.db.license.findUnique({ where: { id } });
  if (!license) throw new ApiError("not_found", "license not found");
  return license;
}
