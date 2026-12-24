import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";

import { getJwtSecret } from "@/lib/env";
import { logPlatformOrigin } from "@/lib/origin-events";

const COOKIE_NAME = "auth_session_token";

/**
 * Content-Security-Policy with a per-request nonce. Next.js reads the nonce from
 * the forwarded request's CSP header and applies it to its own inline scripts,
 * so no 'unsafe-inline' is needed for scripts.
 */
function buildCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline styles are required by Next.js and Swagger UI
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/** Hostnames of the platform itself: requests on these never go looking for a hosted page. */
function platformHost(): string | null {
  const base = process.env.NEXT_PUBLIC_APP_URL;
  if (!base) return null;
  try {
    return new URL(base).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Requests on a non-platform hostname (<slug>.daywalker.host or a customer's own domain) are looked up
 * through the public resolve endpoint. A match rewrites "/" to that application's hosted storefront;
 * other paths on those hosts go through the normal flow. Unknown hosts are left alone, so health checks
 * and internal hostnames keep working.
 */
async function hostedRewrite(request: NextRequest): Promise<NextResponse | null> {
  const host = (request.headers.get("host") ?? "").toLowerCase();
  const own = platformHost();
  if (!host || host.startsWith("localhost") || host.startsWith("127.0.0.1") || host === own) return null;
  if (request.nextUrl.pathname.startsWith("/api/v1/hosted/resolve")) return null;
  if (!own) return null;

  const origin = `${request.nextUrl.protocol}//${own}`;
  let uuid: string | null = null;
  try {
    const res = await fetch(`${origin}/api/v1/hosted/resolve?host=${encodeURIComponent(host)}`, {
      signal: AbortSignal.timeout(2_000),
    });
    if (res.ok) uuid = ((await res.json()) as { uuid?: string }).uuid ?? null;
  } catch {
    return null;
  }
  if (!uuid) return null;

  if (request.nextUrl.pathname === "/") {
    return NextResponse.rewrite(new URL(`/store/${uuid}`, request.url));
  }
  // A hosted address serves its storefront and the API the storefront calls, nothing else of the app
  if (!request.nextUrl.pathname.startsWith("/api/")) {
    return new NextResponse("Not Found", { status: 404 });
  }
  return null;
}

/** Paths of the license router (src/lib/license/router.ts). Each route checks its own credential. */
const LICENSE_API_ROUTES: RegExp[] = [
  /^\/api\/v1\/health$/,
  /^\/api\/v1\/jwks$/,
  /^\/api\/v1\/customers\/[^/]+$/,
  /^\/api\/v1\/licenses$/,
  /^\/api\/v1\/licenses\/[^/]+\/(keys|revocations|sessions)$/,
  /^\/api\/v1\/refresh-tokens$/,
  /^\/api\/v1\/devices$/,
  /^\/api\/v1\/devices\/[^/]+$/,
  /^\/api\/v1\/webhook-endpoints$/,
  /^\/api\/v1\/entitlement-checks$/,
  /^\/api\/v1\/token-introspections$/,
  /^\/api\/v1\/vendor-webhook-events$/,
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);
  // Forwarded request headers: never let callers inject identity headers
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-user-id");
  requestHeaders.delete("x-user-email");
  requestHeaders.delete("x-user-role");
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);

  const next = () => {
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", csp);
    return response;
  };

  // Static assets and internal next paths are bypassed
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon.ico") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  // Origin verification is recorded for API calls and never refuses here. The proxy's own call to the
  // hosted resolver is server-to-server, so it isn't counted.
  if (pathname.startsWith("/api/") && !pathname.startsWith("/api/v1/hosted/resolve")) {
    void logPlatformOrigin(request, platformHost());
  }

  // Hosted pages on a generated or custom domain: serve the application's storefront at "/"
  const hostedResponse = await hostedRewrite(request);
  if (hostedResponse) return hostedResponse;

  // Public paths
  const publicPaths = [
    "/login",
    "/signup",
    "/verify-email",
    "/forgot-password",
    "/reset-password",
    "/api/health",
    // Coarse platform status, deliberately readable by anyone whose integration is failing
    "/status",
    "/api/v1/status",
    // Generated share image: crawlers fetch it unauthenticated and the path has no dot
    "/opengraph-image",
    "/api/v1/auth/password/forgot",
    "/api/v1/auth/password/reset",
    "/api/v1/auth/signup",
    "/api/v1/auth/verify-email",
    "/docs",
    "/api/docs",
    "/api/v1/auth/login",
    // Maps a hostname to a hosted application; the proxy calls it for generated and custom domains
    "/api/v1/hosted/resolve",
    "/api/v1/tokens/validate",
    "/api/v1/keys/register",
    "/api/v1/oauth/token",
    // RFC 7662 / RFC 7009: the route itself authenticates the caller with a DPoP access token or a signature
    "/api/v1/oauth/introspect",
    "/api/v1/oauth/revoke",
    // Served to unauthenticated OAuth clients; also matched by the dot rule above, listed here so it is explicit
    "/.well-known/oauth-authorization-server",
    "/api/v1/webhooks",
    // Hosted storefront pages: signed-out buyers see the sign-in form here
    "/store",
  ];

  // Public, read-only storefront data for embeds. Exact path only; checkout on the same prefix still requires auth.
  const isPublicStorefrontApi =
    request.method === "GET" && /^\/api\/v1\/apps\/[^/]+\/storefront$/.test(pathname);

  const isPublic = publicPaths.some(
    (p) => pathname === p || pathname.startsWith(p + "/")
  );

  // Read-only site state (enabled flags and banners for the caller). Exact path only.
  const isPublicSiteApi = request.method === "GET" && pathname === "/api/v1/site";
  // Consent form lookup and the visitor's answer. Called by hosted pages and the SDK; exact paths only.
  const isPublicConsentApi =
    ((request.method === "GET" || request.method === "OPTIONS") && pathname === "/api/v1/consent/config") ||
    ((request.method === "POST" || request.method === "OPTIONS") && pathname === "/api/v1/consent/identify");

  // The landing page at "/" is public. Exact match only: the prefix rule above would open every path.
  const isLandingPage = request.method === "GET" && pathname === "/";

  // The license API is served under /api/v1. Its paths are listed below, so the session check never applies to them. Only the paths the license router owns are opened here; each one authenticates the caller itself
  // (API key, or the webhook signature). The platform's own /v1 routes keep the session check.
  const isLicenseApi = LICENSE_API_ROUTES.some((r) => r.test(pathname));

  if (isPublic || isLandingPage || isPublicStorefrontApi || isPublicSiteApi || isPublicConsentApi || isLicenseApi) {
    return next();
  }

  // Check if request is carrying client credentials (let API routes handle direct validation)
  const hasClientCredentials =
    request.headers.get("x-client-id") ||
    (request.headers.get("authorization")?.toLowerCase().startsWith("basic ")) ||
    // OAuth access tokens are DPoP-bound (RFC 9449); the route verifies token and proof itself
    (request.headers.get("authorization")?.toLowerCase().startsWith("dpop ")) ||
    (request.headers.get("authorization")?.toLowerCase().startsWith("bearer ") &&
      (request.headers.get("authorization")?.includes("client_") ||
        request.headers.get("authorization")?.includes("sec_")));

  if (pathname.startsWith("/api/") && hasClientCredentials) {
    return next();
  }

  // Check auth token in cookie or Bearer header
  let token: string | null = null;
  const cookie = request.cookies.get(COOKIE_NAME);
  if (cookie?.value) {
    token = cookie.value;
  } else {
    const authHeader = request.headers.get("authorization");
    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      token = authHeader.substring(7).trim();
    }
  }

  // If attempting to access root or dashboard routes without token, redirect to /login
  if (!token) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Authentication required" },
        { status: 401 }
      );
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(getJwtSecret()));
    const role = payload.role as string;
    if (payload.typ && payload.typ !== "session") {
      throw new Error("Not a session token");
    }

    // Check admin-only UI routes
    if (pathname.startsWith("/admin") && role !== "ADMIN") {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: "Forbidden", message: "Administrator access required" },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }

    // Pass user headers downstream (signature-verified claims only; routes
    // still re-validate the session against the database)
    requestHeaders.set("x-user-id", (payload.id as string) || "");
    requestHeaders.set("x-user-email", (payload.email as string) || "");
    requestHeaders.set("x-user-role", role || "");

    return next();
  } catch {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Invalid or expired session token" },
        { status: 401 }
      );
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
