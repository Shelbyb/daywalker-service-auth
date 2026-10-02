import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { dataStore, ClientCredentialData } from "./data-store";
import { verifyClientSecretHash, hasScope, isOriginAllowed } from "./credential";
import { getJwtSecret, getClientIpConfig } from "./env";

export {
  hashPassword,
  validatePasswordStrength,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
} from "./password";

export type UserRole = "ADMIN" | "USER";

export interface AuthUser {
  id: string;
  email: string;
  name?: string | null;
  role: UserRole;
  /** User.sessionVersion at issue time; bumping it in the DB revokes the session. */
  sessionVersion?: number;
}

export interface AuthContext {
  type: "USER" | "CLIENT_CREDENTIAL";
  user?: AuthUser;
  credential?: ClientCredentialData;
}

export const COOKIE_NAME = "auth_session_token";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getJwtKey(): Uint8Array {
  return new TextEncoder().encode(getJwtSecret());
}

/**
 * Session cookie options shared by login and password-change responses.
 */
export function sessionCookie(token: string) {
  return {
    name: COOKIE_NAME,
    value: token,
    httpOnly: true,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

/**
 * Build a JSON response that signs the user in (sets the session cookie).
 */
export async function createSessionResponse(
  user: { id: string; email: string; name: string | null; role: UserRole | string; sessionVersion: number },
  body: Record<string, unknown> = {}
): Promise<NextResponse> {
  const authUser: AuthUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role as UserRole,
    sessionVersion: user.sessionVersion,
  };
  const token = await signToken(authUser);
  const response = NextResponse.json({
    success: true,
    token,
    user: { id: authUser.id, email: authUser.email, name: authUser.name, role: authUser.role },
    ...body,
  });
  response.cookies.set(sessionCookie(token));
  return response;
}

/**
 * Compare plain password against stored hash.
 */
export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/**
 * Sign a session JWT for the authenticated user.
 */
export async function signToken(payload: AuthUser, expiresIn: string = "7d"): Promise<string> {
  return new SignJWT({
    id: payload.id,
    email: payload.email,
    name: payload.name,
    role: payload.role,
    sv: payload.sessionVersion ?? 0,
    typ: "session",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getJwtKey());
}

/**
 * Verify a session JWT's signature and expiry (no database check).
 */
export async function verifyToken(token: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey());
    if (!payload.id || !payload.email || !payload.role) {
      return null;
    }
    // Reject purpose-specific tokens (e.g. the short-lived MFA challenge token)
    if (payload.typ && payload.typ !== "session") {
      return null;
    }
    return {
      id: payload.id as string,
      email: payload.email as string,
      name: (payload.name as string) || null,
      role: payload.role as UserRole,
      sessionVersion: typeof payload.sv === "number" ? payload.sv : 0,
    };
  } catch {
    return null;
  }
}

/**
 * Verify a session JWT and confirm against the database that the account still
 * exists, is not deleted, and the session has not been revoked. The role is taken
 * from the database so demotions apply immediately.
 */
export async function verifySession(token: string): Promise<AuthUser | null> {
  const claims = await verifyToken(token);
  if (!claims) return null;

  const state = await dataStore.getUserAuthState(claims.id);
  if (!state || state.sessionVersion !== (claims.sessionVersion ?? 0)) {
    return null;
  }
  return {
    id: state.id,
    email: state.email,
    name: state.name,
    role: state.role as UserRole,
    sessionVersion: state.sessionVersion,
  };
}

/**
 * Short-lived token proving the password step succeeded for an MFA-enabled account.
 */
