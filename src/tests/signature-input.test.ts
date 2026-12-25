import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseSignatureInput } from "@/lib/http-signature";
import { valkey } from "@/lib/valkey";

// http-signature loads the Valkey client; close it so the test process can exit.
after(() => {
  valkey.disconnect();
});

describe("parseSignatureInput", () => {
  it("parses label, covered components and parameters", () => {
    const parsed = parseSignatureInput('sig1=("@method" "@path");created=1700000000;keyid="test-key"');
    assert.ok(parsed);
    assert.equal(parsed.label, "sig1");
    assert.deepEqual(parsed.components, ["@method", "@path"]);
    assert.deepEqual(parsed.params, { created: 1700000000, keyid: "test-key" });
    assert.equal(parsed.rawParams, '("@method" "@path");created=1700000000;keyid="test-key"');
  });

  it("accepts an empty component list", () => {
    const parsed = parseSignatureInput("sig1=();created=1");
    assert.ok(parsed);
    assert.deepEqual(parsed.components, []);
  });

  it("rejects unquoted component names", () => {
    assert.equal(parseSignatureInput("sig1=(method)"), null);
  });

  it("rejects a value without the parenthesized list", () => {
    assert.equal(parseSignatureInput('sig1="@method"'), null);
  });

  it("rejects a label that does not start with a letter or asterisk", () => {
    assert.equal(parseSignatureInput('1sig=("@method")'), null);
  });
});
