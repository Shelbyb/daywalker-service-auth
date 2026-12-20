import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { prisma } from "@/lib/prisma";
import { hashPassword, signToken } from "@/lib/auth";
import { setAcmForTests } from "@/lib/hosted-certificates";
import { setElbForTests, attachCertificate, detachCertificate, ListenerFullError, LISTENER_CERTIFICATE_LIMIT } from "@/lib/hosted-alb";
import { POST as activate } from "@/app/api/v1/applications/[id]/hosted/domain/activate/route";

const LISTENER = "arn:aws:elasticloadbalancing:us-east-1:111111111111:listener/app/hosted/abc/def";
const DNS = "hosted-alb-123.us-east-1.elb.amazonaws.com";
let listener = new Set<string>();
let certStatus = "ISSUED";

const fakeElb = {
  async send(command: { constructor: { name: string }; input: { Certificates?: Array<{ CertificateArn: string }> } }) {
    const name = command.constructor.name;
    if (name === "DescribeListenerCertificatesCommand") {
      return { Certificates: [...listener].map((CertificateArn) => ({ CertificateArn })) };
    }
    if (name === "AddListenerCertificatesCommand") {
      for (const c of command.input.Certificates ?? []) listener.add(c.CertificateArn);
      return {};
    }
    if (name === "RemoveListenerCertificatesCommand") {
      for (const c of command.input.Certificates ?? []) listener.delete(c.CertificateArn);
      return {};
    }
    throw new Error(`unexpected ${name}`);
  },
};
const fakeAcm = {
  async send() {
    return { Certificate: { Status: certStatus, DomainValidationOptions: [] } };
  },
};

describe("hosted load balancer certificates", () => {
  before(() => {
    process.env.HOSTED_ALB_LISTENER_ARN = LISTENER;
    process.env.HOSTED_ALB_DNS_NAME = DNS;
    setElbForTests(fakeElb);
    setAcmForTests(fakeAcm);
  });
  after(() => {
    setElbForTests(null);
    setAcmForTests(null);
  });

  it("adds and removes a certificate once, and refuses past the listener limit", async () => {
    listener = new Set();
    assert.strictEqual(await attachCertificate("arn:cert:1"), true);
    assert.strictEqual(await attachCertificate("arn:cert:1"), false, "already attached");
    await detachCertificate("arn:cert:1");
    assert.strictEqual(listener.size, 0);
    await detachCertificate("arn:cert:1");

    for (let i = 0; i < LISTENER_CERTIFICATE_LIMIT; i++) await attachCertificate(`arn:cert:fill:${i}`);
    await assert.rejects(attachCertificate("arn:cert:extra"), ListenerFullError);
    listener = new Set();
  });

  it("activates a verified domain only once its certificate is issued", async () => {
    const user = await prisma.user.create({
      data: { email: `alb_${Date.now()}@test.com`, passwordHash: await hashPassword("Correct-Horse-Battery-9"), emailVerifiedAt: new Date(), role: "ADMIN" },
    });
    const token = await signToken({ id: user.id, email: user.email, role: "ADMIN", sessionVersion: user.sessionVersion });
    const app = await prisma.application.create({
      data: {
        ownerId: user.id,
        name: "ALB",
        customDomain: `alb-${Date.now()}.example.com`,
        customDomainStatus: "VERIFIED",
        customDomainCertificateArn: "arn:cert:site",
      },
    });
    const params = { params: Promise.resolve({ id: app.id }) };
    const req = () => new Request(`http://localhost/x/${app.id}/activate`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });

    certStatus = "PENDING_VALIDATION";
    assert.strictEqual((await activate(req(), params)).status, 409);
    assert.ok(!listener.has("arn:cert:site"));

    certStatus = "ISSUED";
    const ok = await activate(req(), params);
    assert.strictEqual(ok.status, 200);
    const body = await ok.json();
    assert.strictEqual(body.customDomainStatus, "ACTIVE");
    assert.deepStrictEqual(body.dns, { recordType: "CNAME", name: app.customDomain, value: DNS });
    assert.ok(listener.has("arn:cert:site"));

    assert.strictEqual((await activate(req(), params)).status, 200, "repeat calls are safe");
    listener = new Set();
  });
});