export async function signMfaChallenge(userId: string): Promise<string> {
  return new SignJWT({ id: userId, typ: "mfa" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(getJwtKey());
}

export async function verifyMfaChallenge(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey());
    return payload.typ === "mfa" && typeof payload.id === "string" ? payload.id : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the client IP without trusting values the client can spoof.
 * See getClientIpConfig() for configuration.
 */
export function resolveClientIp(req: Request | NextRequest): string {
  const { header, trustedHops } = getClientIpConfig();
  if (header) {
    const value = req.headers.get(header)?.trim();
    if (value) return value;
  }
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded && trustedHops > 0) {
    const hops = forwarded.split(",").map((h) => h.trim()).filter(Boolean);
    const candidate = hops[Math.max(0, hops.length - trustedHops)];
    if (candidate) return candidate;
  }
  return req.headers.get("x-real-ip")?.trim() || "127.0.0.1";
}

/**
 * Extract caller request metadata (origin, referer, ip, user-agent).
 */
export function extractCallerMetadata(req?: Request | NextRequest) {
  if (!req) {
    return { origin: null, referer: null, ipAddress: "127.0.0.1", userAgent: "unknown" };
  }

  const origin =
    req.headers.get("origin") ||
    req.headers.get("x-caller-origin") ||
    req.headers.get("x-origin") ||
    req.headers.get("x-forwarded-host") ||
    null;
  const referer = req.headers.get("referer") || null;
  const ipAddress = resolveClientIp(req);
  const userAgent = req.headers.get("user-agent") || "unknown";

  return { origin, referer, ipAddress, userAgent };
}

/**
 * Parse client credentials from HTTP headers (x-client-id/secret, Basic auth, or Bearer credentials).
 */
export function parseClientCredentialsFromHeaders(req?: Request | NextRequest): {
  clientId: string;
  clientSecret: string;
} | null {
  if (!req) return null;

  // 1. Direct custom headers
  const xClientId = req.headers.get("x-client-id");
  const xClientSecret = req.headers.get("x-client-secret");
  if (xClientId && xClientSecret) {
    return { clientId: xClientId.trim(), clientSecret: xClientSecret.trim() };
  }

  // 2. HTTP Authorization Header
  const authHeader = req.headers.get("authorization");
  if (authHeader) {
    // Basic Auth
    if (authHeader.toLowerCase().startsWith("basic ")) {
      try {
        const base64Credentials = authHeader.substring(6).trim();
        const decoded = Buffer.from(base64Credentials, "base64").toString("utf-8");
        const colonIndex = decoded.indexOf(":");
        if (colonIndex > 0) {
          return {
            clientId: decoded.substring(0, colonIndex).trim(),
            clientSecret: decoded.substring(colonIndex + 1).trim(),
          };
        }
      } catch {
        // invalid basic format
      }
    }

    // Bearer Client credentials format: "Bearer client_...:sec_..."
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.substring(7).trim();
      if (token.includes(":") && token.startsWith("client_")) {
        const [clientId, clientSecret] = token.split(":");
        if (clientId && clientSecret) {
          return { clientId: clientId.trim(), clientSecret: clientSecret.trim() };
        }
      }
    }
  }

  return null;
}

/**
 * Authenticates client credentials against database/memory store, verifying scopes and origin whitelisting.
 */
export async function authenticateClientCredential(
  req: Request | NextRequest,
  requiredScope?: string
): Promise<
  | { credential: ClientCredentialData; response?: never }
  | { credential?: never; response: NextResponse }
> {
  const parsed = parseClientCredentialsFromHeaders(req);
  if (!parsed) {
    return {
      response: NextResponse.json(
        { error: "Unauthorized", message: "Client credentials required (X-Client-Id & X-Client-Secret)" },
        { status: 401 }
      ),
    };
  }

  const { clientId, clientSecret } = parsed;
  const credential = await dataStore.findClientCredentialByClientId(clientId);

  if (!credential) {
    return {
      response: NextResponse.json(
        { error: "Unauthorized", message: "Invalid client credentials (Client ID not found)" },
        { status: 401 }
      ),
    };
  }

  // Status check
  if (credential.status !== "ACTIVE") {
    return {
      response: NextResponse.json(
        { error: "Unauthorized", message: `Client credentials are ${credential.status.toLowerCase()}` },
        { status: 401 }
      ),
    };
  }

  // Expiration check
  if (credential.expiresAt && new Date(credential.expiresAt).getTime() < Date.now()) {
    return {
      response: NextResponse.json(
        { error: "Unauthorized", message: "Client credentials have expired" },
        { status: 401 }
      ),
    };
  }

  // Timing-safe secret verification
  const isSecretValid = verifyClientSecretHash(clientSecret, credential.clientSecretHash);
  if (!isSecretValid) {
    return {
      response: NextResponse.json(
        { error: "Unauthorized", message: "Invalid client credentials (Secret mismatch)" },
        { status: 401 }
      ),
    };
  }

  // URL / Origin whitelisting verification
  const { origin, referer, ipAddress, userAgent } = extractCallerMetadata(req);
  const candidateOrigins = [
    origin,
    referer,
    req.headers.get("x-caller-origin"),
    req.headers.get("x-origin"),
    req.headers.get("x-forwarded-host"),
    ipAddress,
  ].filter((o): o is string => typeof o === "string" && o.trim().length > 0);
  const callerOrigin = origin || referer || null;

  if (credential.allowedOrigins && credential.allowedOrigins.length > 0) {
    const originAllowed = isOriginAllowed(candidateOrigins, credential.allowedOrigins);
    if (!originAllowed) {
      return {
        response: NextResponse.json(
          {
            error: "Forbidden",
            message: `Caller origin '${callerOrigin || ipAddress}' is not whitelisted for these client credentials`,
            allowedOrigins: credential.allowedOrigins,
          },
          { status: 403 }
        ),
      };
    }
  }

  // Scope verification
  if (requiredScope && !hasScope(credential.scopes, requiredScope)) {
    return {
      response: NextResponse.json(
        {
          error: "Forbidden",
          message: `Insufficient client credential permissions: missing required scope '${requiredScope}'`,
          grantedScopes: credential.scopes,
        },
        { status: 403 }
      ),
    };
  }

  // Asynchronously record client credential usage
  try {
    const url = new URL(req.url);
    const endpoint = url.pathname;
    const method = req.method || "GET";
    dataStore
      .recordClientCredentialUsage({
        credentialId: credential.id,
        endpoint,
        method,
        statusCode: 200,
        origin,
        referer,
        ipAddress,
        userAgent,
        latencyMs: 15,
      })
      .catch((err) => console.warn("[Client Credential Log Error]", err));
  } catch {
    // Ignore logging failures
  }

  return { credential };
}

