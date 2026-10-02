/**
 * Re-encrypt database secrets when rotating ENCRYPTION_SECRET or moving from JWT_SECRET fallback.
 *
 * Usage:
 *   npm run db:reencrypt -- --old-secret "<OLD_SECRET>" --new-secret "<NEW_SECRET>"
 *
 * Or using environment variables:
 *   OLD_ENCRYPTION_SECRET="<OLD_SECRET>" NEW_ENCRYPTION_SECRET="<NEW_SECRET>" npm run db:reencrypt
 *
 * If --old-secret is omitted, it defaults to OLD_ENCRYPTION_SECRET or JWT_SECRET.
 * If --new-secret is omitted, it defaults to NEW_ENCRYPTION_SECRET or ENCRYPTION_SECRET.
 */
import { PrismaClient } from "@prisma/client";
import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function deriveKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret).digest();
}

function decryptWithKey(cipherPayload: string, key: Buffer): string {
  if (!cipherPayload) return "";
  const raw = Buffer.from(cipherPayload, "base64").toString("utf8");
  const { iv, tag, data } = JSON.parse(raw);

  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(iv, "hex")
  );
  decipher.setAuthTag(Buffer.from(tag, "hex"));

  let decrypted = decipher.update(data, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

function encryptWithKey(text: string, key: Buffer): string {
  if (!text) return "";
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag();

  return Buffer.from(
    JSON.stringify({
      iv: iv.toString("hex"),
      tag: authTag.toString("hex"),
      data: encrypted,
    })
  ).toString("base64");
}

async function main() {
  const oldSecret =
    getArg("old-secret") ||
    process.env.OLD_ENCRYPTION_SECRET ||
    process.env.OLD_SECRET ||
    process.env.JWT_SECRET;

  const newSecret =
    getArg("new-secret") ||
    process.env.NEW_ENCRYPTION_SECRET ||
    process.env.NEW_SECRET ||
    process.env.ENCRYPTION_SECRET;

  if (!oldSecret || !newSecret) {
    console.error("Error: Both old secret and new secret must be provided.");
    console.error(
      'Usage: npm run db:reencrypt -- --old-secret "<OLD_KEY_OR_JWT_SECRET>" --new-secret "<NEW_ENCRYPTION_SECRET>"'
    );
    process.exit(1);
  }

  if (oldSecret === newSecret) {
    console.log("Old and new secrets are identical. Nothing to re-encrypt.");
    process.exit(0);
  }

  const isDryRun = hasFlag("dry-run");
  if (isDryRun) {
    console.log("[DRY RUN MODE] No changes will be written to the database.");
  }

  const oldKey = deriveKey(oldSecret);
  const newKey = deriveKey(newSecret);

  const prisma = new PrismaClient();

  try {
    console.log("Connecting to database and starting re-encryption...");

    // 1. Re-encrypt System Settings
    const encryptedSettings = await prisma.systemSetting.findMany({
      where: { isEncrypted: true },
    });

    console.log(`Found ${encryptedSettings.length} encrypted system settings.`);
    let settingsMigrated = 0;

    for (const setting of encryptedSettings) {
      try {
        let plaintext: string;
        try {
          plaintext = decryptWithKey(setting.value, oldKey);
        } catch {
          // Check if it's already encrypted with new key
          try {
            decryptWithKey(setting.value, newKey);
            console.log(`Setting "${setting.key}" is already encrypted with new key. Skipping.`);
            continue;
          } catch {
            console.warn(`Could not decrypt setting "${setting.key}" with old or new key. Skipping.`);
            continue;
          }
        }

        const newValue = encryptWithKey(plaintext, newKey);
        if (!isDryRun) {
          await prisma.systemSetting.update({
            where: { key: setting.key },
            data: { value: newValue },
          });
        }
        settingsMigrated++;
        console.log(`${isDryRun ? "[DRY RUN] Would re-encrypt" : "Re-encrypted"} setting: ${setting.key}`);
      } catch (err) {
        console.error(`Failed to re-encrypt setting "${setting.key}":`, err);
      }
    }

    // 2. Re-encrypt User MFA Secrets
    const usersWithMfa = await prisma.user.findMany({
      where: { mfaSecret: { not: null } },
    });

    console.log(`Found ${usersWithMfa.length} users with MFA secrets.`);
    let usersMigrated = 0;

    for (const user of usersWithMfa) {
      if (!user.mfaSecret) continue;
      try {
        let plaintext: string;
        try {
          plaintext = decryptWithKey(user.mfaSecret, oldKey);
        } catch {
          // Check if already encrypted with new key
          try {
            decryptWithKey(user.mfaSecret, newKey);
            console.log(`User ${user.email} MFA secret already encrypted with new key. Skipping.`);
            continue;
          } catch {
            console.warn(`Could not decrypt MFA secret for user ${user.email} with old or new key. Skipping.`);
            continue;
          }
        }

        const newMfaSecret = encryptWithKey(plaintext, newKey);
        if (!isDryRun) {
          await prisma.user.update({
            where: { id: user.id },
            data: { mfaSecret: newMfaSecret },
          });
        }
        usersMigrated++;
        console.log(`${isDryRun ? "[DRY RUN] Would re-encrypt" : "Re-encrypted"} MFA secret for user: ${user.email}`);
      } catch (err) {
        console.error(`Failed to re-encrypt MFA secret for user ${user.email}:`, err);
      }
    }

    console.log("\n--- Re-encryption Summary ---");
    console.log(`System settings updated: ${settingsMigrated}/${encryptedSettings.length}`);
    console.log(`User MFA secrets updated: ${usersMigrated}/${usersWithMfa.length}`);
    console.log(isDryRun ? "Dry run completed successfully." : "Re-encryption completed successfully.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Re-encryption failed:", err);
  process.exit(1);
});
