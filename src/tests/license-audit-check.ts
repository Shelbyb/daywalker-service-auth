import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/license/licensing";

/** Writes one license audit event through the real writer and reads back the platform row it produced. */
export async function licenseAuditRecord() {
  const accountId = `acc_fold_${crypto.randomUUID().slice(0, 8)}`;
  await prisma.licenseAccount.create({ data: { id: accountId, name: "fold" } });
  const ctx = { db: prisma, config: {} as never, now: () => new Date(), ip: "198.51.100.7" } as never;
  await audit(ctx, { accountId, type: "test_fold", metadata: { note: "x" } });
  const row = await prisma.auditLog.findFirstOrThrow({
    where: { action: "license.test_fold", metadata: { path: ["accountId"], equals: accountId } },
  });
  await prisma.auditLog.deleteMany({ where: { id: row.id } });
  await prisma.licenseAccount.deleteMany({ where: { id: accountId } });
  return row;
}