/**
 * Extract auth user from incoming Request / NextRequest header or cookie.
 */
export async function getAuthUser(req?: Request | NextRequest): Promise<AuthUser | null> {
  let token: string | null = null;

  // 1. Try Bearer header
  if (req) {
    const authHeader = req.headers.get("authorization");
    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      const extracted = authHeader.substring(7).trim();
      // Ensure it's not a client credentials bearer string
      if (!extracted.startsWith("client_") && !extracted.startsWith("sec_")) {
        token = extracted;
      }
    }
  }

  // 2. Try Cookie if header token not found
  if (!token) {
    try {
      const cookieStore = await cookies();
      const sessionCookie = cookieStore.get(COOKIE_NAME);
      if (sessionCookie?.value) {
        token = sessionCookie.value;
      }
    } catch {
      // Cookies might not be accessible outside of Next.js server context
    }
  }

  if (!token && req && "cookies" in req) {
    const nextReq = req as NextRequest;
    const cookie = nextReq.cookies.get(COOKIE_NAME);
    if (cookie?.value) {
      token = cookie.value;
    }
  }

  if (!token) {
    return null;
  }

  return verifySession(token);
}

/**
 * Guard for API routes requiring authentication (supports both user sessions and client credentials).
 */
export async function requireAuth(
  req: Request | NextRequest,
  requiredScope?: string
): Promise<
  | { user: AuthUser; auth: AuthContext; credential?: ClientCredentialData; response?: never }
  | { user?: never; auth?: never; credential?: never; response: NextResponse }
> {
  // 1. Check if client credentials headers are present
  const hasClientCredentials = parseClientCredentialsFromHeaders(req);
  if (hasClientCredentials) {
    const credAuth = await authenticateClientCredential(req, requiredScope);
    if (credAuth.response) {
      return { response: credAuth.response };
    }
    const syntheticUser: AuthUser = {
      id: credAuth.credential.id,
      email: credAuth.credential.clientId,
      name: credAuth.credential.name,
      role: "ADMIN",
    };
    return {
      user: syntheticUser,
      credential: credAuth.credential,
      auth: {
        type: "CLIENT_CREDENTIAL",
        user: syntheticUser,
        credential: credAuth.credential,
      },
    };
  }

  // 2. Otherwise authenticate via session JWT
  const user = await getAuthUser(req);
  if (!user) {
    return {
      response: NextResponse.json(
        { error: "Unauthorized", message: "Authentication required (User session or Client Credentials)" },
        { status: 401 }
      ),
    };
  }

  return {
    user,
    auth: {
      type: "USER",
      user,
    },
  };
}

/**
 * Guard for API routes requiring Admin role or appropriate Client Credential scopes.
 */
export async function requireAdmin(
  req: Request | NextRequest,
  requiredScope?: string
): Promise<
  | { user: AuthUser; auth: AuthContext; credential?: ClientCredentialData; response?: never }
  | { user?: never; auth?: never; credential?: never; response: NextResponse }
> {
  // 1. Check client credentials
  const hasClientCredentials = parseClientCredentialsFromHeaders(req);
  if (hasClientCredentials) {
    const credAuth = await authenticateClientCredential(req, requiredScope || "*");
    if (credAuth.response) {
      return { response: credAuth.response };
    }
    const syntheticUser: AuthUser = {
      id: credAuth.credential.id,
      email: credAuth.credential.clientId,
      name: credAuth.credential.name,
      role: "ADMIN",
    };
    return {
      user: syntheticUser,
      credential: credAuth.credential,
      auth: {
        type: "CLIENT_CREDENTIAL",
        user: syntheticUser,
        credential: credAuth.credential,
      },
    };
  }

  // 2. Check user session
  const auth = await requireAuth(req, requiredScope);
  if (auth.response) {
    return auth;
  }

  if (auth.user.role !== "ADMIN") {
    return {
      response: NextResponse.json(
        { error: "Forbidden", message: "Administrator access required" },
        { status: 403 }
      ),
    };
  }

  return {
    user: auth.user,
    auth: auth.auth,
    credential: auth.credential,
  };
}
