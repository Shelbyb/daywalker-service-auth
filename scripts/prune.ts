/**
 * Run data-retention cleanup once against DATABASE_URL.
 * Usage: npm run maintenance:prune
 */
import { pruneOldData } from "../src/lib/maintenance";
import { prisma } from "../src/lib/prisma";

pruneOldData()
  .then((result) => console.log("Retention cleanup complete:", result))
  .catch((err) => {
    console.error("Cleanup failed:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
