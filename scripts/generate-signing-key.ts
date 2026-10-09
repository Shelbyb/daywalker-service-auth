/**
 * Generate an Ed25519 key pair for domain-signed /tokens/validate requests.
 *
 *   npm run signing-key:generate -- sonalyze.daywalker.dev [key-id]
 *
 * Prints:
 *  - the PRIVATE key (PEM): store it as a secret env var on the calling service,
 *    e.g. DAYWALKER_SIGNING_KEY. Never commit it or serve it.
 *  - the PUBLIC key document: serve it at https://<domain>/.well-known/daywalker-keys.json
 *
 * To rotate keys, publish the new key alongside the old one, switch the caller over,
 * then remove the old key from the document.
 */
import crypto from "node:crypto";

const domain = (process.argv[2] || "").trim().toLowerCase();
const kid = (process.argv[3] || `key-${new Date().toISOString().slice(0, 10)}`).trim();

if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
  console.error("Usage: npm run signing-key:generate -- <domain> [key-id]");
  process.exit(1);
}
if (!/^[A-Za-z0-9._-]{1,64}$/.test(kid)) {
  console.error("Key id must be 1–64 characters of letters, digits, '.', '_' or '-'");
  process.exit(1);
}

const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
const jwk = publicKey.export({ format: "jwk" }) as { kty: string; crv: string; x: string };
const document = { keys: [{ kty: jwk.kty, crv: jwk.crv, x: jwk.x, kid, use: "sig", alg: "EdDSA" }] };

console.log(`# 1. Private key: set as a SECRET env var on the service that calls the API`);
console.log(`#    (e.g. DAYWALKER_SIGNING_KEY; newlines may be written as \\n)\n`);
console.log(privateKey.export({ format: "pem", type: "pkcs8" }).toString());
console.log(`# 2. Public key: serve this exact JSON at https://${domain}/.well-known/daywalker-keys.json\n`);
console.log(JSON.stringify(document, null, 2));
console.log(`\n# 3. Send these headers on each request: X-Daywalker-Domain: ${domain}, X-Daywalker-Key-Id: ${kid}`);
