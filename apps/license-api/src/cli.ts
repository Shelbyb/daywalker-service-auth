/**
 * Operator commands. Keys are printed once; only their hashes are stored.
 *   tsx src/cli.ts create-account "Acme"
 *   tsx src/cli.ts create-product <acc_id> "Pro Editor" both
 *   tsx src/cli.ts create-key <acc_id> secret
 *   tsx src/cli.ts create-key <acc_id> publishable <prd_id>
 */
import { loadConfig } from "./config";
import { createDb } from "./db/client";
import * as t from "./db/schema";
import { newApiKey, newId, sha256 } from "./lib/crypto";

const [cmd, ...args] = process.argv.slice(2);
const config = loadConfig();
const db = createDb(config.databaseUrl);

async function main() {
  if (cmd === "create-account") {
    const [name] = args;
    if (!name) throw new Error("usage: create-account <name>");
    const id = newId("acc");
    await db.insert(t.accounts).values({ id, name });
    console.log(JSON.stringify({ id, name }));
  } else if (cmd === "create-product") {
    const [accountId, name, channels] = args;
    if (!accountId || !name || !["web", "desktop", "both"].includes(channels ?? "")) {
      throw new Error("usage: create-product <acc_id> <name> web|desktop|both");
    }
    const id = newId("prd");
    await db.insert(t.products).values({ id, accountId, name, channels: channels! });
    console.log(JSON.stringify({ id, name, channels }));
  } else if (cmd === "create-key") {
    const [accountId, kind, productId] = args;
    if (!accountId || (kind !== "secret" && kind !== "publishable")) throw new Error("usage: create-key <acc_id> secret|publishable [prd_id]");
    if (kind === "publishable" && !productId) throw new Error("publishable keys need a product id");
    const key = newApiKey(kind);
    const id = newId("key");
    await db.insert(t.apiKeys).values({
      id,
      accountId,
      kind,
      productId: kind === "publishable" ? productId! : null,
      keyHash: sha256(key),
      lastFour: key.slice(-4),
    });
    console.log(JSON.stringify({ id, kind, key, note: "shown once; store it now" }));
  } else {
    throw new Error("commands: create-account, create-product, create-key");
  }
  await db.pool.end();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await db.pool.end();
  process.exit(1);
});
