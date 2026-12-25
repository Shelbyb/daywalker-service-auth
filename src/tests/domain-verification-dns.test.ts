import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  domainVerificationRecordMatches,
  newVerificationToken,
  setTxtResolverForTests,
} from "@/lib/hosted-domains";

afterEach(() => setTxtResolverForTests(null));

describe("domainVerificationRecordMatches", () => {
  it("looks up the verification record name and matches a split TXT value", async () => {
    const seen: string[] = [];
    setTxtResolverForTests(async (name) => {
      seen.push(name);
      return [["abc", "def"]];
    });
    assert.equal(await domainVerificationRecordMatches("shop.example.com", "abcdef"), true);
    assert.deepEqual(seen, ["_daywalker-verify.shop.example.com"]);
  });

  it("does not match a different token", async () => {
    setTxtResolverForTests(async () => [["abc"]]);
    assert.equal(await domainVerificationRecordMatches("shop.example.com", "abcdef"), false);
  });

  it("counts a DNS error as not verified", async () => {
    setTxtResolverForTests(async () => {
      throw new Error("ENOTFOUND");
    });
    assert.equal(await domainVerificationRecordMatches("shop.example.com", "abcdef"), false);
  });
});

describe("newVerificationToken", () => {
  it("is 32 URL-safe characters", () => {
    const token = newVerificationToken();
    assert.equal(token.length, 32);
    assert.match(token, /^[A-Za-z0-9_-]+$/);
  });

  it("differs between calls", () => {
    assert.notEqual(newVerificationToken(), newVerificationToken());
  });
});
