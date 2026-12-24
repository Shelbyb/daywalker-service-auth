import { getSecret, SECRET_NAMES } from "@/lib/secrets";
import { getAppUrl } from "@/lib/env";

export interface LicenseConfig {
  /** Issuer claim of every entitlement: the platform's public URL. */
  issuer: string;
  /** Private keys live only in Secrets Manager. Status "verify-only" keys still publish their public half. */
  signingKeys: Array<{ kid: string; status: "active" | "verify-only"; privateJwk: Record<string, unknown> }>;
  /** Encrypts webhook signing secrets at rest. */
  webhookEncryptionKey: Buffer;
  /** Keys API keys and license keys (HMAC-SHA256). Never stored, only used in memory. */
  keyPepper: Buffer;
  refreshTtlSeconds: number;
  webhookTolerance: number;
}

export async function loadLicenseConfig(): Promise<LicenseConfig> {
  const [signing, webhookKey, pepper] = await Promise.all([
    getSecret(SECRET_NAMES.licenseSigningKeys),
    getSecret(SECRET_NAMES.licenseWebhookKey),
    getSecret(SECRET_NAMES.licenseKeyPepper),
  ]);
  const keyPepper = Buffer.from(pepper, "base64url");
  if (keyPepper.length !== 32) throw new Error("license key pepper must decode to 32 bytes");
  const key = Buffer.from(webhookKey, "base64url");
  if (key.length !== 32) throw new Error("license webhook encryption key must decode to 32 bytes");
  return {
    issuer: getAppUrl(),
    signingKeys: JSON.parse(signing),
    webhookEncryptionKey: key,
    keyPepper,
    refreshTtlSeconds: 30 * 24 * 60 * 60,
    webhookTolerance: 300,
  };
}
