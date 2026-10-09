import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { parseSignatureInput, buildSignatureBase, contentDigest } from "./http-signature";
import { signedRequest, makeSigningKey } from "../tests/signing";
import { isDomainAllowed, parseRegistration } from "./signing-keys";

describe("RFC 9421 parsing", () => {
  it("parses Signature-Input and builds the signature base", () => {
    const { privateKey } = makeSigningKey("k");
    const req = signedRequest(privateKey, { kid: "k", bearer: "x", body: "{}", created: 1700000000 });
    const parsed = parseSignatureInput(req.headers.get("signature-input")!.replace(/^sig1=/, "sig1="))!;
    assert.deepEqual(parsed.components, ["@method", "@path", "@authority", "content-digest"]);
    assert.equal(parsed.params.keyid, "k");
    assert.equal(parsed.params.alg, "ed25519");
    assert.equal(parsed.params.created, 1700000000);
    const base = buildSignatureBase(req, parsed)!;
    assert.match(base, /^"@method": POST\n"@path": \/api\/v1\/tokens\/validate\n"@authority": auth\.daywalker\.dev\n"content-digest": sha-256=:/);
    assert.ok(base.endsWith(`"@signature-params": ${parsed.rawParams}`));
  });

  it("rejects malformed Signature-Input", () => {
    assert.equal(parseSignatureInput("garbage"), null);
  });

  it("computes RFC 9530 digests", () => {
    assert.equal(contentDigest("{}"), "sha-256=:RBNvo1WzZ4oRRq0W9+hknpT7T8If536DEMBg9hyq/4o=:");
  });
});

describe("key registration validation", () => {
  const jwk = (() => makeSigningKey("k").jwk)();
  it("accepts a public Ed25519 JWK and rejects private material", () => {
    assert.equal(parseRegistration({ keyId: "key_1", domain: "myservice.dev", publicKey: jwk }).ok, true);
    assert.equal(parseRegistration({ keyId: "key_1", domain: "myservice.dev", publicKey: { ...jwk, d: "AA" } }).ok, false);
    assert.equal(parseRegistration({ keyId: "key_1", domain: "myservice.dev", publicKey: { ...jwk, x: "AAAA" } }).ok, false);
  });
  it("enforces domain locking only when the allowlist has domain entries", () => {
    assert.equal(isDomainAllowed([], "a.dev"), true);
    assert.equal(isDomainAllowed(["10.0.0.0/8"], "a.dev"), true);
    assert.equal(isDomainAllowed(["a.dev"], "a.dev"), true);
    assert.equal(isDomainAllowed(["a.dev"], "b.dev"), false);
    assert.equal(isDomainAllowed(["*.a.dev"], "x.a.dev"), true);
  });
});
