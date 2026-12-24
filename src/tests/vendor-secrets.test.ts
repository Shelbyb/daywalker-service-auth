import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import prisma from "@/lib/prisma";
import { MemorySecrets } from "@/lib/secrets/memory";
import { setSecretsProvider, SECRET_NAMES, getSecret } from "@/lib/secrets";
import { VENDOR_FIELDS } from "@/lib/vendor-secrets";
import { readVendorSecret, storeVendorSecret } from "@/lib/vendor-secrets";
import { dataStore } from "@/lib/data-store";
import { getSmtpConfig, SMTP_SETTING_KEYS } from "@/lib/email/mailer";

const LEGACY = "test_vendor_legacy_smtp_password";

describe("vendor secrets", () => {
  before(async () => {
    setSecretsProvider(new MemorySecrets());
    await prisma.systemSetting.deleteMany({ where: { key: LEGACY } });
  });
  after(async () => {
    setSecretsProvider(null);
    await prisma.systemSetting.deleteMany({ where: { key: LEGACY } });
  });

  it("stores the credential in Secrets Manager and removes the database copy", async () => {
    await dataStore.setSetting(LEGACY, "old-value", { isEncrypted: true });
    await storeVendorSecret(VENDOR_FIELDS.smtpPassword, "new-value", LEGACY);

    assert.strictEqual(JSON.parse(await getSecret(SECRET_NAMES.vendors)).smtp_password, "new-value");
    assert.strictEqual(await readVendorSecret(VENDOR_FIELDS.smtpPassword), "new-value");
    assert.strictEqual(await dataStore.getSetting(LEGACY), null);
  });

  it("reads null when the credential was never stored", async () => {
    assert.strictEqual(await readVendorSecret(VENDOR_FIELDS.twilioAuthToken), null);
  });

  it("fails closed when no secrets provider is configured", async () => {
    setSecretsProvider(null);
    assert.strictEqual(await readVendorSecret(VENDOR_FIELDS.smtpPassword), null);
    setSecretsProvider(new MemorySecrets());
  });

  it("SMTP config ignores a password that is only in the database", async () => {
    await dataStore.setSetting(SMTP_SETTING_KEYS.password, "legacy-db-copy", { isEncrypted: true });
    await dataStore.setSetting(SMTP_SETTING_KEYS.host, "smtp.example.test");
    await dataStore.setSetting(SMTP_SETTING_KEYS.port, "587");
    await dataStore.setSetting(SMTP_SETTING_KEYS.fromEmail, "noreply@example.test");
    const config = await getSmtpConfig();
    assert.strictEqual(config.password, "");
    await dataStore.deleteSetting(SMTP_SETTING_KEYS.password);
  });
});
