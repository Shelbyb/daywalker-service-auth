import crypto from "crypto";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Secure logo uploads. The browser PUTs the file straight to a private S3 bucket through a short-lived
 * presigned URL. The server then checks the stored object (size, declared type and the file's own magic
 * bytes) before it accepts the logo. Credentials come from the host's IAM role, never from code.
 * Bucket and public base URL are non-secret configuration.
 */

export const LOGO_TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  "image/png": { ext: "png", magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/webp": { ext: "webp", magic: (b) => b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP" },
};
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
export const UPLOAD_URL_TTL_SECONDS = 300;

let clientOverride: S3Client | null = null;
/** Tests inject an S3 client. Production uses the default credential chain and region. */
export function setS3ForTests(client: S3Client | null): void {
  clientOverride = client;
}

function config() {
  const bucket = process.env.S3_LOGO_BUCKET;
  const region = process.env.AWS_REGION;
  const publicBase = process.env.S3_PUBLIC_BASE_URL?.replace(/\/+$/, "");
  if (!bucket || !region || !publicBase) {
    throw new Error("S3 logo storage is not configured (S3_LOGO_BUCKET, AWS_REGION, S3_PUBLIC_BASE_URL)");
  }
  return { bucket, region, publicBase };
}

function client(): S3Client {
  return clientOverride ?? new S3Client({ region: config().region });
}

/** Key prefix that belongs to one application. Nothing outside it is accepted for that application. */
export const logoPrefix = (appUuid: string) => `logos/${appUuid}/`;

export function logoPublicUrl(key: string): string {
  return `${config().publicBase}/${key}`;
}

export function isLogoUrlForApplication(url: string, appUuid: string): boolean {
  const base = config().publicBase;
  return url.startsWith(`${base}/${logoPrefix(appUuid)}`);
}

export type UploadRequest = { ok: true; key: string; uploadUrl: string; publicUrl: string; expiresIn: number } | { ok: false; message: string };

/** Presigns a single PUT for one logo. The type and exact size are bound into the signature. */
export async function createLogoUpload(appUuid: string, contentType: unknown, sizeBytes: unknown): Promise<UploadRequest> {
  const type = typeof contentType === "string" ? LOGO_TYPES[contentType] : undefined;
  if (!type || typeof contentType !== "string") {
    return { ok: false, message: "Logo must be PNG, JPEG or WebP" };
  }
  if (typeof sizeBytes !== "number" || !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_LOGO_BYTES) {
    return { ok: false, message: `Logo must be between 1 byte and ${MAX_LOGO_BYTES / (1024 * 1024)} MB` };
  }
  const { bucket } = config();
  const key = `${logoPrefix(appUuid)}${crypto.randomUUID()}.${type.ext}`;
  const uploadUrl = await getSignedUrl(
    client(),
    new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: sizeBytes }),
    { expiresIn: UPLOAD_URL_TTL_SECONDS }
  );
  return { ok: true, key, uploadUrl, publicUrl: logoPublicUrl(key), expiresIn: UPLOAD_URL_TTL_SECONDS };
}

export type VerifyResult = { ok: true; publicUrl: string } | { ok: false; message: string };

/**
 * Confirms an uploaded object is a real logo that belongs to this application:
 * key under the app's prefix, size within limit, declared type allowed, and magic bytes matching the type.
 */
export async function verifyUploadedLogo(appUuid: string, key: string): Promise<VerifyResult> {
  if (!key.startsWith(logoPrefix(appUuid)) || key.includes("..")) {
    return { ok: false, message: "Upload key does not belong to this application" };
  }
  const { bucket } = config();
  let head;
  try {
    head = await client().send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  } catch {
    return { ok: false, message: "Upload not found" };
  }
  const type = head.ContentType ? LOGO_TYPES[head.ContentType] : undefined;
  if (!type) return { ok: false, message: "Uploaded file is not PNG, JPEG or WebP" };
  if (!head.ContentLength || head.ContentLength > MAX_LOGO_BYTES) {
    return { ok: false, message: "Uploaded file is too large" };
  }

  const obj = await client().send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: "bytes=0-15" }));
  const bytes = Buffer.from(await obj.Body!.transformToByteArray());
  if (!type.magic(bytes)) return { ok: false, message: "Uploaded file contents do not match its type" };

  return { ok: true, publicUrl: logoPublicUrl(key) };
}

/** Reads an uploaded logo's bytes. Only call for keys already checked by verifyUploadedLogo. */
export async function readLogoBytes(key: string): Promise<Buffer> {
  const obj = await client().send(new GetObjectCommand({ Bucket: config().bucket, Key: key }));
  return Buffer.from(await obj.Body!.transformToByteArray());
}

/**
 * A tiny blurred WebP as a data URL, used as the placeholder while the logo loads. Returns null when
 * the image can't be decoded, so a bad placeholder never blocks the logo itself.
 */
export async function createLogoBlurDataUrl(bytes: Buffer): Promise<string | null> {
  try {
    const tiny = await sharp(bytes).resize(8, 8, { fit: "inside" }).webp({ quality: 40 }).toBuffer();
    return `data:image/webp;base64,${tiny.toString("base64")}`;
  } catch {
    return null;
  }
}
