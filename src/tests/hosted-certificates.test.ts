import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { prisma } from "@/lib/prisma";
import { hashPassword, signToken } from "@/lib/auth";
import { setAcmForTests, requestCustomDomainCertificate, getCertificateState } from "@/lib/hosted-certificates";
import { POST as requestCert, GET as readCert } from "@/app/api/v1/applications/[id]/hosted/domain/certificate/route";

const calls: string[] = [];
const fakeAcm = {
  async send(command: { constructor: { name: string }; input: Record<string, unknown> }) {
    calls.push(command.constructor.name);
    if (command.constructor.name === "RequestCertificateCommand") {
      return { CertificateArn: "arn:aws:acm:us-east-1:111111111111:certificate/test" };
    }
    return {
      Certificate: {
        Status: "PENDING_VALIDATION",
        DomainValidationOptions: [{ ResourceRecord: { Name: "_abc.shop.example.com.", Value: "_def.acm-validations.aws." } }],
      },
    };
  },
};

describe("hosted certificates", () => {
  before(() => setAcmForTests(fakeAcm));
  after(() => setAcmForTests(null));

  it("requests a DNS-validated certificate and reads its validation record", async () => {
    const arn = await requestCustomDomainCertificate("shop.example.com");
    assert.match(arn, /^arn:aws:acm:us-east-1:/);
    const state = await getCertificateState(arn);
    assert.strictEqual(state.status, "PENDING_VALIDATION");
    assert.deepStrictEqual(state.validation, { name: "_abc.shop.example.com.", value: "_def.acm-validations.aws." });
  });

  it("only requests a certificate for a verified domain, and only once", async () => {
    const user = await prisma.user.create({
      data: {
        email: `cert_${Date.now()}@test.com`,
        passwordHash: await hashPassword("Correct-Horse-Battery-9"),
        emailVerifiedAt: new Date(),
        role: "ADMIN",
      },
    });
    const token = await signToken({ id: user.id, email: user.email, role: "ADMIN", sessionVersion: user.sessionVersion });
    const app = await prisma.application.create({
      data: { ownerId: user.id, name: "Cert", customDomain: `cert-${Date.now()}.example.com`, customDomainStatus: "PENDING" },
    });
    const url = `http://localhost/x/${app.id}/certificate`;
    const params = { params: Promise.resolve({ id: app.id }) };
    const req = (method: string) => new Request(url, { method, headers: { Authorization: `Bearer ${token}` } });

    const early = await requestCert(req("POST"), params);
    assert.strictEqual(early.status, 400, "pending domains don't get a certificate");

    await prisma.application.update({ where: { id: app.id }, data: { customDomainStatus: "VERIFIED" } });
    calls.length = 0;
    const first = await requestCert(req("POST"), params);
    assert.strictEqual(first.status, 200);
    const body = await first.json();
    assert.strictEqual(body.validation.recordType, "CNAME");
    assert.strictEqual(calls.filter((c) => c === "RequestCertificateCommand").length, 1);

    const again = await requestCert(req("POST"), params);
    assert.strictEqual(again.status, 200);
    assert.strictEqual(calls.filter((c) => c === "RequestCertificateCommand").length, 1, "no second certificate");

    const read = await readCert(req("GET"), params);
    assert.strictEqual((await read.json()).certificateStatus, "PENDING_VALIDATION");
  });
});
