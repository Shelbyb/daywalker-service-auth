import { getSecret, SECRET_NAMES } from "@/lib/secrets";
import { getAppUrl } from "@/lib/env";

export interface LicenseConfig {
  /** Issuer claim of every entitlement: the platform's public URL. */
  issuer: string;
  /** Private keys live only in Secrets Manager. Status "verify-only" keys still publish their public half. */
  signingKeys: Array<{ kid: string; status: "active" | "verify-only"; privateJwk: Record<string, unknown> }>;
  /** Keys API keys and license keys (HMAC-SHA256). Never stored, only used in memory. */
  keyPepper: Buffer;
  refreshTtlSeconds: number;
  webhookTolerance: number;
}

export async function loadLicenseConfig(): Promise<LicenseConfig> {
  const [signing, pepper] = await Promise.all([
    getSecret(SECRET_NAMES.licenseSigningKeys),
    getSecret(SECRET_NAMES.licenseKeyPepper),
  ]);
  const keyPepper = Buffer.from(pepper, "base64url");
  if (keyPepper.length !== 32) throw new Error("license key pepper must decode to 32 bytes");
  return {
    issuer: getAppUrl(),
    signingKeys: JSON.parse(signing),
    keyPepper,
    refreshTtlSeconds: 30 * 24 * 60 * 60,
    webhookTolerance: 300,
  };
}
