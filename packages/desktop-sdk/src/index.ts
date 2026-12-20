/**
 * Desktop SDK: activates a license on an install, keeps the entitlement fresh, and checks it locally.
 * It holds no secret key. Secrets (refresh token, entitlement, install id) go through a Keychain.
 */
import { verify, type EntitlementClaims, type PublicJwks } from "@daywalker/license-tokens";

// ---------------------------------------------------------------------------
// Keychain
// ---------------------------------------------------------------------------

export interface Keychain {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** For tests and development. Real installs ship an OS keychain implementation of the same interface. */
export class MemoryKeychain implements Keychain {
  private readonly items = new Map<string, string>();
  async get(key: string) {
    return this.items.get(key) ?? null;
  }
  async set(key: string, value: string) {
    this.items.set(key, value);
  }
  async delete(key: string) {
    this.items.delete(key);
  }
}

const K = {
  installId: "daywalker.install_id",
  deviceId: "daywalker.device_id",
  refreshToken: "daywalker.refresh_token",
  entitlement: "daywalker.entitlement",
} as const;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class LicenseError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

export interface DesktopLicenseOptions {
  baseUrl: string;
  /** pk_live_… : only used for activate. */
  publishableKey: string;
  /** Pinned JWKS and the expected issuer and audience (the product id). */
  jwks: PublicJwks;
  issuer: string;
  productId: string;
  keychain: Keychain;
  fetch?: typeof fetch;
  now?: () => Date;
  appVersion?: string;
}

const REFRESH_FRACTION = 0.25;

export class DesktopLicense {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly opts: DesktopLicenseOptions) {
    this.fetchImpl = opts.fetch ?? fetch;
    this.now = opts.now ?? (() => new Date());
  }

  private async post(path: string, body: unknown, headers: Record<string, string> = {}) {
    const res = await this.fetchImpl(`${this.opts.baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } & Record<string, unknown> } & Record<string, unknown>;
    return { status: res.status, json };
  }

  /** Install id: created once, then kept. */
  private async installId(): Promise<string> {
    const existing = await this.opts.keychain.get(K.installId);
    if (existing) return existing;
    const id = globalThis.crypto.randomUUID();
    await this.opts.keychain.set(K.installId, id);
    return id;
  }

  /**
   * Verifies a JWS against the pinned keys, with the desktop device claim required. The SDK adds no
   * grace past exp: the 60 second skew in verify() is the only allowance, and expiry is checked strictly.
   */
  async verifyEntitlement(jws: string): Promise<EntitlementClaims | null> {
    const result = await verify(jws, {
      jwks: this.opts.jwks,
      issuer: this.opts.issuer,
      audience: this.opts.productId,
      requireDevice: true,
      now: this.now(),
    });
    if (!result.ok) return null;
    if (result.claims.exp <= Math.floor(this.now().getTime() / 1000)) return null;
    return result.claims;
  }

  /** Activates on this install. Nothing is saved unless the returned entitlement verifies. */
  async activate(licenseKey: string, label?: string): Promise<EntitlementClaims> {
    const installId = await this.installId();
    const { status, json } = await this.post(
      "/v1/devices/activate",
      { license_key: licenseKey, install_id: installId, label, app_version: this.opts.appVersion, platform: platformName() },
      { authorization: `Bearer ${this.opts.publishableKey}` }
    );
    if (status !== 201) throw toError(json, status);
    const claims = await this.verifyEntitlement(json.entitlement as string);
    if (!claims) throw new LicenseError("invalid_token", "the entitlement from the server did not verify");
    await this.opts.keychain.set(K.deviceId, json.device_id as string);
    await this.opts.keychain.set(K.refreshToken, json.refresh_token as string);
    await this.opts.keychain.set(K.entitlement, json.entitlement as string);
    return claims;
  }

  /** Local only: the saved entitlement if it verifies and has not expired. No network. */
  async currentEntitlement(): Promise<EntitlementClaims | null> {
    const jws = await this.opts.keychain.get(K.entitlement);
    return jws ? this.verifyEntitlement(jws) : null;
  }

  /**
   * Refreshes when launching, when under 25% of the lifetime remains, or when the caller asks for an
   * online token. If the network fails, the current entitlement is returned while it is still valid.
   */
  async ensureFresh(options: { launch?: boolean } = {}): Promise<EntitlementClaims | null> {
    const current = await this.currentEntitlement();
    const refreshToken = await this.opts.keychain.get(K.refreshToken);
    if (!refreshToken) return current;
    const lifetime = current ? current.exp - current.iat : 0;
    const remaining = current ? current.exp - Math.floor(this.now().getTime() / 1000) : 0;
    const due = !current || options.launch === true || remaining < lifetime * REFRESH_FRACTION;
    if (!due) return current;
    return this.refresh();
  }

  private async refresh(): Promise<EntitlementClaims> {
    const refreshToken = (await this.opts.keychain.get(K.refreshToken))!;
    const deviceId = (await this.opts.keychain.get(K.deviceId))!;
    const installId = await this.installId();
    let res: { status: number; json: Record<string, unknown> & { error?: { code?: string } } };
    try {
      res = await this.post("/v1/licenses/refresh", {
        refresh_token: refreshToken,
        device_id: deviceId,
        install_id: installId,
        app_version: this.opts.appVersion,
      });
    } catch {
      // Network failure: keep using the current entitlement while it is still valid.
      const current = await this.currentEntitlement();
      if (current) return current;
      throw new LicenseError("license_inactive", "offline and the saved entitlement has expired");
    }

    if (res.status === 200) {
      const claims = await this.verifyEntitlement(res.json.entitlement as string);
      if (!claims) throw new LicenseError("invalid_token", "the refreshed entitlement did not verify");
      // Only the new token is kept. The one just used is gone after rotation.
      await this.opts.keychain.set(K.refreshToken, res.json.refresh_token as string);
      await this.opts.keychain.set(K.entitlement, res.json.entitlement as string);
      return claims;
    }

    const code = res.json.error?.code;
    if (code === "license_inactive" || code === "device_mismatch" || code === "refresh_reused") {
      await this.clear();
    }
    throw toError(res.json, res.status);
  }

  /** Removes the refresh token and entitlement from the keychain. */
  async clear(): Promise<void> {
    await this.opts.keychain.delete(K.refreshToken);
    await this.opts.keychain.delete(K.entitlement);
  }
}

function toError(json: Record<string, unknown>, status: number): LicenseError {
  const err = (json.error ?? {}) as { code?: string; message?: string } & Record<string, unknown>;
  const { code, message, ...details } = err;
  return new LicenseError(code ?? `http_${status}`, message ?? `request failed with ${status}`, details);
}

function platformName(): string {
  return `${process.platform}-${process.arch}`;
}
