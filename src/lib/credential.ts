import crypto from "crypto";

const CLIENT_ID_PREFIX = "client_live_";
const CLIENT_SECRET_PREFIX = "sec_live_";

export interface GeneratedClientCredential {
  clientId: string;
  clientSecret: string;
  clientSecretHash: string;
  secretPrefix: string;
}

export interface ApiScopeDefinition {
  scope: string;
  name: string;
  description: string;
  category: "SERVICES" | "TOKENS" | "TIERS" | "USERS" | "ANALYTICS" | "CREDENTIALS" | "WEBHOOKS" | "GLOBAL";
}

export const AVAILABLE_SCOPES: ApiScopeDefinition[] = [
  {
    scope: "*",
    name: "Full System Access (Wildcard)",
    description: "Unrestricted administrative privileges across all system API endpoints.",
    category: "GLOBAL",
  },
  {
    scope: "services:read",
    name: "Read Services",
    description: "List and inspect registered microservices and rate limit rules.",
    category: "SERVICES",
  },
  {
    scope: "services:write",
    name: "Manage Services",
    description: "Create, update, toggle, and delete microservices and rate limit policies.",
    category: "SERVICES",
  },
  {
    scope: "tokens:read",
    name: "Read API Tokens",
    description: "List and view service API tokens and metadata.",
    category: "TOKENS",
  },
  {
    scope: "tokens:write",
    name: "Manage API Tokens",
    description: "Provision, update, and revoke API tokens for authorized services.",
    category: "TOKENS",
  },
  {
    scope: "tokens:validate",
    name: "Validate API Tokens",
    description: "Perform downstream token verification and sliding-window rate limit checks.",
    category: "TOKENS",
  },
  {
    scope: "entitlements:read",
    name: "Read Entitlements",
    description: "Inspect user service access permissions and assignments.",
    category: "SERVICES",
  },
  {
    scope: "entitlements:write",
    name: "Manage Entitlements",
    description: "Grant, modify, and revoke user access to specific microservices.",
    category: "SERVICES",
  },
  {
    scope: "tiers:read",
    name: "Read Tiers",
    description: "View billing tiers, pricing models, and service allocations.",
    category: "TIERS",
  },
  {
    scope: "tiers:write",
    name: "Manage Tiers",
    description: "Create and update billing tiers and perform bulk service tier assignments.",
    category: "TIERS",
  },
  {
    scope: "users:read",
    name: "Read Users",
    description: "List and inspect platform user accounts, roles, and tier associations.",
    category: "USERS",
  },
  {
    scope: "users:write",
    name: "Manage Users",
    description: "Create and update platform user profiles, role assignments, and credentials.",
    category: "USERS",
  },
  {
    scope: "analytics:read",
    name: "Read Analytics",
    description: "Access usage analytics, origin metrics, traffic trends, and error reports.",
    category: "ANALYTICS",
  },
  {
    scope: "credentials:read",
    name: "Read Client Credentials",
    description: "List and inspect API client credentials and allowed origin policies.",
    category: "CREDENTIALS",
  },
  {
    scope: "credentials:write",
    name: "Manage Client Credentials",
    description: "Issue, configure, and revoke programmatic client credentials and scopes.",
    category: "CREDENTIALS",
  },
  {
    scope: "webhooks:write",
    name: "Execute Webhooks",
    description: "Trigger billing provisioning and external event processing webhooks.",
    category: "WEBHOOKS",
  },
];

/**
 * Generates client credentials (clientId + clientSecret).
 */
export function generateClientCredential(): GeneratedClientCredential {
  const clientIdEntropy = crypto.randomBytes(16).toString("hex");
  const secretEntropy = crypto.randomBytes(24).toString("hex");

  const clientId = `${CLIENT_ID_PREFIX}${clientIdEntropy}`;
  const clientSecret = `${CLIENT_SECRET_PREFIX}${secretEntropy}`;
  const clientSecretHash = hashClientSecret(clientSecret);
  const secretPrefix = `${CLIENT_SECRET_PREFIX}${secretEntropy.substring(0, 6)}...`;

  return {
    clientId,
    clientSecret,
    clientSecretHash,
    secretPrefix,
  };
}

/**
 * Hash a raw client secret using SHA-256.
 */
export function hashClientSecret(secret: string): string {
  return crypto.createHash("sha256").update(secret).digest("hex");
}

/**
 * Timing-safe comparison of client secret hashes.
 */
