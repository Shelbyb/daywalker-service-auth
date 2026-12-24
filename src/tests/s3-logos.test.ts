import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { S3Client } from "@aws-sdk/client-s3";
import prisma from "@/lib/prisma";
import { createLogoUpload, MAX_LOGO_BYTES, setS3ForTests, verifyUploadedLogo, isLogoUrlForApplication } from "@/lib/s3-logos";
import { createTestSession } from "./helpers";
import { PUT as brandingRoute } from "@/app/api/v1/applications/[id]/branding/route";
import { POST as confirmRoute } from "@/app/api/v1/applications/[id]/branding/logo/confirm/route";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

type Stored = { ContentType?: string; ContentLength?: number; bytes?: Buffer };

/** Fake S3: answers HeadObject and GetObject from an in-memory store. Presigning stays local. */
// Fake credentials: presigning signs locally and never contacts AWS, but the signer still needs a key pair
const FAKE_CREDENTIALS = { accessKeyId: "AKIATESTONLY", secretAccessKey: "test-only-secret" };

function fakeS3(objects: Record<string, Stored>): S3Client {
  const client = new S3Client({ region: "us-east-1", credentials: FAKE_CREDENTIALS });
  (client as unknown as { send: (cmd: { input: { Key: string }; constructor: { name: string } }) => Promise<unknown> }).send = async (cmd) => {
    const obj = objects[cmd.input.Key];
    if (!obj) throw new Error("NotFound");
    if (cmd.constructor.name === "HeadObjectCommand") {
      return { ContentType: obj.ContentType, ContentLength: obj.ContentLength };
    }
    return { Body: { transformToByteArray: async () => new Uint8Array(obj.bytes ?? Buffer.alloc(0)) } };
  };
  return client;
}

