import crypto from "node:crypto";
import { dataStore, type ServiceData } from "./data-store";
import { encryptData, decryptData } from "./encryption";

export const LICENSE_INFO = "daywalker-license-v1";
export const LICENSE_WINDOW_MS = 3600 * 1000; // 1 hour
export const LICENSE_GRACE_PERIOD_MS = 5 * 60 * 1000; // 5 minutes overlap

export interface DerivedLicense {
  licenseKey: string;
  expiresAt: string;
  windowIndex: number;
}

export interface SealedBundle {
  iv: string;
  tag: string;
  ciphertext: string;
}

/**
 * Derives a 32-byte license key for a service, key ID and hourly window index using HKDF-SHA256.
 * Salt = serviceSlug + keyId + windowIndex
 * Info = "daywalker-license-v1"
 */
export function deriveLicenseKey(params: {
  serviceSecret: string;
  serviceSlug: string;
  keyId: string;
  timestamp?: number;
  windowIndex?: number;
}): DerivedLicense {
  const ts = params.timestamp ?? Date.now();
  const windowIndex = params.windowIndex !== undefined ? params.windowIndex : Math.floor(ts / LICENSE_WINDOW_MS);
  const salt = `${params.serviceSlug}${params.keyId}${windowIndex}`;
  const secretBuf = Buffer.from(params.serviceSecret, "utf8");
  const saltBuf = Buffer.from(salt, "utf8");
  const infoBuf = Buffer.from(LICENSE_INFO, "utf8");

  const derived = crypto.hkdfSync("sha256", secretBuf, saltBuf, infoBuf, 32);
  const licenseKey = Buffer.from(derived).toString("hex");
  const expiresAt = new Date((windowIndex + 1) * LICENSE_WINDOW_MS).toISOString();

  return { licenseKey, expiresAt, windowIndex };
}

/**
 * Returns candidate derived license keys for the given timestamp (current window,
 * plus previous window if within the 5-minute rotation grace period).
 */
export function deriveCandidateLicenseKeys(params: {
  serviceSecret: string;
  serviceSlug: string;
  keyId: string;
  timestamp?: number;
}): DerivedLicense[] {
  const ts = params.timestamp ?? Date.now();
  const currentWin = Math.floor(ts / LICENSE_WINDOW_MS);
  const current = deriveLicenseKey({ ...params, timestamp: ts, windowIndex: currentWin });
  const candidates = [current];

  const timeIntoWindow = ts % LICENSE_WINDOW_MS;
  if (timeIntoWindow <= LICENSE_GRACE_PERIOD_MS) {
    const prevWin = currentWin - 1;
    const prev = deriveLicenseKey({ ...params, timestamp: ts, windowIndex: prevWin });
    candidates.push(prev);
  }

  return candidates;
}

/**
 * Ensures the service has an encrypted service secret at rest and returns the decrypted secret.
 */
export async function getOrGenerateServiceSecret(serviceOrSlugOrId: ServiceData | string): Promise<{
  secret: string;
  service: ServiceData;
}> {
  let service: ServiceData | null = null;
  if (typeof serviceOrSlugOrId === "string") {
    service = (await dataStore.getServiceBySlug(serviceOrSlugOrId)) ?? (await dataStore.getServiceById(serviceOrSlugOrId));
  } else {
    service = serviceOrSlugOrId;
    if (!service.serviceSecret) {
      const refreshed = (await dataStore.getServiceById(service.id)) ?? (await dataStore.getServiceBySlug(service.slug));
      if (refreshed) service = refreshed;
    }
  }

  if (!service) {
    throw new Error(`Service not found: ${String(serviceOrSlugOrId)}`);
  }

  if (service.serviceSecret) {
    try {
      const secret = decryptData(service.serviceSecret);
      if (secret && secret.length >= 32) {
        return { secret, service };
      }
    } catch {
      // If decryption fails (e.g. key changed), generate a fresh secret below
    }
  }

  // Generate a cryptographically random 32-byte secret
  const rawSecret = crypto.randomBytes(32).toString("hex");
  const encrypted = encryptData(rawSecret);
  const updated = await dataStore.updateServiceSecret(service.id, encrypted);
  return { secret: rawSecret, service: updated ?? { ...service, serviceSecret: encrypted } };
}

/**
 * Rotates a service's secret, encrypting and persisting the new value.
 */
export async function rotateServiceSecret(serviceIdOrSlug: string): Promise<{
  secret: string;
  service: ServiceData;
}> {
  let service = (await dataStore.getServiceBySlug(serviceIdOrSlug)) ?? (await dataStore.getServiceById(serviceIdOrSlug));
  if (!service) {
    throw new Error(`Service not found: ${serviceIdOrSlug}`);
  }

  const rawSecret = crypto.randomBytes(32).toString("hex");
  const encrypted = encryptData(rawSecret);
  const updated = await dataStore.updateServiceSecret(service.id, encrypted);
  return { secret: rawSecret, service: updated ?? { ...service, serviceSecret: encrypted } };
}

/**
 * Seals a JSON payload with AES-256-GCM using the 32-byte derived license key.
 */
export function sealConfigBundle(licenseKey: string, payload: Record<string, unknown>): SealedBundle {
  const iv = crypto.randomBytes(12);
  const keyBuf = Buffer.from(licenseKey, "hex");
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuf, iv);

  const jsonStr = JSON.stringify(payload);
  let enc = cipher.update(jsonStr, "utf8");
  enc = Buffer.concat([enc, cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: enc.toString("base64"),
  };
}

/**
 * Unseals an AES-256-GCM config bundle using the derived license key (or candidate keys).
 */
export function unsealConfigBundle(
  licenseKeyOrKeys: string | string[],
  bundle: SealedBundle
): Record<string, unknown> {
  const keys = Array.isArray(licenseKeyOrKeys) ? licenseKeyOrKeys : [licenseKeyOrKeys];
  const iv = Buffer.from(bundle.iv, "base64");
  const tag = Buffer.from(bundle.tag, "base64");
  const ciphertext = Buffer.from(bundle.ciphertext, "base64");

  let lastError: Error | null = null;
  for (const k of keys) {
    try {
      const keyBuf = Buffer.from(k, "hex");
      const decipher = crypto.createDecipheriv("aes-256-gcm", keyBuf, iv);
      decipher.setAuthTag(tag);
      let dec = decipher.update(ciphertext);
      dec = Buffer.concat([dec, decipher.final()]);
      return JSON.parse(dec.toString("utf8"));
    } catch (err) {
      lastError = err as Error;
    }
  }

  throw new Error(`Failed to unseal bundle with provided license key(s): ${lastError?.message || "Invalid tag or key"}`);
}
