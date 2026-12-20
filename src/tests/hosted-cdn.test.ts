import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { prisma } from "@/lib/prisma";
import { hashPassword, signToken } from "@/lib/auth";
import { setAcmForTests } from "@/lib/hosted-certificates";
import { setCloudFrontForTests } from "@/lib/hosted-cdn";
import { POST as activate } from "@/app/api/v1/applications/[id]/hosted/domain/activate/route";
import { DELETE as removeDomain } from "@/app/api/v1/applications/[id]/hosted/domain/route";

let distStatus = "InProgress";
const disabled: string[] = [];
const created: Array<Record<string, unknown>> = [];

const fakeCf = {
  async send(command: { constructor: { name: string }; input: Record<string, any> }) {
    const name = command.constructor.name;
    if (name === "CreateDistributionCommand") {
      created.push(command.input.DistributionConfig);
      return { Distribution: { Id: "EDIST123", DomainName: "d111.cloudfront.net", Status: distStatus } };
    }
    if (name === "GetDistributionCommand") {
      return { Distribution: { Id: command.input.Id, DomainName: "d111.cloudfront.net", Status: distStatus } };
    }
    if (name === "GetDistributionConfigCommand") {
      return { ETag: "E1", DistributionConfig: { Enabled: true, Aliases: { Quantity: 1, Items: ["x"] }, Comment: "c" } };
    }
    if (name === "UpdateDistributionCommand") {
      disabled.push(JSON.stringify(command.input.DistributionConfig));
      return {};
    }
    throw new Error(`unexpected ${name}`);
  },
};
const fakeAcm = { async send() { return { Certificate: { Status: "ISSUED", DomainValidationOptions: [] } }; } };

describe("per-domain CloudFront distributions", () => {
  before(() => {
    process.env.HOSTED_ORIGIN_DOMAIN = "hosted-origin-123.us-east-1.elb.amazonaws.com";
    setCloudFrontForTests(fakeCf);
    setAcmForTests(fakeAcm);
  });
  after(() => {
    setCloudFrontForTests(null);
    setAcmForTests(null);
  });

  it("creates one distribution per domain, activates it when deployed, and disables it on removal", async () => {
    const user = await prisma.user.create({
      data: { email: `cdn_${Date.now()}@test.com`, passwordHash: await hashPassword("Correct-Horse-Battery-9"), emailVerifiedAt: new Date(), role: "ADMIN" },
    });
    const token = await signToken({ id: user.id, email: user.email, role: "ADMIN", sessionVersion: user.sessionVersion });
    const domain = `cdn-${Date.now()}.example.com`;
    const app = await prisma.application.create({
      data: { ownerId: user.id, name: "CDN", customDomain: domain, customDomainStatus: "VERIFIED", customDomainCertificateArn: "arn:cert:cdn" },
    });
    const params = { params: Promise.resolve({ id: app.id }) };
    const req = (method: string) => new Request(`http://localhost/x/${app.id}`, { method, headers: { Authorization: `Bearer ${token}` } });

    distStatus = "InProgress";
    const first = await activate(req("POST"), params);
    assert.strictEqual(first.status, 200);
    const body = await first.json();
    assert.strictEqual(body.customDomainStatus, "VERIFIED", "not live until deployed");
    assert.deepStrictEqual(body.dns, { recordType: "CNAME", name: domain, value: "d111.cloudfront.net" });
    assert.strictEqual(created.length, 1);
    const config = created[0] as any;
    assert.deepStrictEqual(config.Aliases.Items, [domain]);
    assert.strictEqual(config.ViewerCertificate.ACMCertificateArn, "arn:cert:cdn");

    distStatus = "Deployed";
    const again = await activate(req("POST"), params);
    assert.strictEqual((await again.json()).customDomainStatus, "ACTIVE");
    assert.strictEqual(created.length, 1, "no second distribution");

    const removed = await removeDomain(req("DELETE"), params);
    assert.strictEqual(removed.status, 200);
    assert.ok(disabled.length === 1 && disabled[0].includes('"Enabled":false'), "distribution is disabled");
    const after = await prisma.application.findUnique({ where: { id: app.id }, select: { customDomain: true, customDomainDistributionId: true } });
    assert.strictEqual(after?.customDomain, null);
    assert.strictEqual(after?.customDomainDistributionId, null);
  });
});
