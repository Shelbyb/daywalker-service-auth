import { PrismaClient } from "@prisma/client";

declare global {
  // eslint-disable-next-line no-var
  var prismaGlobal: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var prismaReadOnlyGlobal: PrismaClient | undefined;
}

export const prisma =
  globalThis.prismaGlobal ??
  new PrismaClient({
    log: process.env.PRISMA_LOG === "true" ? ["warn", "error"] : [],
  });

const readUrl =
  process.env.DATABASE_READ_URL ||
  process.env.DATABASE_RO_URL ||
  process.env.DATABASE_REPLICA_URL ||
  process.env.STANDBY_DATABASE_URL;

export const prismaReadOnly =
  globalThis.prismaReadOnlyGlobal ??
  (readUrl
    ? new PrismaClient({
        datasources: {
          db: {
            url: readUrl,
          },
        },
        log: process.env.PRISMA_LOG === "true" ? ["warn", "error"] : [],
      })
    : prisma);

if (process.env.NODE_ENV !== "production") {
  globalThis.prismaGlobal = prisma;
  globalThis.prismaReadOnlyGlobal = prismaReadOnly;
}

export default prisma;
