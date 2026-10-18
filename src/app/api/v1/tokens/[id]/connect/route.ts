import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { checkRateLimit } from "@/lib/rate-limit";
import { normalizeAllowlist, parseAllowlistEntry } from "@/lib/caller-allowlist";
import { listDomainKeys } from "@/lib/signing-keys";
import { listTokenServices, tokenServiceIds } from "@/lib/token-services";

interface Params {
  params: Promise<{ id: string }>;
}

/** Commands a service runs to connect, shown in the dashboard. */
function setupSteps(domain: string, serviceSlug: string) {
  // serviceSlug may be a comma-separated list: one token and one signing key serve all of them
  return {
    install: "npm install @shelbyb/daywalker-sdk",
    init: `npx daywalker init --domain ${domain} --service ${serviceSlug}`,
    initDigitalOcean: `npx daywalker init --domain ${domain} --service ${serviceSlug} --do-app <your-app-name>`,
    check: "npx daywalker check",
    env: ["DAYWALKER_API_KEY", "DAYWALKER_SERVICE_SLUG", "DAYWALKER_DOMAIN", "DAYWALKER_SIGNING_KEY"],
  };
}

/**
 * Connect a calling service to an API token.
 *
 * POST { domain, action?: "verify" | "connect" }
 *  - verify:  report which public keys are registered for the domain (database only, no outbound requests)
 *  - connect: same check, then add the domain to the token's allowed callers (unless an existing
 *             entry already covers it). Use `force: true` to add it before the keys are live.
 * Always returns the setup commands for the service.
 */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "tokens:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const token = await dataStore.getTokenById(id);
  if (!token || (auth.user.role !== "ADMIN" && token.userId !== auth.user.id)) {
    return NextResponse.json({ error: "Not Found", message: "Token not found" }, { status: 404 });
  }
  if (token.status !== "ACTIVE") {
    return NextResponse.json({ error: "Bad Request", message: `Cannot connect a ${token.status.toLowerCase()} token` }, { status: 400 });
  }

  // Each check makes an outbound HTTPS request
  const limit = await checkRateLimit(`token-connect:${auth.user.id}`, 20, 60);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too Many Requests", message: "Too many connection checks. Try again in a minute." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 60) } }
    );
  }

  const body = await request.json().catch(() => ({}));
  const { domain: rawDomain, action = "verify", force = false } = body as { domain?: unknown; action?: unknown; force?: unknown };
  const parsed = typeof rawDomain === "string" ? parseAllowlistEntry(rawDomain) : null;
  if (!parsed || parsed.kind !== "domain") {
    return NextResponse.json(
      { error: "Bad Request", message: "domain must be the calling service's hostname, e.g. sonalyze.daywalker.dev" },
      { status: 400 }
    );
  }
  if (action !== "verify" && action !== "connect") {
    return NextResponse.json({ error: "Bad Request", message: "action must be 'verify' or 'connect'" }, { status: 400 });
  }

  const domain = parsed.host;
  const services = await listTokenServices(token);
  const steps = setupSteps(domain, services.length > 0 ? services.map((s) => s.slug).join(",") : "<service-slug>");
  const keys = await listDomainKeys(tokenServiceIds(token), domain);

  const current = token.allowedOrigins ?? [];
  const coveredBy =
    current.length === 0
      ? "(empty allowlist: every caller is allowed)"
      : current.find((entry) => {
          const e = parseAllowlistEntry(entry);
          return (
            e.kind === "any" ||
            (e.kind === "domain" && e.host === domain) ||
            (e.kind === "wildcard" && domain.endsWith(`.${e.suffix}`))
          );
        }) ?? null;

  if (action === "verify") {
    return NextResponse.json({ success: true, domain, keys, allowlist: current, coveredBy, setup: steps });
  }

  if (!keys.ok && force !== true) {
    return NextResponse.json(
      {
        success: false,
        domain,
        keys,
        setup: steps,
        message: `${domain} has no registered signing key yet (${keys.error}). Run the setup command, then try again.`,
      },
      { status: 409 }
    );
  }

  let allowedOrigins = current;
  if (current.length > 0 && !coveredBy) {
    const next = normalizeAllowlist([...current, domain]);
    if (!next.ok) return NextResponse.json({ error: "Bad Request", message: next.message }, { status: 400 });
    const updated = await dataStore.updateToken(
      id,
      { allowedOrigins: next.entries },
      auth.user.role === "ADMIN" ? undefined : auth.user.id
    );
    allowedOrigins = updated?.allowedOrigins ?? next.entries;
  } else if (current.length === 0) {
    // Start the allowlist with this domain, so the token stops accepting every caller
    const updated = await dataStore.updateToken(id, { allowedOrigins: [domain] }, auth.user.role === "ADMIN" ? undefined : auth.user.id);
    allowedOrigins = updated?.allowedOrigins ?? [domain];
  }

  await recordAudit({
    action: "token.connect",
    targetType: "token",
    targetId: id,
    metadata: { domain, keysPublished: keys.ok, keyIds: keys.keyIds, allowedOrigins },
    auth: auth.auth,
    request,
  });

  return NextResponse.json({
    success: true,
    domain,
    keys,
    allowlist: allowedOrigins,
    added: allowedOrigins !== current,
    setup: steps,
    message: keys.ok
      ? `${domain} is connected: its signed requests will be accepted for this token.`
      : `${domain} was added, but isn't publishing a key yet. Signed requests will work once it does.`,
  });
}
