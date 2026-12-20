import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBearer, hashBearer, BEARER_PREFIX } from "../lib/client-bearer";

const TOKEN = BEARER_PREFIX + "a".repeat(43);

test("parses a dwb_ bearer header", () => {
  assert.equal(parseBearer(`Bearer ${TOKEN}`), TOKEN);
  assert.equal(parseBearer(`bearer ${TOKEN}`), TOKEN);
});

test("rejects other schemes, other prefixes and short values", () => {
  assert.equal(parseBearer(null), null);
  assert.equal(parseBearer(`Basic ${TOKEN}`), null);
  assert.equal(parseBearer(`Bearer eyJhbGciOi.payload.sig`), null);
  assert.equal(parseBearer("Bearer dwb_short"), null);
  assert.equal(parseBearer(`Bearer ${TOKEN} extra`), null);
});

test("stores only a hash, never the token", () => {
  const h = hashBearer(TOKEN);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.notEqual(h, TOKEN);
  assert.equal(h, hashBearer(TOKEN));
});
