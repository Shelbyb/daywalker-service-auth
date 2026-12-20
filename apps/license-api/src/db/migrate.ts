import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "./client";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Applies the SQL migrations in apps/license-api/drizzle. Safe to run repeatedly. */
export async function runMigrations(databaseUrl: string) {
  const db = createDb(databaseUrl);
  await migrate(db, { migrationsFolder: path.resolve(here, "../../drizzle") });
  await db.pool.end();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  await runMigrations(url);
  console.log("migrations applied");
}
