/**
 * Secret access for vendor keys, database credentials and signing keys.
 * Production reads from AWS Secrets Manager. Tests use the in-memory provider.
 * Nothing else in the codebase should read secrets from environment variables.
 */
export interface SecretsProvider {
  /** Returns the secret string for `name`. Throws if it does not exist. */
  getSecret(name: string): Promise<string>;
  /** Creates the secret if it doesn't exist, or adds a new version. Used by the admin settings page. */
  putSecret(name: string, value: string): Promise<void>;
}

interface CacheEntry {
  value: string;
  expiresAt: number;
}

/**
 * Wraps a provider with a short TTL cache, so hot paths (webhook verification, checkout) don't call
 * AWS on every request. Rotation takes effect within `ttlMs`.
 */
export class CachedSecrets implements SecretsProvider {
  private cache = new Map<string, CacheEntry>();
  constructor(private readonly inner: SecretsProvider, private readonly ttlMs = 5 * 60 * 1000, private readonly now = () => Date.now()) {}

  async getSecret(name: string): Promise<string> {
    const hit = this.cache.get(name);
    if (hit && hit.expiresAt > this.now()) return hit.value;
    const value = await this.inner.getSecret(name);
    this.cache.set(name, { value, expiresAt: this.now() + this.ttlMs });
    return value;
  }

  /** Drop one cached value, e.g. right after a rotation. */
  invalidate(name: string): void {
    this.cache.delete(name);
  }

  async putSecret(name: string, value: string): Promise<void> {
    await this.inner.putSecret(name, value);
    this.invalidate(name);
  }
}

/** Secret names. Keep every name here so rotation and IAM policies stay auditable. */
export const SECRET_NAMES = {
  stripeSecretKey: "daywalker/stripe/secret-key",
  stripeConnectWebhookSecret: "daywalker/stripe/connect-webhook-secret",
  stripePlatformWebhookSecret: "daywalker/stripe/platform-webhook-secret",
  /** One JSON secret holding every vendor credential: { smtp_password, twilio_auth_token }. */
  vendors: "daywalker/vendors",
  /** License service: JSON array of signing keys [{ kid, status, privateJwk }]. */
  licenseSigningKeys: "daywalker/license/signing-keys",
  /** License service: 32 random bytes, base64url. Encrypts outbound webhook secrets at rest. */
  licenseWebhookKey: "daywalker/license/webhook-encryption-key",
  /** License service: 32 random bytes, base64url. Keys API keys and license keys with HMAC-SHA256. */
  licenseKeyPepper: "daywalker/license/key-pepper",
  /** 32+ random bytes, base64. HMAC key for platform API and account token hashes. */
  tokenPepper: "daywalker/token/pepper",
} as const;

let activeProvider: SecretsProvider | null = null;

export function setSecretsProvider(provider: SecretsProvider | null): void {
  activeProvider = provider;
}

/** The configured provider. Fails closed: with no provider set, secret reads throw. */
export function getSecretsProvider(): SecretsProvider {
  if (!activeProvider) {
    throw new Error("Secrets provider is not configured");
  }
  return activeProvider;
}

/**
 * Connects to AWS on first use, so secret reads work in every request path, not only in the
 * boot hook. Fails closed if AWS_REGION is missing.
 */
async function ensureSecretsProvider(): Promise<void> {
  if (activeProvider) return;
  const region = process.env.AWS_REGION;
  if (!region) throw new Error("Secrets provider is not configured (AWS_REGION is not set)");
  const { AwsSecretsProvider } = await import("./aws");
  activeProvider = new CachedSecrets(new AwsSecretsProvider(region));
}

export async function getSecret(name: string): Promise<string> {
  await ensureSecretsProvider();
  return getSecretsProvider().getSecret(name);
}

export async function putSecret(name: string, value: string): Promise<void> {
  await ensureSecretsProvider();
  return getSecretsProvider().putSecret(name, value);
}

/**
 * Boot-time wiring. `AWS_REGION` is non-secret configuration; the secret values themselves are
 * only ever read from AWS Secrets Manager, through the IAM role or credentials of the running host.
 */
export async function initSecretsFromAws(): Promise<void> {
  if (!process.env.AWS_REGION) {
    console.warn("[Secrets] AWS_REGION is not set; secret reads will fail until it is");
    return;
  }
  await ensureSecretsProvider();
}
