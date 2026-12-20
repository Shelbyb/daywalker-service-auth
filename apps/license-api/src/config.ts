export interface Config {
  databaseUrl: string;
  issuer: string;
  /** JSON array: [{ kid, status: "active" | "verify-only", privateJwk }]. Private keys live only here. */
  signingKeys: Array<{ kid: string; status: "active" | "verify-only"; privateJwk: Record<string, unknown> }>;
  /** 32 random bytes, base64url. Encrypts webhook signing secrets at rest. */
  webhookEncryptionKey: Buffer;
  refreshTtlSeconds: number;
  webhookTolerance: number;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const need = (name: string) => {
    const v = env[name];
    if (!v) throw new Error(`${name} is not set`);
    return v;
  };
  const webhookKey = Buffer.from(need("WEBHOOK_ENCRYPTION_KEY"), "base64url");
  if (webhookKey.length !== 32) throw new Error("WEBHOOK_ENCRYPTION_KEY must decode to 32 bytes");
  return {
    databaseUrl: need("DATABASE_URL"),
    issuer: env.LICENSE_ISSUER ?? "https://license.example.com",
    signingKeys: JSON.parse(need("ENTITLEMENT_SIGNING_KEYS")),
    webhookEncryptionKey: webhookKey,
    refreshTtlSeconds: 30 * 24 * 60 * 60,
    webhookTolerance: 300,
  };
}
