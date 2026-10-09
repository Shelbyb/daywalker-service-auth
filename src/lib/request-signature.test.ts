import { describe, it, afterEach } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import { makeSigningKey, signedRequest, VALIDATE_URL as URL_ } from "../tests/signing";
import {
  verifyRequestSignature,
  setSigningKeysForTests,
  parseKeysDocument,
  isPublicIp,
} from "./request-signature";

const verify = async (req: Request) => verifyRequestSignature(req, await req.clone().text());
const BODY = JSON.stringify({ token: "srv_live_x", serviceSlug: "svc" });

describe("domain-signed requests", () => {
  afterEach(() => setSigningKeysForTests(null));

  it("is absent when no signature headers are sent", async () => {
    assert.deepStrictEqual(await verify(new Request(URL_, { method: "POST", body: BODY })), { status: "absent" });
  });

  it("accepts a valid signature from the domain's published key", async () => {
    const { privateKey, jwk } = makeSigningKey();
    setSigningKeysForTests({ "sonalyze.daywalker.dev": { keys: [jwk] } });
    const res = await verify(signedRequest(privateKey, { domain: "Sonalyze.Daywalker.dev", body: BODY, kid: "k1" }));
    assert.deepStrictEqual(res, { status: "valid", domain: "sonalyze.daywalker.dev", keyId: "k1" });
  });

  it("rejects replays, stale timestamps, and tampering", async () => {
    const { privateKey, jwk } = makeSigningKey();
    setSigningKeysForTests({ "a.daywalker.dev": { keys: [jwk] } });
    const nonce = crypto.randomBytes(18).toString("base64url");

    assert.strictEqual((await verify(signedRequest(privateKey, { domain: "a.daywalker.dev", body: BODY, nonce }))).status, "valid");
    const replay = await verify(signedRequest(privateKey, { domain: "a.daywalker.dev", body: BODY, nonce }));
    assert.deepStrictEqual(replay.status, "invalid");
    assert.match((replay as { reason: string }).reason, /already used/);

    const stale = await verify(
      signedRequest(privateKey, { domain: "a.daywalker.dev", body: BODY, timestamp: Math.floor(Date.now() / 1000) - 3600 })
    );
    assert.match((stale as { reason: string }).reason, /within 300 seconds/);

    for (const tamper of [
      { body: JSON.stringify({ token: "srv_live_other", serviceSlug: "svc" }) },
      { path: "/api/v1/other" },
      { domain: "b.daywalker.dev" },
    ]) {
      const res = await verify(signedRequest(privateKey, { domain: "a.daywalker.dev", body: BODY, tamper }));
      assert.strictEqual(res.status, "invalid", JSON.stringify(tamper));
    }
  });

  it("rejects signatures from keys the domain didn't publish", async () => {
    const published = makeSigningKey();
    const attacker = makeSigningKey();
    setSigningKeysForTests({ "a.daywalker.dev": { keys: [published.jwk] }, "empty.daywalker.dev": { keys: [] } });
    const wrongKey = await verify(signedRequest(attacker.privateKey, { domain: "a.daywalker.dev", body: BODY }));
    assert.match((wrongKey as { reason: string }).reason, /does not match any key/);
    const noKeys = await verify(signedRequest(attacker.privateKey, { domain: "empty.daywalker.dev", body: BODY }));
    assert.match((noKeys as { reason: string }).reason, /No Ed25519 keys found/);
  });

  it("only tries the key named by X-Daywalker-Key-Id", async () => {
    const one = makeSigningKey("one");
    const two = makeSigningKey("two");
    setSigningKeysForTests({ "a.daywalker.dev": { keys: [one.jwk, two.jwk] } });
    assert.strictEqual((await verify(signedRequest(two.privateKey, { domain: "a.daywalker.dev", body: BODY, kid: "two" }))).status, "valid");
    assert.strictEqual((await verify(signedRequest(two.privateKey, { domain: "a.daywalker.dev", body: BODY, kid: "one" }))).status, "invalid");
    assert.strictEqual((await verify(signedRequest(two.privateKey, { domain: "a.daywalker.dev", body: BODY }))).status, "valid");
  });

  it("requires every signature header and well-formed values", async () => {
    const { privateKey, jwk } = makeSigningKey();
    setSigningKeysForTests({ "a.daywalker.dev": { keys: [jwk] } });
    const partial = new Request(URL_, { method: "POST", headers: { "X-Daywalker-Domain": "a.daywalker.dev" }, body: BODY });
    assert.match(((await verify(partial)) as { reason: string }).reason, /Incomplete signature/);
    const ipDomain = await verify(signedRequest(privateKey, { domain: "10.0.0.1", body: BODY }));
    assert.match((ipDomain as { reason: string }).reason, /domain name/);
    const shortNonce = await verify(signedRequest(privateKey, { domain: "a.daywalker.dev", body: BODY, nonce: "short" }));
    assert.match((shortNonce as { reason: string }).reason, /Nonce/);
  });

  it("parses only Ed25519 public keys and refuses documents that expose a private key", () => {
    const { privateKey, jwk } = makeSigningKey();
    const priv = privateKey.export({ format: "jwk" }) as Record<string, string>;
    assert.strictEqual(parseKeysDocument({ keys: [jwk] }).length, 1);
    assert.strictEqual(parseKeysDocument({ keys: [{ ...priv, kid: "leak" }] }).length, 0);
    assert.strictEqual(parseKeysDocument({ keys: [{ kty: "RSA", n: "x", e: "AQAB" }] }).length, 0);
    assert.strictEqual(parseKeysDocument({ nope: true }).length, 0);
    assert.strictEqual(parseKeysDocument(null).length, 0);
  });

  it("only fetches keys from public addresses", () => {
    for (const ip of ["8.8.8.8", "161.35.49.99", "2606:4700:7::60"]) assert.strictEqual(isPublicIp(ip), true, ip);
    for (const ip of [
      "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
      "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "not-an-ip",
    ]) {
      assert.strictEqual(isPublicIp(ip), false, ip);
    }
  });
});