export function verifyClientSecretHash(candidateSecret: string, storedHash: string): boolean {
  const candidateHash = hashClientSecret(candidateSecret);
  if (candidateHash.length !== storedHash.length) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(candidateHash, "utf-8"),
    Buffer.from(storedHash, "utf-8")
  );
}

/**
 * Evaluates whether granted scopes satisfy a required API scope.
 */
export function hasScope(grantedScopes: string[], requiredScope?: string): boolean {
  if (!requiredScope) return true;
  if (!grantedScopes || grantedScopes.length === 0) return false;
  if (grantedScopes.includes("*") || grantedScopes.includes("all") || grantedScopes.includes("admin")) {
    return true;
  }

  // Exact match
  if (grantedScopes.includes(requiredScope)) {
    return true;
  }

  // Resource-level wildcard match (e.g. "services:*" satisfies "services:read")
  const [resource] = requiredScope.split(":");
  if (resource && grantedScopes.includes(`${resource}:*`)) {
    return true;
  }

  return false;
}

/**
 * Normalizes an origin/URL string for comparison.
 */
export function normalizeOrigin(input: string): string {
  if (!input) return "";
  let trimmed = input.trim().toLowerCase();
  
  // Remove trailing slashes
  trimmed = trimmed.replace(/\/+$/, "");

  // If input has protocol, extract hostname & optional port
  try {
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const url = new URL(trimmed);
      return url.host; // includes hostname and port if non-default
    }
  } catch {
    // fallback if not a strict valid URL
  }

  // Strip protocol prefix if present
  trimmed = trimmed.replace(/^https?:\/\//, "");
  // Strip path if present
  trimmed = trimmed.split("/")[0];

  return trimmed;
}

/**
 * Checks whether an incoming origin/URL matches the allowed origins whitelist.
 * Accepts a single caller origin string or an array of candidate origin strings.
 * If allowedOrigins is empty or includes "*", all origins are permitted.
 */
export function isOriginAllowed(
  callerOrigin: string | string[] | null | undefined,
  allowedOrigins: string[] | null | undefined
): boolean {
  // If no allowed origins specified or wildcard present, allow all
  if (!allowedOrigins || allowedOrigins.length === 0) {
    return true;
  }

  const cleanAllowedList = allowedOrigins
    .map((o) => (typeof o === "string" ? o.trim() : ""))
    .filter(Boolean);

  if (cleanAllowedList.length === 0 || cleanAllowedList.includes("*")) {
    return true;
  }

  const callers = (Array.isArray(callerOrigin) ? callerOrigin : [callerOrigin])
    .filter((c): c is string => typeof c === "string" && c.trim().length > 0);

  // If no caller origins are provided, reject
  if (callers.length === 0) {
    return false;
  }

  for (const singleCaller of callers) {
    const rawCaller = singleCaller.toLowerCase().trim();
    const normalizedCaller = normalizeOrigin(singleCaller);
    if (!normalizedCaller) continue;

    const callerHostWithoutPort = normalizedCaller.split(":")[0];

    for (const allowed of cleanAllowedList) {
      if (allowed === "*") return true;

      const rawAllowed = allowed.toLowerCase().trim();
      const normalizedAllowed = normalizeOrigin(allowed);
      const allowedHostWithoutPort = normalizedAllowed.split(":")[0];

      // Exact hostname/origin match
      if (normalizedCaller === normalizedAllowed) {
        return true;
      }

      // Exact string match (e.g. full URL)
      if (rawCaller === rawAllowed) {
        return true;
      }

      // Hostname match without port (e.g. allowed "localhost" matches caller "localhost:3000" or vice versa)
      if (
        (!normalizedAllowed.includes(":") && callerHostWithoutPort === normalizedAllowed) ||
        (!normalizedCaller.includes(":") && allowedHostWithoutPort === normalizedCaller)
      ) {
        return true;
      }

      // Wildcard subdomain match (e.g. *.example.com matches sub.example.com or example.com)
      if (allowed.startsWith("*.")) {
        const domainSuffix = normalizeOrigin(allowed.substring(2));
        const domainSuffixHost = domainSuffix.split(":")[0];
        if (
          normalizedCaller === domainSuffix ||
          callerHostWithoutPort === domainSuffixHost ||
          normalizedCaller.endsWith(`.${domainSuffix}`) ||
          callerHostWithoutPort.endsWith(`.${domainSuffixHost}`)
        ) {
          return true;
        }
      }
    }
  }

  return false;
}