describe("Logo uploads to S3", () => {
  let owner: Awaited<ReturnType<typeof createTestSession>>;
  let other: Awaited<ReturnType<typeof createTestSession>>;
  let appId: string;
  let appUuid: string;
  let otherAppUuid: string;
  let prevEnv: Record<string, string | undefined>;

  before(async () => {
    prevEnv = { S3_LOGO_BUCKET: process.env.S3_LOGO_BUCKET, AWS_REGION: process.env.AWS_REGION, S3_PUBLIC_BASE_URL: process.env.S3_PUBLIC_BASE_URL };
    process.env.S3_LOGO_BUCKET = "test-logo-bucket";
    process.env.AWS_REGION = "us-east-1";
    process.env.S3_PUBLIC_BASE_URL = "https://logos.test.example";
    setS3ForTests(fakeS3({}));
    owner = await createTestSession("USER", "logoowner");
    other = await createTestSession("USER", "logoother");
    const app = await prisma.application.create({ data: { ownerId: owner.user.id, name: "Logo App" } });
    appId = app.id;
    appUuid = app.uuid;
    otherAppUuid = (await prisma.application.create({ data: { ownerId: other.user.id, name: "Other" } })).uuid;
  });

  after(() => {
    setS3ForTests(null);
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("presigns a short-lived PUT scoped to the application's key prefix", async () => {
    const r = await createLogoUpload(appUuid, "image/png", 1000);
    assert.ok(r.ok);
    assert.ok(r.key.startsWith(`logos/${appUuid}/`));
    assert.ok(r.key.endsWith(".png"));
    assert.ok(r.uploadUrl.includes("test-logo-bucket"));
    assert.ok(r.uploadUrl.includes("X-Amz-Expires=300"));
    assert.strictEqual(r.publicUrl, `https://logos.test.example/${r.key}`);
  });

  it("refuses SVG, unknown types, and oversized or empty files before presigning", async () => {
    assert.strictEqual((await createLogoUpload(appUuid, "image/svg+xml", 100)).ok, false);
    assert.strictEqual((await createLogoUpload(appUuid, "text/html", 100)).ok, false);
    assert.strictEqual((await createLogoUpload(appUuid, "image/png", MAX_LOGO_BYTES + 1)).ok, false);
    assert.strictEqual((await createLogoUpload(appUuid, "image/png", 0)).ok, false);
  });

  it("accepts a real PNG uploaded under the application's own prefix", async () => {
    const key = `logos/${appUuid}/good.png`;
    setS3ForTests(fakeS3({ [key]: { ContentType: "image/png", ContentLength: 1000, bytes: PNG } }));
    const r = await verifyUploadedLogo(appUuid, key);
    assert.ok(r.ok);
  });

  it("rejects an object whose bytes don't match its declared type", async () => {
    const key = `logos/${appUuid}/spoofed.png`;
    setS3ForTests(fakeS3({ [key]: { ContentType: "image/png", ContentLength: 1000, bytes: JPG } }));
    assert.strictEqual((await verifyUploadedLogo(appUuid, key)).ok, false);
  });

  it("rejects an oversized object even if the presigned size was honest", async () => {
    const key = `logos/${appUuid}/big.png`;
    setS3ForTests(fakeS3({ [key]: { ContentType: "image/png", ContentLength: MAX_LOGO_BYTES + 1, bytes: PNG } }));
    assert.strictEqual((await verifyUploadedLogo(appUuid, key)).ok, false);
  });

  it("rejects a key outside the application's prefix or with path traversal", async () => {
    setS3ForTests(fakeS3({ [`logos/${otherAppUuid}/x.png`]: { ContentType: "image/png", ContentLength: 10, bytes: PNG } }));
    assert.strictEqual((await verifyUploadedLogo(appUuid, `logos/${otherAppUuid}/x.png`)).ok, false);
    assert.strictEqual((await verifyUploadedLogo(appUuid, `logos/${appUuid}/../${otherAppUuid}/x.png`)).ok, false);
  });

  it("rejects a missing upload", async () => {
    setS3ForTests(fakeS3({}));
    assert.strictEqual((await verifyUploadedLogo(appUuid, `logos/${appUuid}/none.png`)).ok, false);
  });

  it("confirms a verified upload and sets it as the logo", async () => {
    const key = `logos/${appUuid}/confirmed.png`;
    setS3ForTests(fakeS3({ [key]: { ContentType: "image/png", ContentLength: 1000, bytes: PNG } }));
    const res = await confirmRoute(
      new Request("https://auth.daywalker.dev/x", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ key }),
      }),
      { params: Promise.resolve({ id: appId }) }
    );
    assert.strictEqual(res.status, 200);
    // The logo lands in the draft; the live storefront changes only when the draft is published
    const draft = await prisma.storefrontDraft.findUnique({ where: { applicationId: appId } });
    assert.strictEqual(draft?.logoUrl, `https://logos.test.example/${key}`);
  });

  it("refuses a branding logo URL that wasn't uploaded for this application", async () => {
    const res = await brandingRoute(
      new Request("https://auth.daywalker.dev/x", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ logoUrl: "https://tracker.example.com/pixel.png" }),
      }),
      { params: Promise.resolve({ id: appId }) }
    );
    assert.strictEqual(res.status, 400);
    assert.strictEqual(isLogoUrlForApplication(`https://logos.test.example/logos/${otherAppUuid}/a.png`, appUuid), false);
  });

  it("keeps the existing logo when only colors change", async () => {
    await prisma.appBranding.upsert({
      where: { applicationId: appId },
      update: { logoUrl: `https://logos.test.example/logos/${appUuid}/confirmed.png` },
      create: { applicationId: appId, logoUrl: `https://logos.test.example/logos/${appUuid}/confirmed.png` },
    });
    const res = await brandingRoute(
      new Request("https://auth.daywalker.dev/x", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ primaryColor: "#abcdef" }),
      }),
      { params: Promise.resolve({ id: appId }) }
    );
    assert.strictEqual(res.status, 200);
    const row = await prisma.appBranding.findUnique({ where: { applicationId: appId } });
    assert.ok(row?.logoUrl?.includes(`logos/${appUuid}/confirmed.png`));
    assert.strictEqual(row?.primaryColor, "#abcdef");
  });
});
