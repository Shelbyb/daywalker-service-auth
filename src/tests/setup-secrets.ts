/**
 * Loaded before every test file (see the test scripts in package.json). Gives the token pepper a value, so
 * hashing works without Secrets Manager. Tests that install their own secrets provider must include the token
 * pepper too.
 */
import crypto from "node:crypto";
import { setSecretsProvider, SECRET_NAMES } from "../lib/secrets";
import { MemorySecrets } from "../lib/secrets/memory";

setSecretsProvider(new MemorySecrets({ [SECRET_NAMES.tokenPepper]: crypto.randomBytes(48).toString("base64") }));
