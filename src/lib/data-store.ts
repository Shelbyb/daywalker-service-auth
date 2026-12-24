import { prisma, prismaReadOnly } from "./prisma";
import { Prisma, Role, TokenStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { encryptData, decryptData } from "./encryption";
import { hashToken, legacyTokenHash } from "./token";
import { isMemoryFallbackEnabled } from "./env";
import { uniqueServiceHostSlug } from "./hosted-domains";
import {
  deriveServiceStatus,
  statusToFields,
  SERVICE_STATUS_ORDER,
  type ServiceStage,
  type ServiceStatus,
} from "./service-status";

export interface TierData {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price: number;
  billingFrequency: string; // e.g. "FREE" | "MONTHLY" | "YEARLY" | "ONE_TIME"
  rateLimitPerMinute: number;
  rateLimitPerHour: number;
  maxTokensPerUser: number;
  isDefault: boolean;
  isActive: boolean;
  isArchived: boolean;
  deletedAt?: Date | null;
  status?: "ACTIVE" | "INACTIVE" | "ARCHIVED";
  createdAt: Date;
  updatedAt: Date;
  services?: ServiceData[];
  _count?: {
    users?: number;
    services?: number;
  };
}

export interface ServiceData {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  /** The application this service belongs to, when it's linked; unset in the in-memory fallback */
  applicationId?: string | null;
  rateLimitPerMinute: number;
  rateLimitPerHour: number;
  maxTokensPerUser: number;
  isExclusiveTier: boolean;
  stage?: ServiceStage;
  isActive: boolean;
  isArchived: boolean;
  deletedAt?: Date | null;
  status?: ServiceStatus;
  serviceSecret?: string | null;
  revokedAt?: Date | null;
  revokedReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
  tiers?: TierData[];
}

export interface UserData {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  tierId?: string | null;
  tier?: TierData | null;
  emailVerifiedAt?: Date | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt?: Date;
  _count?: {
    entitlements?: number;
    apiTokens?: number;
  };
}

export interface EntitlementData {
  id: string;
  userId: string;
  serviceId: string;
  deletedAt?: Date | null;
  grantedAt: Date;
  service?: ServiceData;
  user?: {
    id: string;
    email: string;
    name: string | null;
    role: Role;
  };
}

export interface ApiTokenData {
  id: string;
  name: string;
  keyPrefix: string;
  tokenHash: string;
  userId: string;
  /** The token's primary service (the one it was issued for). */
  serviceId: string;
  allowedOrigins: string[];
  status: TokenStatus;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  service?: ServiceData;
  /** Further services this same token covers, so one set of credentials serves several services. */
  additionalServices?: { serviceId: string; service?: ServiceData }[];
  user?: {
    id: string;
    email: string;
    name: string | null;
    role: Role;
    tier?: TierData | null;
  };
}

export interface UsageLogData {
  id: string;
  tokenId: string;
  serviceId: string;
  statusCode: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  origin: string | null;
  referer: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  timestamp: Date;
  apiToken?: {
    id: string;
    name: string;
    keyPrefix: string;
    userId: string;
    allowedOrigins?: string[];
    user?: {
      id: string;
      email: string;
      name: string | null;
    };
  };
  service?: {
    id: string;
    name: string;
    slug: string;
  };
}

export interface ClientCredentialData {
  id: string;
  clientId: string;
  clientSecretHash: string;
  secretPrefix: string;
  name: string;
  description: string | null;
  scopes: string[];
  allowedOrigins: string[];
  status: TokenStatus;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  _count?: {
    usageLogs?: number;
  };
}

export interface ClientCredentialUsageLogData {
  id: string;
  credentialId: string;
  endpoint: string;
  method: string;
  statusCode: number;
  origin: string | null;
  referer: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  latencyMs: number;
  timestamp: Date;
  credential?: {
    id: string;
    clientId: string;
    name: string;
  };
}

/** Extra service ids for a token: de-duplicated and never repeating the primary service. */
function uniqueExtraServiceIds(primaryServiceId: string, ids?: string[] | null): string[] {
  return Array.from(new Set((ids ?? []).filter((id) => typeof id === "string" && id && id !== primaryServiceId)));
}

// In-Memory Seed Storage for fallback
let initializedMemory = false;
const memoryTiers = new Map<string, TierData>();
const memoryServices = new Map<string, ServiceData>();
const memoryUsers = new Map<string, { id: string; email: string; name: string | null; passwordHash: string; role: Role; tierId?: string | null; deletedAt?: Date | null; createdAt: Date }>();
const memoryEntitlements = new Map<string, EntitlementData>();
const memoryTokens = new Map<string, ApiTokenData>();
const memoryRevokedDomains = new Map<string, { reason?: string | null; revokedAt: Date; revokedBy?: string | null }>();

function hydrateMemoryToken(t: ApiTokenData): ApiTokenData {
  return {
    ...t,
    service: memoryServices.get(t.serviceId),
    additionalServices: (t.additionalServices ?? []).map((a) => ({ serviceId: a.serviceId, service: memoryServices.get(a.serviceId) })),
  };
}
const memoryLogs: UsageLogData[] = [];
const memoryClientCredentials = new Map<string, ClientCredentialData>();
const memoryCredentialLogs: ClientCredentialUsageLogData[] = [];
const memorySettings = new Map<string, { value: string; isEncrypted: boolean; description?: string | null }>();
// Map of tierId -> Set of serviceIds
const memoryTierServices = new Map<string, Set<string>>();

function hashSha256(str: string): string {
  return crypto.createHash("sha256").update(str).digest("hex");
}

/** Normalize a service row's flags and attach its derived status. */
function withServiceStatus<T extends Omit<ServiceData, "status">>(s: T): T & ServiceData {
  const normalized = {
    ...s,
    isActive: s.isActive ?? true,
    isArchived: s.isArchived ?? false,
    stage: (s.stage ?? "LIVE") as ServiceStage,
    serviceSecret: (s as any).serviceSecret ?? null,
    revokedAt: (s as any).revokedAt ?? null,
    revokedReason: (s as any).revokedReason ?? null,
  };
  return { ...normalized, status: deriveServiceStatus(normalized) };
}

function memoryTiersForService(serviceId: string): TierData[] {
  const associatedTiers: TierData[] = [];
  for (const [tId, sIds] of memoryTierServices.entries()) {
    if (sIds.has(serviceId) && memoryTiers.has(tId)) {
      const t = memoryTiers.get(tId)!;
      if (!t.deletedAt) associatedTiers.push(t);
    }
  }
  return associatedTiers;
}

async function initMemoryDefaults() {
  if (!isMemoryFallbackEnabled()) {
    // Reached only after a Prisma call failed; propagate instead of serving demo data.
    throw new Error("[DataStore] Database unavailable and in-memory fallback is disabled in production");
  }
  if (initializedMemory) return;
  initializedMemory = true;

  // Default Settings (Stripe)
  memorySettings.set("stripe_publishable_key", {
    value: "pk_test_51MockStripePublishableKeyDaywalkerService2026",
    isEncrypted: false,
    description: "Stripe Publishable API Key used by web client checkout",
  });
  memorySettings.set("stripe_secret_key", {
    value: "sk_test_" + "mock_dev_only_stripe_secret_key",
    isEncrypted: true,
    description: "Stripe Restricted Secret Key for backend checkout sessions",
  });
  memorySettings.set("stripe_webhook_secret", {
    value: "whsec_mock_stripe_webhook_signing_secret_2026",
    isEncrypted: true,
    description: "Stripe Webhook Signing Secret for payload verification",
  });
  memorySettings.set("stripe_currency", {
    value: "usd",
    isEncrypted: false,
    description: "Default checkout billing currency (usd, eur, gbp, cad, etc.)",
  });
  memorySettings.set("stripe_test_mode", {
    value: "true",
    isEncrypted: false,
    description: "Enable Stripe Test Mode simulation",
  });

  // Default Tiers
  const freeTier: TierData = {
    id: "tier_free",
    name: "Free Tier",
    slug: "free",
    description: "Default free access tier for testing and personal development.",
    price: 0,
    billingFrequency: "FREE",
    rateLimitPerMinute: 60,
    rateLimitPerHour: 1000,
    maxTokensPerUser: 5,
    isDefault: true,
    isActive: true,
    isArchived: false,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const premiumTier: TierData = {
    id: "tier_premium",
    name: "Premium Tier",
    slug: "premium",
    description: "Higher throughput and expanded key limits for production applications.",
    price: 29.0,
    billingFrequency: "MONTHLY",
    rateLimitPerMinute: 300,
    rateLimitPerHour: 6000,
    maxTokensPerUser: 15,
    isDefault: false,
    isActive: true,
    isArchived: false,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const turboTier: TierData = {
    id: "tier_turbo",
    name: "Turbo User",
    slug: "turbo-user",
    description: "Ultra-fast burst rate limits and exclusive access to high-compute microservices.",
    price: 99.0,
    billingFrequency: "MONTHLY",
    rateLimitPerMinute: 1200,
    rateLimitPerHour: 25000,
    maxTokensPerUser: 50,
    isDefault: false,
    isActive: true,
    isArchived: false,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  memoryTiers.set(freeTier.id, freeTier);
  memoryTiers.set(premiumTier.id, premiumTier);
  memoryTiers.set(turboTier.id, turboTier);

  // Default Services
  const defaultServices: ServiceData[] = [
    {
      id: "srv_geo_1",
      name: "Fast Geo IP API",
      slug: "fast-geo-ip",
      description: "Ultra-fast IP geolocation, ISP detection, and ASN intelligence provider.",
      rateLimitPerMinute: 120,
      rateLimitPerHour: 3000,
      maxTokensPerUser: 5,
      isExclusiveTier: false,
      isActive: true,
      isArchived: false,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "srv_font_2",
      name: "Premium Font CDN",
      slug: "premium-font-cdn",
      description: "High-speed custom typography optimization and dynamic font subsetting.",
      rateLimitPerMinute: 300,
      rateLimitPerHour: 6000,
      maxTokensPerUser: 10,
      isExclusiveTier: false,
      isActive: true,
      isArchived: false,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "srv_pdf_3",
      name: "PDF Generation Utility",
      slug: "pdf-generator",
      description: "Serverless high-fidelity HTML-to-PDF invoice and document rendering engine.",
      rateLimitPerMinute: 30,
      rateLimitPerHour: 600,
      maxTokensPerUser: 5,
      isExclusiveTier: false,
      isActive: true,
      isArchived: false,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "srv_shield_4",
      name: "Scraper Shield Gateway",
      slug: "scraper-shield",
      description: "Anti-bot proxy and scraping defense gateway (Exclusive to Turbo Tier).",
      rateLimitPerMinute: 60,
      rateLimitPerHour: 1200,
      maxTokensPerUser: 25,
      isExclusiveTier: true,
      isActive: true,
      isArchived: false,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  for (const s of defaultServices) {
    memoryServices.set(s.id, s);
  }

  // Tier-Service associations
  memoryTierServices.set(freeTier.id, new Set(["srv_geo_1", "srv_font_2", "srv_pdf_3"]));
  memoryTierServices.set(premiumTier.id, new Set(["srv_geo_1", "srv_font_2", "srv_pdf_3"]));
  memoryTierServices.set(turboTier.id, new Set(["srv_geo_1", "srv_font_2", "srv_pdf_3", "srv_shield_4"]));

  const adminHash = await bcrypt.hash("AdminPassword123!", 10);
  const userHash = await bcrypt.hash("UserPassword123!", 10);

  memoryUsers.set("usr_admin", {
    id: "usr_admin",
    email: "admin@platform.local",
    name: "Platform Administrator",
    passwordHash: adminHash,
    role: Role.ADMIN,
    tierId: turboTier.id,
    createdAt: new Date(),
  });

  memoryUsers.set("usr_dev", {
    id: "usr_dev",
    email: "developer@company.com",
    name: "Alex Developer",
    passwordHash: userHash,
    role: Role.USER,
    tierId: freeTier.id,
    createdAt: new Date(),
  });

  memoryUsers.set("usr_partner", {
    id: "usr_partner",
    email: "client@partner.org",
    name: "Sarah Partner",
    passwordHash: userHash,
    role: Role.USER,
    tierId: premiumTier.id,
    createdAt: new Date(),
  });

  // Entitlements
  memoryEntitlements.set("ent_1", {
    id: "ent_1",
    userId: "usr_dev",
    serviceId: "srv_geo_1",
    grantedAt: new Date(),
  });
  memoryEntitlements.set("ent_2", {
    id: "ent_2",
    userId: "usr_dev",
    serviceId: "srv_pdf_3",
    grantedAt: new Date(),
  });
  memoryEntitlements.set("ent_3", {
    id: "ent_3",
    userId: "usr_partner",
    serviceId: "srv_font_2",
    grantedAt: new Date(),
  });

  // Pre-seeded Tokens
  const demoToken1 = "srv_live_demo111111111111111111111111111111111111111111111111111111111111";
  memoryTokens.set("tok_1", {
    id: "tok_1",
    name: "Production Geo Backend",
    keyPrefix: `${demoToken1.substring(0, 15)}...`,
    tokenHash: hashSha256(demoToken1),
    userId: "usr_dev",
    serviceId: "srv_geo_1",
    allowedOrigins: [],
    status: TokenStatus.ACTIVE,
    expiresAt: null,
    lastUsedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const demoToken2 = "srv_live_demo222222222222222222222222222222222222222222222222222222222222";
  memoryTokens.set("tok_2", {
    id: "tok_2",
    name: "Staging PDF Invoicer",
    keyPrefix: `${demoToken2.substring(0, 15)}...`,
    tokenHash: hashSha256(demoToken2),
    userId: "usr_dev",
    serviceId: "srv_pdf_3",
    allowedOrigins: ["http://localhost:3000", "https://staging.company.com"],
    status: TokenStatus.ACTIVE,
    expiresAt: null,
    lastUsedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  // Client Credentials
  const masterSecret = "sec_live_adminmastersecret20260929";
  const defaultAdminCred: ClientCredentialData = {
    id: "cred_admin_master",
    clientId: "client_live_adminmaster",
    clientSecretHash: hashSha256(masterSecret),
    secretPrefix: "sec_live_adminm...",
    name: "Master Admin API Client",
    description: "Default full-access administrative client credentials with wildcard permissions.",
    scopes: ["*"],
    allowedOrigins: [],
    status: TokenStatus.ACTIVE,
    expiresAt: null,
    lastUsedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const partnerSecret = "sec_live_partnerintegrationsecret";
  const partnerCred: ClientCredentialData = {
    id: "cred_partner_services",
    clientId: "client_live_partnersdk",
    clientSecretHash: hashSha256(partnerSecret),
    secretPrefix: "sec_live_partne...",
    name: "Partner Microservices Integration",
    description: "Scoped credentials for automated font cdn and geo verification services.",
    scopes: ["services:read", "tokens:validate", "analytics:read"],
    allowedOrigins: ["https://partner.org", "https://*.partner.org"],
    status: TokenStatus.ACTIVE,
    expiresAt: null,
    lastUsedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  memoryClientCredentials.set(defaultAdminCred.id, defaultAdminCred);
  memoryClientCredentials.set(partnerCred.id, partnerCred);

  // Seed sample logs
  const now = Date.now();
  const sampleOrigins = [
    "https://dashboard.daywalker.dev",
    "https://partner.org",
    "https://api.myapp.com",
    "http://localhost:3000",
    "https://cdn.partner.org",
  ];

  for (let i = 0; i < 20; i++) {
    memoryLogs.push({
      id: `log_${i}`,
      tokenId: "tok_1",
      serviceId: "srv_geo_1",
      statusCode: i % 10 === 0 ? 429 : 200,
      origin: sampleOrigins[i % sampleOrigins.length],
      referer: sampleOrigins[i % sampleOrigins.length] + "/docs",
      ipAddress: `192.168.1.${10 + (i % 5)}`,
      userAgent: "Mozilla/5.0 (Node.js SDK)",
      timestamp: new Date(now - i * 15 * 60 * 1000),
    });
  }

  for (let i = 0; i < 15; i++) {
    memoryCredentialLogs.push({
      id: `cred_log_${i}`,
      credentialId: i % 2 === 0 ? defaultAdminCred.id : partnerCred.id,
      endpoint: i % 3 === 0 ? "/api/v1/services" : i % 3 === 1 ? "/api/v1/tokens/validate" : "/api/v1/admin/analytics/overview",
      method: "GET",
      statusCode: 200,
      origin: sampleOrigins[i % sampleOrigins.length],
      referer: null,
      ipAddress: `10.0.0.${20 + (i % 4)}`,
      userAgent: "Daywalker-Client-SDK/1.0",
      latencyMs: 12 + (i % 8) * 3,
      timestamp: new Date(now - i * 30 * 60 * 1000),
    });
  }
}

// Ensure memory defaults are prepared (development/test only)
if (isMemoryFallbackEnabled()) {
  initMemoryDefaults();
}

export const dataStore = {
  // SYSTEM SETTINGS
  async getSetting(key: string): Promise<string | null> {
    try {
      const setting = await prismaReadOnly.systemSetting.findUnique({
        where: { key },
      });
      if (setting) {
        if (setting.isEncrypted) {
          try {
            return decryptData(setting.value);
          } catch {
            return setting.value;
          }
        }
        return setting.value;
      }
      // Database reachable but nothing found: don't fall back to in-memory data
      return null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const mem = memorySettings.get(key);
    if (!mem) return null;
    return mem.value;
  },

  async setSetting(
    key: string,
    value: string,
    options?: { isEncrypted?: boolean; description?: string }
  ): Promise<void> {
    const isEnc = options?.isEncrypted ?? (key.includes("secret") || key.includes("key"));
    const storedValue = isEnc ? encryptData(value) : value;

    try {
      await prisma.systemSetting.upsert({
        where: { key },
        update: {
          value: storedValue,
          isEncrypted: isEnc,
          description: options?.description,
        },
        create: {
          key,
          value: storedValue,
          isEncrypted: isEnc,
          description: options?.description,
        },
      });
      return;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    memorySettings.set(key, {
      value,
      isEncrypted: isEnc,
      description: options?.description,
    });
  },

  async deleteSetting(key: string): Promise<void> {
    try {
      await prisma.systemSetting.deleteMany({ where: { key } });
      return;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    memorySettings.delete(key);
  },

  async getAllSettings(): Promise<
    Record<string, { value: string; isEncrypted: boolean; description?: string | null }>
  > {
    try {
      const all = await prismaReadOnly.systemSetting.findMany();
      if (all.length > 0) {
        const result: Record<
          string,
          { value: string; isEncrypted: boolean; description?: string | null }
        > = {};
        for (const s of all) {
          let val = s.value;
          if (s.isEncrypted) {
            try {
              val = decryptData(s.value);
            } catch {
              val = s.value;
            }
          }
          result[s.key] = {
            value: val,
            isEncrypted: s.isEncrypted,
            description: s.description,
          };
        }
        return result;
      }
      // Database reachable but nothing found: don't fall back to in-memory data
      return {};
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const result: Record<
      string,
      { value: string; isEncrypted: boolean; description?: string | null }
    > = {};
    for (const [k, v] of memorySettings.entries()) {
      result[k] = { ...v };
    }
    return result;
  },

  // TIERS
  async listTiers(options?: {
    includeArchived?: boolean;
    status?: "ALL" | "ACTIVE" | "INACTIVE" | "ARCHIVED";
    sortBy?: "price" | "name" | "status" | "createdAt";
    sortOrder?: "asc" | "desc";
  }): Promise<TierData[]> {
    const includeArchived = options?.includeArchived ?? (options?.status === "ARCHIVED" || options?.status === "ALL");
    const statusFilter = options?.status;
    const sortBy = options?.sortBy || "price";
    const sortOrder = options?.sortOrder || "asc";

    try {
      const where: any = { deletedAt: null };
      if (statusFilter === "ACTIVE") {
        where.isActive = true;
        where.isArchived = false;
      } else if (statusFilter === "INACTIVE") {
        where.isActive = false;
        where.isArchived = false;
      } else if (statusFilter === "ARCHIVED") {
        where.isArchived = true;
      } else if (!includeArchived) {
        where.isArchived = false;
      }

      const orderBy: any = {};
      if (sortBy === "price" || sortBy === "name" || sortBy === "createdAt") {
        orderBy[sortBy] = sortOrder;
      }

      const tiers = await prismaReadOnly.tier.findMany({
        where,
        include: {
          services: { where: { deletedAt: null } },
          _count: {
            select: { users: { where: { deletedAt: null } }, services: { where: { deletedAt: null } } },
          },
        },
        orderBy: Object.keys(orderBy).length > 0 ? orderBy : { price: "asc" },
      });

      const mapped = (tiers as any[]).map((t) => ({
        ...t,
        isActive: t.isActive ?? true,
        isArchived: t.isArchived ?? false,
        status: t.isArchived ? "ARCHIVED" : t.isActive ? "ACTIVE" : "INACTIVE",
      })) as TierData[];

      if (sortBy === "status") {
        mapped.sort((a, b) => {
          const order: Record<string, number> = { ACTIVE: 1, INACTIVE: 2, ARCHIVED: 3 };
          const valA = order[a.status || "ACTIVE"] || 1;
          const valB = order[b.status || "ACTIVE"] || 1;
          return sortOrder === "desc" ? valB - valA : valA - valB;
        });
      }

      return mapped;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    let tiers = Array.from(memoryTiers.values()).filter((t) => !t.deletedAt);
    if (statusFilter === "ACTIVE") {
      tiers = tiers.filter((t) => t.isActive && !t.isArchived);
    } else if (statusFilter === "INACTIVE") {
      tiers = tiers.filter((t) => !t.isActive && !t.isArchived);
    } else if (statusFilter === "ARCHIVED") {
      tiers = tiers.filter((t) => t.isArchived);
    } else if (!includeArchived) {
      tiers = tiers.filter((t) => !t.isArchived);
    }

    const mapped = tiers.map((t) => {
      const sIds = memoryTierServices.get(t.id) || new Set<string>();
      const includedServices = Array.from(sIds)
        .map((id) => memoryServices.get(id)!)
        .filter((s) => s && !s.deletedAt);
      const userCount = Array.from(memoryUsers.values()).filter((u) => u.tierId === t.id && !u.deletedAt).length;
      return {
        ...t,
        isActive: t.isActive ?? true,
        isArchived: t.isArchived ?? false,
        status: t.isArchived ? "ARCHIVED" : t.isActive ? "ACTIVE" : ("INACTIVE" as const),
        services: includedServices,
        _count: {
          users: userCount,
          services: includedServices.length,
        },
      };
    });

    if (sortBy === "price") {
      mapped.sort((a, b) => (sortOrder === "desc" ? b.price - a.price : a.price - b.price));
    } else if (sortBy === "name") {
      mapped.sort((a, b) => (sortOrder === "desc" ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name)));
    } else if (sortBy === "status") {
      mapped.sort((a, b) => {
        const order: Record<string, number> = { ACTIVE: 1, INACTIVE: 2, ARCHIVED: 3 };
        const valA = order[a.status || "ACTIVE"] || 1;
        const valB = order[b.status || "ACTIVE"] || 1;
        return sortOrder === "desc" ? valB - valA : valA - valB;
      });
    }

    return mapped as TierData[];
  },

  async getTierById(id: string): Promise<TierData | null> {
    try {
      const tier = await prismaReadOnly.tier.findFirst({
        where: { id, deletedAt: null },
        include: {
          services: { where: { deletedAt: null } },
          _count: {
            select: { users: { where: { deletedAt: null } }, services: { where: { deletedAt: null } } },
          },
        },
      });
      if (tier) {
        return {
          ...tier,
          isActive: (tier as any).isActive ?? true,
          isArchived: (tier as any).isArchived ?? false,
          status: (tier as any).isArchived ? "ARCHIVED" : (tier as any).isActive ? "ACTIVE" : "INACTIVE",
        } as TierData;
      }
      // Database reachable but nothing found: don't fall back to in-memory data
      return null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const tier = memoryTiers.get(id);
    if (!tier || tier.deletedAt) return null;
    const sIds = memoryTierServices.get(tier.id) || new Set<string>();
    const includedServices = Array.from(sIds)
      .map((sId) => memoryServices.get(sId)!)
      .filter((s) => s && !s.deletedAt);
    return {
      ...tier,
      isActive: tier.isActive ?? true,
      isArchived: tier.isArchived ?? false,
      status: tier.isArchived ? "ARCHIVED" : tier.isActive ? "ACTIVE" : "INACTIVE",
      services: includedServices,
      _count: {
        users: Array.from(memoryUsers.values()).filter((u) => u.tierId === tier.id && !u.deletedAt).length,
        services: includedServices.length,
      },
    };
  },

  async getTierBySlug(slug: string): Promise<TierData | null> {
    try {
      const tier = await prismaReadOnly.tier.findFirst({
        where: { slug, deletedAt: null },
        include: { services: { where: { deletedAt: null } } },
      });
      if (tier) {
        return {
          ...tier,
          isActive: (tier as any).isActive ?? true,
          isArchived: (tier as any).isArchived ?? false,
          status: (tier as any).isArchived ? "ARCHIVED" : (tier as any).isActive ? "ACTIVE" : "INACTIVE",
        } as TierData;
      }
      // Database reachable but nothing found: don't fall back to in-memory data
      return null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    for (const t of memoryTiers.values()) {
      if (t.slug === slug && !t.deletedAt) {
        const sIds = memoryTierServices.get(t.id) || new Set<string>();
        const includedServices = Array.from(sIds)
          .map((sId) => memoryServices.get(sId)!)
          .filter((s) => s && !s.deletedAt);
        return {
          ...t,
          isActive: t.isActive ?? true,
          isArchived: t.isArchived ?? false,
          status: t.isArchived ? "ARCHIVED" : t.isActive ? "ACTIVE" : "INACTIVE",
          services: includedServices,
        };
      }
    }
    return null;
  },

  async getDefaultTier(): Promise<TierData | null> {
    try {
      const defaultTier = await prismaReadOnly.tier.findFirst({
        where: { isDefault: true, isActive: true, isArchived: false, deletedAt: null },
        include: { services: { where: { deletedAt: null } } },
      });
      if (defaultTier) {
        return {
          ...defaultTier,
          isActive: true,
          isArchived: false,
          status: "ACTIVE",
        } as TierData;
      }
      // Database reachable but nothing found: don't fall back to in-memory data
      return null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    for (const t of memoryTiers.values()) {
      if (t.isDefault && t.isActive && !t.isArchived && !t.deletedAt) {
        const sIds = memoryTierServices.get(t.id) || new Set<string>();
        return {
          ...t,
          isActive: true,
          isArchived: false,
          status: "ACTIVE",
          services: Array.from(sIds)
            .map((sId) => memoryServices.get(sId)!)
            .filter((s) => s && !s.deletedAt),
        };
      }
    }
    return Array.from(memoryTiers.values()).find((t) => t.isActive && !t.isArchived && !t.deletedAt) || null;
  },

  async createTier(data: {
    name: string;
    slug: string;
    description?: string | null;
    price?: number;
    billingFrequency?: string;
    rateLimitPerMinute?: number;
    rateLimitPerHour?: number;
    maxTokensPerUser?: number;
    isDefault?: boolean;
    isActive?: boolean;
    isArchived?: boolean;
    status?: "ACTIVE" | "INACTIVE" | "ARCHIVED";
    serviceIds?: string[];
  }): Promise<TierData> {
    // Validate that deactivated services cannot be added to a new tier
    if (data.serviceIds && data.serviceIds.length > 0) {
      for (const sid of data.serviceIds) {
        const svc = await this.getServiceById(sid);
        if (svc && (!svc.isActive || svc.isArchived)) {
          throw new Error(`Deactivated service '${svc.name}' cannot be added to a new tier.`);
        }
      }
    }

    let isActive = data.isActive ?? true;
    let isArchived = data.isArchived ?? false;
    if (data.status === "ARCHIVED") {
      isArchived = true;
      isActive = false;
    } else if (data.status === "INACTIVE") {
      isActive = false;
      isArchived = false;
    } else if (data.status === "ACTIVE") {
      isActive = true;
      isArchived = false;
    }

    try {
      const created = await prisma.tier.create({
        data: {
          name: data.name,
          slug: data.slug,
          description: data.description,
          price: data.price ?? 0,
          billingFrequency: data.billingFrequency || "FREE",
          rateLimitPerMinute: data.rateLimitPerMinute ?? 60,
          rateLimitPerHour: data.rateLimitPerHour ?? 1000,
          maxTokensPerUser: data.maxTokensPerUser ?? 5,
          isDefault: data.isDefault ?? false,
          isActive,
          isArchived,
          services:
            data.serviceIds && data.serviceIds.length > 0
              ? { connect: data.serviceIds.map((id) => ({ id })) }
              : undefined,
        },
        include: { services: true },
      });
      return {
        ...created,
        isActive,
        isArchived,
        status: isArchived ? "ARCHIVED" : isActive ? "ACTIVE" : "INACTIVE",
      } as TierData;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const id = `tier_${Date.now()}`;
    const newTier: TierData = {
      id,
      name: data.name,
      slug: data.slug,
      description: data.description || null,
      price: data.price ?? 0,
      billingFrequency: data.billingFrequency || "FREE",
      rateLimitPerMinute: data.rateLimitPerMinute ?? 60,
      rateLimitPerHour: data.rateLimitPerHour ?? 1000,
      maxTokensPerUser: data.maxTokensPerUser ?? 5,
      isDefault: data.isDefault ?? false,
      isActive,
      isArchived,
      deletedAt: null,
      status: isArchived ? "ARCHIVED" : isActive ? "ACTIVE" : "INACTIVE",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    memoryTiers.set(id, newTier);
    if (data.serviceIds) {
      memoryTierServices.set(id, new Set(data.serviceIds));
    }
    return {
      ...newTier,
      services: (data.serviceIds || [])
        .map((sId) => memoryServices.get(sId)!)
        .filter((s) => s && !s.deletedAt),
    };
  },

  async updateTier(
    id: string,
    data: Partial<{
      name: string;
      slug: string;
      description: string | null;
      price: number;
      billingFrequency: string;
      rateLimitPerMinute: number;
      rateLimitPerHour: number;
      maxTokensPerUser: number;
      isDefault: boolean;
      isActive: boolean;
      isArchived: boolean;
      status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
      serviceIds: string[];
    }>
  ): Promise<TierData | null> {
    const existing = await this.getTierById(id);
    if (!existing) return null;

    // Validate service additions
    if (data.serviceIds !== undefined) {
      const existingServiceIds = new Set((existing.services || []).map((s) => s.id));
      for (const sid of data.serviceIds) {
        if (!existingServiceIds.has(sid)) {
          const svc = await this.getServiceById(sid);
          if (svc && (!svc.isActive || svc.isArchived)) {
            throw new Error(`Deactivated service '${svc.name}' cannot be added to tier.`);
          }
        }
      }
    }

    let isActive = data.isActive !== undefined ? data.isActive : existing.isActive;
    let isArchived = data.isArchived !== undefined ? data.isArchived : existing.isArchived;

    if (data.status === "ARCHIVED") {
      isArchived = true;
      isActive = false;
    } else if (data.status === "INACTIVE") {
      isActive = false;
      isArchived = false;
    } else if (data.status === "ACTIVE") {
      isActive = true;
      isArchived = false;
    }

    try {
      const { serviceIds, status, ...tierFields } = data;
      const updated = await prisma.tier.update({
        where: { id },
        data: {
          ...tierFields,
          isActive,
          isArchived,
          services:
            serviceIds !== undefined
              ? { set: serviceIds.map((sId) => ({ id: sId })) }
              : undefined,
        },
        include: { services: true },
      });
      return {
        ...updated,
        isActive,
        isArchived,
        status: isArchived ? "ARCHIVED" : isActive ? "ACTIVE" : "INACTIVE",
      } as TierData;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const mem = memoryTiers.get(id);
    if (!mem) return null;
    const { serviceIds, status, ...tierFields } = data;
    const updated: TierData = {
      ...mem,
      ...tierFields,
      isActive,
      isArchived,
      status: isArchived ? "ARCHIVED" : isActive ? "ACTIVE" : ("INACTIVE" as const),
      updatedAt: new Date(),
    };
    memoryTiers.set(id, updated);
    if (serviceIds !== undefined) {
      memoryTierServices.set(id, new Set(serviceIds));
    }
    const currentServices = Array.from(memoryTierServices.get(id) || [])
      .map((sId) => memoryServices.get(sId)!)
      .filter((s) => s && !s.deletedAt);
    return { ...updated, services: currentServices };
  },

  async deleteTier(id: string): Promise<boolean> {
    try {
      await prisma.tier.update({
        where: { id },
        data: { deletedAt: new Date(), isArchived: true, isActive: false },
      });
      return true;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const t = memoryTiers.get(id);
    if (t) {
      t.deletedAt = new Date();
      t.isArchived = true;
      t.isActive = false;
      return true;
    }
    return false;
  },

  async bulkUpdateServicesForTier(tierId: string, serviceIds: string[]): Promise<boolean> {
    try {
      await prisma.tier.update({
        where: { id: tierId },
        data: {
          services: {
            set: serviceIds.map((id) => ({ id })),
          },
        },
      });
      return true;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    memoryTierServices.set(tierId, new Set(serviceIds));
    return true;
  },

  async bulkUpdateTiersForServices(serviceIds: string[], tierId: string, action: "add" | "set" | "remove" = "add"): Promise<boolean> {
    try {
      for (const serviceId of serviceIds) {
        if (action === "add") {
          await prisma.service.update({
            where: { id: serviceId },
            data: { tiers: { connect: { id: tierId } } },
          });
        } else if (action === "remove") {
          await prisma.service.update({
            where: { id: serviceId },
            data: { tiers: { disconnect: { id: tierId } } },
          });
        } else if (action === "set") {
          await prisma.service.update({
            where: { id: serviceId },
            data: { tiers: { set: [{ id: tierId }] } },
          });
        }
      }
      return true;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const tierSet = memoryTierServices.get(tierId) || new Set<string>();
    for (const sid of serviceIds) {
      if (action === "add" || action === "set") {
        tierSet.add(sid);
      } else if (action === "remove") {
        tierSet.delete(sid);
      }
    }
    memoryTierServices.set(tierId, tierSet);
    return true;
  },

  // SERVICES
  async listServices(options?: {
    includeArchived?: boolean;
    status?: "ALL" | ServiceStatus;
    /** Restrict to LIVE services (what non-admins are allowed to see). */
    liveOnly?: boolean;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  }): Promise<ServiceData[]> {
    const includeArchived = options?.includeArchived ?? (options?.status === "ARCHIVED" || options?.status === "ALL");
    const statusFilter = options?.status;
    const sortOrder = options?.sortOrder || "desc";

    const sortServices = (list: ServiceData[]) => {
      if (options?.sortBy === "name") {
        list.sort((a, b) =>
          sortOrder === "desc" ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name)
        );
      } else if (options?.sortBy === "status") {
        list.sort((a, b) => {
          const valA = SERVICE_STATUS_ORDER[a.status || "ACTIVE"] || 1;
          const valB = SERVICE_STATUS_ORDER[b.status || "ACTIVE"] || 1;
          return sortOrder === "desc" ? valB - valA : valA - valB;
        });
      }
      return list;
    };

    try {
      const where: any = { deletedAt: null };
      if (statusFilter === "ACTIVE") {
        where.isActive = true;
        where.isArchived = false;
        where.stage = "LIVE";
      } else if (statusFilter === "INACTIVE") {
        where.isActive = false;
        where.isArchived = false;
        where.stage = "LIVE";
      } else if (statusFilter === "DRAFT" || statusFilter === "TESTING") {
        where.isArchived = false;
        where.stage = statusFilter;
      } else if (statusFilter === "ARCHIVED") {
        where.isArchived = true;
      } else if (!includeArchived) {
        where.isArchived = false;
      }
      if (options?.liveOnly) {
        where.stage = "LIVE";
      }

      const services = await prismaReadOnly.service.findMany({
        where,
        include: { tiers: { where: { deletedAt: null } } },
        orderBy: { createdAt: sortOrder },
      });

      return sortServices((services as any[]).map((s) => withServiceStatus(s)));
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    let services = Array.from(memoryServices.values())
      .filter((s) => !s.deletedAt)
      .map((s) => withServiceStatus(s));
    if (statusFilter && statusFilter !== "ALL") {
      services = services.filter((s) => s.status === statusFilter);
    } else if (!includeArchived) {
      services = services.filter((s) => !s.isArchived);
    }
    if (options?.liveOnly) {
      services = services.filter((s) => s.stage === "LIVE");
    }

    return sortServices(services.map((s) => ({ ...s, tiers: memoryTiersForService(s.id) })));
  },

  async getServiceById(id: string): Promise<ServiceData | null> {
    try {
      const service = await prismaReadOnly.service.findFirst({
        where: { id, deletedAt: null },
        include: { tiers: { where: { deletedAt: null } } },
      });
      // Database reachable but nothing found: don't fall back to in-memory data
      return service ? withServiceStatus(service as any) : null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const s = memoryServices.get(id);
    if (!s || s.deletedAt) return null;
    return { ...withServiceStatus(s), tiers: memoryTiersForService(s.id) };
  },

  async getServiceBySlug(slug: string): Promise<ServiceData | null> {
    try {
      const service = await prismaReadOnly.service.findFirst({
        where: { slug, deletedAt: null },
        include: { tiers: { where: { deletedAt: null } } },
      });
      // Database reachable but nothing found: don't fall back to in-memory data
      return service ? withServiceStatus(service as any) : null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    for (const s of memoryServices.values()) {
      if (s.slug === slug && !s.deletedAt) {
        return { ...withServiceStatus(s), tiers: memoryTiersForService(s.id) };
      }
    }
    return null;
  },

  async createService(data: {
    name: string;
    slug: string;
    description?: string | null;
    rateLimitPerMinute?: number;
    rateLimitPerHour?: number;
    maxTokensPerUser?: number;
    isExclusiveTier?: boolean;
    isActive?: boolean;
    isArchived?: boolean;
    status?: ServiceStatus;
    tierIds?: string[];
  }): Promise<ServiceData> {
    const fields = data.status
      ? statusToFields(data.status)
      : { isActive: data.isActive ?? true, isArchived: data.isArchived ?? false, stage: "LIVE" as ServiceStage };

    try {
      const created = await prisma.service.create({
        data: {
          name: data.name,
          slug: data.slug,
          hostedSlug: await uniqueServiceHostSlug(data.slug),
          description: data.description,
          rateLimitPerMinute: data.rateLimitPerMinute ?? 60,
          rateLimitPerHour: data.rateLimitPerHour ?? 1000,
          maxTokensPerUser: data.maxTokensPerUser ?? 5,
          isExclusiveTier: data.isExclusiveTier ?? false,
          ...fields,
          tiers:
            data.tierIds && data.tierIds.length > 0
              ? { connect: data.tierIds.map((id) => ({ id })) }
              : undefined,
        },
        include: { tiers: true },
      });
      return withServiceStatus(created as any);
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const id = `srv_${Date.now()}`;
    const newService: ServiceData = withServiceStatus({
      id,
      name: data.name,
      slug: data.slug,
      description: data.description || null,
      rateLimitPerMinute: data.rateLimitPerMinute ?? 60,
      rateLimitPerHour: data.rateLimitPerHour ?? 1000,
      maxTokensPerUser: data.maxTokensPerUser ?? 5,
      isExclusiveTier: data.isExclusiveTier ?? false,
      ...fields,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    memoryServices.set(id, newService);
    if (data.tierIds) {
      for (const tId of data.tierIds) {
        const sSet = memoryTierServices.get(tId) || new Set<string>();
        sSet.add(id);
        memoryTierServices.set(tId, sSet);
      }
    }
    return newService;
  },

  async updateService(
    id: string,
    data: Partial<{
      name: string;
      description: string | null;
      rateLimitPerMinute: number;
      rateLimitPerHour: number;
      maxTokensPerUser: number;
      isExclusiveTier: boolean;
      isActive: boolean;
      isArchived: boolean;
      status: ServiceStatus;
      tierIds: string[];
    }>
  ): Promise<ServiceData | null> {
    const existing = await this.getServiceById(id);
    if (!existing) return null;

    // Requirement: "Deactivated services cannot be added to new tiers or updated."
    // DRAFT / TESTING services are pre-release and must stay editable.
    const isCurrentlyDeactivated = existing.status === "INACTIVE" || existing.status === "ARCHIVED";
    const isReactivating =
      data.isActive === true || data.status === "ACTIVE" || data.status === "DRAFT" || data.status === "TESTING";

    if (isCurrentlyDeactivated && !isReactivating) {
      throw new Error("Deactivated services cannot be updated. Please reactivate the service first.");
    }

    const fields = data.status
      ? statusToFields(data.status)
      : {
          isActive: data.isActive !== undefined ? data.isActive : existing.isActive,
          isArchived: data.isArchived !== undefined ? data.isArchived : existing.isArchived,
          stage: (existing.stage ?? "LIVE") as ServiceStage,
        };

    try {
      const { tierIds, status, ...serviceFields } = data;
      const updated = await prisma.service.update({
        where: { id },
        data: {
          ...serviceFields,
          ...fields,
          tiers:
            tierIds !== undefined
              ? { set: tierIds.map((tId) => ({ id: tId })) }
              : undefined,
        },
        include: { tiers: true },
      });
      return withServiceStatus(updated as any);
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const mem = memoryServices.get(id);
    if (!mem) return null;
    const { tierIds, status, ...serviceFields } = data;
    const updated: ServiceData = withServiceStatus({
      ...mem,
      ...serviceFields,
      ...fields,
      updatedAt: new Date(),
    });
    memoryServices.set(id, updated);
    if (tierIds !== undefined) {
      for (const [tId, sIds] of memoryTierServices.entries()) {
        if (tierIds.includes(tId)) {
          sIds.add(id);
        } else {
          sIds.delete(id);
        }
      }
    }
    return updated;
  },

  async deleteService(id: string): Promise<boolean> {
    try {
      await prisma.service.update({
        where: { id },
        data: { deletedAt: new Date(), isArchived: true, isActive: false },
      });
      return true;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const s = memoryServices.get(id);
    if (s) {
      s.deletedAt = new Date();
      s.isArchived = true;
      s.isActive = false;
      return true;
    }
    return false;
  },

  async updateServiceSecret(id: string, encryptedSecret: string): Promise<ServiceData | null> {
    try {
      const updated = await prisma.service.update({
        where: { id },
        data: { serviceSecret: encryptedSecret },
        include: { tiers: true },
      });
      return withServiceStatus(updated as any);
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const mem = memoryServices.get(id);
    if (!mem) return null;
    const updated: ServiceData = withServiceStatus({
      ...mem,
      serviceSecret: encryptedSecret,
      updatedAt: new Date(),
    });
    memoryServices.set(id, updated);
    return updated;
  },

  async updateServiceStatus(id: string, status: ServiceStatus, reason?: string | null): Promise<ServiceData | null> {
    const fields = statusToFields(status);
    try {
      const updated = await prisma.service.update({
        where: { id },
        data: {
          ...fields,
          revokedAt: status === "REVOKED" ? new Date() : null,
          revokedReason: status === "REVOKED" ? (reason ?? null) : null,
        },
        include: { tiers: true },
      });
      return withServiceStatus(updated as any);
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const mem = memoryServices.get(id);
    if (!mem) return null;
    const updated: ServiceData = withServiceStatus({
      ...mem,
      ...fields,
      revokedAt: status === "REVOKED" ? new Date() : null,
      revokedReason: status === "REVOKED" ? (reason ?? null) : null,
      updatedAt: new Date(),
    });
    memoryServices.set(id, updated);
    return updated;
  },

  async isDomainRevoked(domain: string): Promise<boolean> {
    const d = domain.trim().toLowerCase();
    try {
      const row = await prismaReadOnly.revokedDomain.findFirst({
        where: { domain: d },
      });
      return !!row;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    return memoryRevokedDomains.has(d);
  },

  async revokeDomain(domain: string, reason?: string, revokedBy?: string): Promise<void> {
    const d = domain.trim().toLowerCase();
    try {
      await prisma.revokedDomain.upsert({
        where: { domain: d },
        create: { domain: d, reason: reason ?? null, revokedBy: revokedBy ?? null },
        update: { reason: reason ?? null, revokedBy: revokedBy ?? null, revokedAt: new Date() },
      });
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    memoryRevokedDomains.set(d, { reason: reason ?? null, revokedAt: new Date(), revokedBy: revokedBy ?? null });
  },

  async findRegisteredDomainsForService(serviceId: string): Promise<string[]> {
    try {
      const keys = await prismaReadOnly.serviceSigningKey.findMany({
        where: { serviceId, status: { in: ["ACTIVE", "ROTATING"] } },
        select: { domain: true },
      });
      return Array.from(new Set(keys.map((k) => k.domain.toLowerCase())));
    } catch {
      // Fallback
    }
    return [];
  },

  // USERS
  async listUsers(): Promise<UserData[]> {
    try {
      return (await prismaReadOnly.user.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          tierId: true,
          tier: true,
          emailVerifiedAt: true,
          createdAt: true,
          _count: {
            select: {
              entitlements: { where: { deletedAt: null } },
              apiTokens: { where: { deletedAt: null } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      })) as UserData[];
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    return Array.from(memoryUsers.values())
      .filter((u) => !u.deletedAt)
      .map((u) => {
        const tier = u.tierId ? memoryTiers.get(u.tierId) || null : null;
        const userEntitlementsCount = Array.from(memoryEntitlements.values()).filter(
          (e) => e.userId === u.id && !e.deletedAt
        ).length;
        const userTokensCount = Array.from(memoryTokens.values()).filter(
          (t) => t.userId === u.id && t.status === TokenStatus.ACTIVE && !t.deletedAt
        ).length;
        return {
          id: u.id,
          email: u.email,
          name: u.name,
          role: u.role,
          tierId: u.tierId,
          tier,
          createdAt: u.createdAt || new Date(),
          _count: {
            entitlements: userEntitlementsCount,
            apiTokens: userTokensCount,
          },
        };
      });
  },

  async getUserByEmail(email: string) {
    try {
      return await prismaReadOnly.user.findFirst({
        where: { email: email.toLowerCase().trim(), deletedAt: null },
        include: {
          tier: {
            include: {
              services: { where: { deletedAt: null } },
            },
          },
        },
      });
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    for (const u of memoryUsers.values()) {
      if (u.email.toLowerCase() === email.toLowerCase().trim() && !u.deletedAt) {
        const tier = u.tierId ? memoryTiers.get(u.tierId) || null : null;
        return { ...u, tier };
      }
    }
    return null;
  },

  /**
   * Minimal fields needed to validate a session on every authenticated request.
   */
  async getUserAuthState(id: string): Promise<{
    id: string;
    email: string;
    name: string | null;
    role: Role;
    sessionVersion: number;
  } | null> {
    try {
      return await prismaReadOnly.user.findFirst({
        where: { id, deletedAt: null },
        select: { id: true, email: true, name: true, role: true, sessionVersion: true },
      });
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const u = memoryUsers.get(id);
    if (!u || u.deletedAt) return null;
    return { id: u.id, email: u.email, name: u.name, role: u.role, sessionVersion: 0 };
  },

  async getUserById(id: string) {
    try {
      return await prismaReadOnly.user.findFirst({
        where: { id, deletedAt: null },
        include: {
          tier: {
            include: {
              services: { where: { deletedAt: null } },
            },
          },
        },
      });
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const u = memoryUsers.get(id);
    if (!u || u.deletedAt) return null;
    const tier = u.tierId ? memoryTiers.get(u.tierId) || null : null;
    return { ...u, tier };
  },

  async createUser(data: {
    email: string;
    name?: string | null;
    role?: Role;
    password?: string;
    passwordHash?: string;
    tierId?: string | null;
    /** Mark the email as already verified (e.g. an admin set the password directly). */
    emailVerified?: boolean;
    /**
     * Runs in the same database transaction as the user insert, so related rows (e.g. a subscription)
     * are created together or not at all. Errors propagate: this path never falls back to memory.
     */
    inTransaction?: (tx: Prisma.TransactionClient, user: { id: string }) => Promise<unknown>;
  }) {
    let finalPasswordHash = data.passwordHash;
    if (!finalPasswordHash && data.password) {
      finalPasswordHash = await bcrypt.hash(data.password, 10);
    } else if (!finalPasswordHash) {
      // Accounts provisioned without a password (e.g. billing webhooks) get an
      // unguessable random password; an admin must set one before they can sign in.
      finalPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
    }

    const userData = {
      email: data.email.toLowerCase().trim(),
      name: data.name || null,
      role: data.role || Role.USER,
      passwordHash: finalPasswordHash,
      tierId: data.tierId || null,
      emailVerifiedAt: data.emailVerified ? new Date() : null,
    };
    if (data.inTransaction) {
      const inTransaction = data.inTransaction;
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.create({ data: userData, include: { tier: true } });
        await inTransaction(tx, user);
        return user;
      });
    }

    try {
      return await prisma.user.create({
        data: {
          email: data.email.toLowerCase().trim(),
          name: data.name || null,
          role: data.role || Role.USER,
          passwordHash: finalPasswordHash,
          tierId: data.tierId || null,
          emailVerifiedAt: data.emailVerified ? new Date() : null,
        },
        include: { tier: true },
      });
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const id = `usr_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
    const newUser = {
      id,
      email: data.email.toLowerCase().trim(),
      name: data.name || data.email.split("@")[0],
      passwordHash: finalPasswordHash,
      role: data.role || Role.USER,
      tierId: data.tierId || null,
      deletedAt: null,
      createdAt: new Date(),
    };
    memoryUsers.set(id, newUser);
    return {
      ...newUser,
      tier: data.tierId ? memoryTiers.get(data.tierId) || null : null,
    };
  },

  async updateUser(
    id: string,
    data: Partial<{
      email: string;
      name: string | null;
      role: Role;
      tierId: string | null;
      password?: string;
      passwordHash?: string;
    }>
  ) {
    let finalPasswordHash = data.passwordHash;
    if (!finalPasswordHash && data.password) {
      finalPasswordHash = await bcrypt.hash(data.password, 10);
    }

    try {
      const updatePayload: any = {
        ...(data.email ? { email: data.email.toLowerCase().trim() } : {}),
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.role ? { role: data.role } : {}),
        ...(data.tierId !== undefined ? { tierId: data.tierId } : {}),
        ...(finalPasswordHash ? { passwordHash: finalPasswordHash } : {}),
      };
      return await prisma.user.update({
        where: { id },
        data: updatePayload,
        include: { tier: true },
      });
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const existing = memoryUsers.get(id);
    if (!existing || existing.deletedAt) return null;
    const updated = {
      ...existing,
      ...(data.email ? { email: data.email.toLowerCase().trim() } : {}),
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.role ? { role: data.role } : {}),
      ...(data.tierId !== undefined ? { tierId: data.tierId } : {}),
      ...(finalPasswordHash ? { passwordHash: finalPasswordHash } : {}),
    };
    memoryUsers.set(id, updated);
    return {
      ...updated,
      tier: updated.tierId ? memoryTiers.get(updated.tierId) || null : null,
    };
  },

  async deleteUser(id: string): Promise<boolean> {
    try {
      await prisma.user.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      return true;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const u = memoryUsers.get(id);
    if (u) {
      u.deletedAt = new Date();
      return true;
    }
    return false;
  },

  // ENTITLEMENTS
  async listEntitlements(userId?: string): Promise<EntitlementData[]> {
    try {
      return (await prismaReadOnly.userEntitlement.findMany({
        where: {
          ...(userId ? { userId } : {}),
          deletedAt: null,
          service: { deletedAt: null },
        },
        include: {
          service: { include: { tiers: true } },
          user: { select: { id: true, email: true, name: true, role: true } },
        },
        orderBy: { grantedAt: "desc" },
      })) as EntitlementData[];
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const all = Array.from(memoryEntitlements.values()).filter((e) => !e.deletedAt);
    const filtered = userId ? all.filter((e) => e.userId === userId) : all;
    return filtered
      .map((e) => ({
        ...e,
        service: memoryServices.get(e.serviceId),
        user: memoryUsers.get(e.userId)
          ? {
              id: memoryUsers.get(e.userId)!.id,
              email: memoryUsers.get(e.userId)!.email,
              name: memoryUsers.get(e.userId)!.name,
              role: memoryUsers.get(e.userId)!.role,
            }
          : undefined,
      }))
      .filter((e) => e.service && !e.service.deletedAt);
  },

  async hasEntitlement(userId: string, serviceId: string): Promise<boolean> {
    try {
      const ent = await prismaReadOnly.userEntitlement.findFirst({
        where: { userId, serviceId, deletedAt: null },
      });
      return !!ent;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    for (const e of memoryEntitlements.values()) {
      if (e.userId === userId && e.serviceId === serviceId && !e.deletedAt) return true;
    }
    return false;
  },

  async grantEntitlement(userId: string, serviceId: string): Promise<EntitlementData> {
    const service = await this.getServiceById(serviceId);
    if (!service || !service.isActive || service.isArchived) {
      throw new Error(`Service '${service?.name || serviceId}' is deactivated or archived and cannot be granted.`);
    }

    try {
      return (await prisma.userEntitlement.upsert({
        where: { userId_serviceId: { userId, serviceId } },
        update: { deletedAt: null },
        create: { userId, serviceId },
        include: { service: { include: { tiers: true } } },
      })) as EntitlementData;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const key = `ent_${userId}_${serviceId}`;
    const newEnt: EntitlementData = {
      id: key,
      userId,
      serviceId,
      deletedAt: null,
      grantedAt: new Date(),
      service,
    };
    memoryEntitlements.set(key, newEnt);
    return newEnt;
  },

  async revokeEntitlement(userId: string, serviceId: string): Promise<boolean> {
    try {
      await prisma.userEntitlement.updateMany({
        where: { userId, serviceId },
        data: { deletedAt: new Date() },
      });
      return true;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    for (const [, val] of memoryEntitlements.entries()) {
      if (val.userId === userId && val.serviceId === serviceId) {
        val.deletedAt = new Date();
      }
    }
    return true;
  },

  // API TOKENS
  async listTokens(userId?: string): Promise<ApiTokenData[]> {
    try {
      return (await prismaReadOnly.apiToken.findMany({
        where: {
          ...(userId ? { userId } : {}),
          deletedAt: null,
        },
        include: {
          service: { include: { tiers: true } },
          additionalServices: { include: { service: true } },
          user: {
            select: {
              id: true,
              email: true,
              name: true,
              role: true,
              tier: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      })) as ApiTokenData[];
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const all = Array.from(memoryTokens.values()).filter((t) => !t.deletedAt);
    const filtered = userId ? all.filter((t) => t.userId === userId) : all;
    return filtered.map((t) => {
      const u = memoryUsers.get(t.userId);
      const tier = u?.tierId ? memoryTiers.get(u.tierId) || null : null;
      return {
        ...hydrateMemoryToken(t),
        user: u
          ? {
              id: u.id,
              email: u.email,
              name: u.name,
              role: u.role,
              tier,
            }
          : undefined,
      };
    });
  },

  async countActiveTokens(userId: string, serviceId: string): Promise<number> {
    try {
      return await prismaReadOnly.apiToken.count({
        where: {
          userId,
          serviceId,
          status: TokenStatus.ACTIVE,
          deletedAt: null,
        },
      });
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    let count = 0;
    for (const t of memoryTokens.values()) {
      if (t.userId === userId && t.serviceId === serviceId && t.status === TokenStatus.ACTIVE && !t.deletedAt) {
        count++;
      }
    }
    return count;
  },

  async createToken(data: {
    name: string;
    keyPrefix: string;
    tokenHash: string;
    userId: string;
    serviceId: string;
    additionalServiceIds?: string[];
    allowedOrigins?: string[];
    expiresAt?: Date | null;
  }): Promise<ApiTokenData> {
    const service = await this.getServiceById(data.serviceId);
    if (!service || !service.isActive || service.isArchived) {
      throw new Error(`Service '${service?.name || data.serviceId}' is inactive or archived and cannot generate new API keys.`);
    }

    const origins = Array.isArray(data.allowedOrigins) ? data.allowedOrigins : [];
    const extraIds = uniqueExtraServiceIds(data.serviceId, data.additionalServiceIds);
    try {
      return (await prisma.apiToken.create({
        data: {
          name: data.name,
          keyPrefix: data.keyPrefix,
          tokenHash: data.tokenHash,
          userId: data.userId,
          serviceId: data.serviceId,
          allowedOrigins: origins,
          expiresAt: data.expiresAt,
          status: TokenStatus.ACTIVE,
          ...(extraIds.length > 0 ? { additionalServices: { create: extraIds.map((serviceId) => ({ serviceId })) } } : {}),
        },
        include: {
          service: { include: { tiers: true } },
          additionalServices: { include: { service: true } },
          user: { include: { tier: true } },
        },
      })) as ApiTokenData;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const id = `tok_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const u = memoryUsers.get(data.userId);
    const tier = u?.tierId ? memoryTiers.get(u.tierId) || null : null;
    const newToken: ApiTokenData = {
      id,
      name: data.name,
      keyPrefix: data.keyPrefix,
      tokenHash: data.tokenHash,
      userId: data.userId,
      serviceId: data.serviceId,
      additionalServices: extraIds.map((serviceId) => ({ serviceId })),
      allowedOrigins: origins,
      status: TokenStatus.ACTIVE,
      expiresAt: data.expiresAt || null,
      lastUsedAt: null,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      service: memoryServices.get(data.serviceId),
      user: u
        ? {
            id: u.id,
            email: u.email,
            name: u.name,
            role: u.role,
            tier,
          }
        : undefined,
    };
    memoryTokens.set(id, newToken);
    return hydrateMemoryToken(newToken);
  },

  async revokeToken(id: string, userId?: string): Promise<boolean> {
    try {
      const res = await prisma.apiToken.updateMany({
        where: { id, ...(userId ? { userId } : {}) },
        data: { status: TokenStatus.REVOKED, deletedAt: new Date() },
      });
      return res.count > 0;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const token = memoryTokens.get(id);
    if (!token) return false;
    if (userId && token.userId !== userId) return false;
    token.status = TokenStatus.REVOKED;
    token.deletedAt = new Date();
    token.updatedAt = new Date();
    memoryTokens.set(id, token);
    return true;
  },

  async updateToken(
    id: string,
    data: {
      name?: string;
      allowedOrigins?: string[];
      status?: TokenStatus;
      expiresAt?: Date | null;
      /** Replaces the token's additional services (the primary service is never affected). */
      additionalServiceIds?: string[];
    },
    userId?: string
  ): Promise<ApiTokenData | null> {
    const origins = Array.isArray(data.allowedOrigins) ? data.allowedOrigins : undefined;
    try {
      const existing = await prisma.apiToken.findFirst({
        where: { id, ...(userId ? { userId } : {}), deletedAt: null },
      });
      if (!existing) return null;
      const extraIds =
        data.additionalServiceIds !== undefined ? uniqueExtraServiceIds(existing.serviceId, data.additionalServiceIds) : undefined;

      return (await prisma.apiToken.update({
        where: { id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(origins !== undefined ? { allowedOrigins: origins } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt } : {}),
          ...(extraIds !== undefined
            ? { additionalServices: { deleteMany: {}, create: extraIds.map((serviceId) => ({ serviceId })) } }
            : {}),
        },
        include: {
          service: { include: { tiers: true } },
          additionalServices: { include: { service: true } },
          user: { include: { tier: true } },
        },
      })) as ApiTokenData | null;
    } catch {
      // Fallback
    }

    await initMemoryDefaults();
    const token = memoryTokens.get(id);
    if (!token || token.deletedAt) return null;
    if (userId && token.userId !== userId) return null;

    if (data.name !== undefined) token.name = data.name;
    if (origins !== undefined) token.allowedOrigins = origins;
    if (data.status !== undefined) token.status = data.status;
    if (data.expiresAt !== undefined) token.expiresAt = data.expiresAt;
    if (data.additionalServiceIds !== undefined) {
      token.additionalServices = uniqueExtraServiceIds(token.serviceId, data.additionalServiceIds).map((serviceId) => ({ serviceId }));
    }
    token.updatedAt = new Date();
    memoryTokens.set(id, token);
    return hydrateMemoryToken(token);
  },

  async getTokenById(id: string): Promise<ApiTokenData | null> {
    try {
      return (await prismaReadOnly.apiToken.findFirst({
        where: { id, deletedAt: null },
        include: {
          service: { include: { tiers: true } },
          additionalServices: { include: { service: true } },
          user: { include: { tier: true } },
        },
      })) as ApiTokenData | null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const t = memoryTokens.get(id);
    if (!t || t.deletedAt) return null;
    const u = memoryUsers.get(t.userId);
    const tier = u?.tierId ? memoryTiers.get(u.tierId) || null : null;
    return {
      ...hydrateMemoryToken(t),
      user: u
        ? {
            id: u.id,
            email: u.email,
            name: u.name,
            role: u.role,
            tier,
          }
        : undefined,
    };
  },

  /**
   * Finds an API token by its raw value. Tries the pepper hash first, then a pre-pepper row. A legacy row that
   * matches is rewritten to the pepper hash, so it is upgraded on first use.
   */
  async findApiTokenByRawKey(raw: string): Promise<ApiTokenData | null> {
    const current = await hashToken(raw);
    const found = await this.findTokenByHash(current);
    if (found) return found;
    const legacy = await this.findTokenByHash(legacyTokenHash(raw));
    if (!legacy) return null;
    await prisma.apiToken.update({ where: { id: legacy.id }, data: { tokenHash: current } }).catch(() => undefined);
    return { ...legacy, tokenHash: current };
  },

  async findTokenByHash(hash: string): Promise<ApiTokenData | null> {
    try {
      return (await prismaReadOnly.apiToken.findFirst({
        where: { tokenHash: hash, deletedAt: null },
        include: {
          service: { include: { tiers: true } },
          additionalServices: { include: { service: true } },
          user: { include: { tier: true } },
        },
      })) as ApiTokenData | null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    for (const t of memoryTokens.values()) {
      if (t.tokenHash === hash && !t.deletedAt) {
        const u = memoryUsers.get(t.userId);
        const tier = u?.tierId ? memoryTiers.get(u.tierId) || null : null;
        return {
          ...hydrateMemoryToken(t),
          user: u
            ? {
                id: u.id,
                email: u.email,
                name: u.name,
                role: u.role,
                tier,
              }
            : undefined,
        };
      }
    }
    return null;
  },

  async recordTokenUsage(
    tokenId: string,
    serviceId: string,
    statusCode: number,
    ip?: string | null,
    ua?: string | null,
    origin?: string | null,
    referer?: string | null,
    errorCode?: string | null,
    errorMessage?: string | null,
    callerKeyId?: string | null
  ) {
    try {
      await prisma.tokenUsageLog.create({
        data: {
          tokenId,
          serviceId,
          statusCode,
          errorCode: errorCode || null,
          errorMessage: errorMessage || null,
          origin: origin || null,
          referer: referer || null,
          ipAddress: ip || null,
          userAgent: ua || null,
          callerKeyId: callerKeyId || null,
        },
      });
      await prisma.apiToken.update({
        where: { id: tokenId },
        data: { lastUsedAt: new Date() },
      });
      return;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    memoryLogs.push({
      id: `log_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      tokenId,
      serviceId,
      statusCode,
      errorCode: errorCode || null,
      errorMessage: errorMessage || null,
      origin: origin || null,
      referer: referer || null,
      ipAddress: ip || null,
      userAgent: ua || null,
      timestamp: new Date(),
    });
    const tok = memoryTokens.get(tokenId);
    if (tok) {
      tok.lastUsedAt = new Date();
    }
  },

  async getTokenUsageLogs(filters?: {
    userId?: string;
    tokenId?: string;
    serviceId?: string;
    origin?: string;
    statusCode?: number | "errors" | "rate_limited" | "success";
    search?: string;
    period?: "24h" | "7d" | "30d" | "all";
    limit?: number;
    offset?: number;
  }): Promise<{ logs: UsageLogData[]; total: number }> {
    const limit = Math.min(200, Math.max(1, filters?.limit || 50));
    const offset = Math.max(0, filters?.offset || 0);

    // Calculate time filter
    let windowStart: Date | undefined = undefined;
    if (filters?.period && filters.period !== "all") {
      const now = Date.now();
      let windowMs = 7 * 24 * 60 * 60 * 1000;
      if (filters.period === "24h") windowMs = 24 * 60 * 60 * 1000;
      else if (filters.period === "30d") windowMs = 30 * 24 * 60 * 60 * 1000;
      windowStart = new Date(now - windowMs);
    }

    try {
      const where: any = {};
      if (filters?.userId) {
        where.apiToken = { userId: filters.userId };
      }
      if (filters?.tokenId) {
        where.tokenId = filters.tokenId;
      }
      if (filters?.serviceId) {
        where.serviceId = filters.serviceId;
      }
      if (filters?.origin) {
        where.origin = { contains: filters.origin, mode: "insensitive" };
      }
      if (filters?.statusCode === "errors") {
        where.statusCode = { gte: 400 };
      } else if (filters?.statusCode === "rate_limited") {
        where.statusCode = 429;
      } else if (filters?.statusCode === "success") {
        where.statusCode = { gte: 200, lt: 300 };
      } else if (typeof filters?.statusCode === "number") {
        where.statusCode = filters.statusCode;
      }
      if (windowStart) {
        where.timestamp = { gte: windowStart };
      }
      if (filters?.search && filters.search.trim()) {
        const query = filters.search.trim();
        where.AND = [
          ...(where.AND || []),
          {
            OR: [
              { origin: { contains: query, mode: "insensitive" } },
              { referer: { contains: query, mode: "insensitive" } },
              { ipAddress: { contains: query, mode: "insensitive" } },
              { userAgent: { contains: query, mode: "insensitive" } },
              { errorCode: { contains: query, mode: "insensitive" } },
              { errorMessage: { contains: query, mode: "insensitive" } },
              { apiToken: { name: { contains: query, mode: "insensitive" } } },
              { service: { name: { contains: query, mode: "insensitive" } } },
              { service: { slug: { contains: query, mode: "insensitive" } } },
            ],
          },
        ];
      }

      const [records, total] = await Promise.all([
        prismaReadOnly.tokenUsageLog.findMany({
          where,
          include: {
            apiToken: {
              select: {
                id: true,
                name: true,
                keyPrefix: true,
                userId: true,
                allowedOrigins: true,
                user: {
                  select: { id: true, email: true, name: true },
                },
              },
            },
            service: {
              select: {
                id: true,
                name: true,
                slug: true,
              },
            },
          },
          orderBy: { timestamp: "desc" },
          take: limit,
          skip: offset,
        }),
        prismaReadOnly.tokenUsageLog.count({ where }),
      ]);

      if (records.length > 0 || !isMemoryFallbackEnabled()) {
        return {
          logs: records as UsageLogData[],
          total,
        };
      }
    } catch {
      // Fallback
    }

    await initMemoryDefaults();
    let filtered = [...memoryLogs];
    if (filters?.userId) {
      filtered = filtered.filter((l) => {
        const tok = memoryTokens.get(l.tokenId);
        return tok?.userId === filters.userId;
      });
    }
    if (filters?.tokenId) {
      filtered = filtered.filter((l) => l.tokenId === filters.tokenId);
    }
    if (filters?.serviceId) {
      filtered = filtered.filter((l) => l.serviceId === filters.serviceId);
    }
    if (filters?.origin) {
      filtered = filtered.filter((l) => (l.origin || "").toLowerCase().includes(filters.origin!.toLowerCase()));
    }
    if (filters?.statusCode === "errors") {
      filtered = filtered.filter((l) => l.statusCode >= 400);
    } else if (filters?.statusCode === "rate_limited") {
      filtered = filtered.filter((l) => l.statusCode === 429);
    } else if (filters?.statusCode === "success") {
      filtered = filtered.filter((l) => l.statusCode >= 200 && l.statusCode < 300);
    } else if (typeof filters?.statusCode === "number") {
      filtered = filtered.filter((l) => l.statusCode === filters.statusCode);
    }
    if (windowStart) {
      filtered = filtered.filter((l) => new Date(l.timestamp).getTime() >= windowStart!.getTime());
    }
    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      filtered = filtered.filter((l) => {
        const tok = memoryTokens.get(l.tokenId);
        const svc = memoryServices.get(l.serviceId);
        return (
          (l.origin && l.origin.toLowerCase().includes(q)) ||
          (l.referer && l.referer.toLowerCase().includes(q)) ||
          (l.ipAddress && l.ipAddress.toLowerCase().includes(q)) ||
          (l.userAgent && l.userAgent.toLowerCase().includes(q)) ||
          (l.errorCode && l.errorCode.toLowerCase().includes(q)) ||
          (l.errorMessage && l.errorMessage.toLowerCase().includes(q)) ||
          (tok && tok.name.toLowerCase().includes(q)) ||
          (svc && (svc.name.toLowerCase().includes(q) || svc.slug.toLowerCase().includes(q)))
        );
      });
    }

    filtered.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const total = filtered.length;
    const paged = filtered.slice(offset, offset + limit).map((l) => {
      const tok = memoryTokens.get(l.tokenId);
      const svc = memoryServices.get(l.serviceId);
      const usr = tok ? memoryUsers.get(tok.userId) : null;
      return {
        ...l,
        apiToken: tok
          ? {
              id: tok.id,
              name: tok.name,
              keyPrefix: tok.keyPrefix,
              userId: tok.userId,
              allowedOrigins: tok.allowedOrigins,
              user: usr ? { id: usr.id, email: usr.email, name: usr.name } : undefined,
            }
          : undefined,
        service: svc
          ? {
              id: svc.id,
              name: svc.name,
              slug: svc.slug,
            }
          : undefined,
      };
    });

    return { logs: paged, total };
  },

  async getLogs(): Promise<UsageLogData[]> {
    try {
      return (await prisma.tokenUsageLog.findMany({
        orderBy: { timestamp: "desc" },
        take: 1000,
        include: {
          apiToken: {
            select: {
              id: true,
              name: true,
              keyPrefix: true,
              userId: true,
              allowedOrigins: true,
            },
          },
          service: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
        },
      })) as UsageLogData[];
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    return memoryLogs;
  },

  // CLIENT CREDENTIALS
  async listClientCredentials(): Promise<ClientCredentialData[]> {
    try {
      const records = await prismaReadOnly.clientCredential.findMany({
        where: { deletedAt: null },
        include: {
          _count: {
            select: { usageLogs: true },
          },
        },
        orderBy: { createdAt: "desc" },
      });
      return records as ClientCredentialData[];
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    return Array.from(memoryClientCredentials.values())
      .filter((c) => !c.deletedAt)
      .map((c) => ({
        ...c,
        _count: {
          usageLogs: memoryCredentialLogs.filter((l) => l.credentialId === c.id).length,
        },
      }));
  },

  async getClientCredentialById(id: string): Promise<ClientCredentialData | null> {
    try {
      return (await prismaReadOnly.clientCredential.findFirst({
        where: { id, deletedAt: null },
        include: {
          _count: {
            select: { usageLogs: true },
          },
        },
      })) as ClientCredentialData | null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const cred = memoryClientCredentials.get(id);
    if (!cred || cred.deletedAt) return null;
    return {
      ...cred,
      _count: {
        usageLogs: memoryCredentialLogs.filter((l) => l.credentialId === cred.id).length,
      },
    };
  },

  async findClientCredentialByClientId(clientId: string): Promise<ClientCredentialData | null> {
    try {
      return (await prismaReadOnly.clientCredential.findFirst({
        where: { clientId, deletedAt: null },
        include: {
          _count: {
            select: { usageLogs: true },
          },
        },
      })) as ClientCredentialData | null;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    for (const c of memoryClientCredentials.values()) {
      if (c.clientId === clientId && !c.deletedAt) {
        return {
          ...c,
          _count: {
            usageLogs: memoryCredentialLogs.filter((l) => l.credentialId === c.id).length,
          },
        };
      }
    }
    return null;
  },

  async createClientCredential(data: {
    name: string;
    description?: string | null;
    scopes?: string[];
    allowedOrigins?: string[];
    expiresAt?: Date | null;
  }): Promise<{ credential: ClientCredentialData; clientSecret: string }> {
    const rawSecretEntropy = crypto.randomBytes(24).toString("hex");
    const clientSecret = `sec_live_${rawSecretEntropy}`;
    const clientSecretHash = hashSha256(clientSecret);
    const secretPrefix = `sec_live_${rawSecretEntropy.substring(0, 6)}...`;
    const clientId = `client_live_${crypto.randomBytes(16).toString("hex")}`;
    const scopes = Array.isArray(data.scopes) && data.scopes.length > 0 ? data.scopes : ["*"];
    const allowedOrigins = Array.isArray(data.allowedOrigins) ? data.allowedOrigins : [];

    try {
      const created = await prisma.clientCredential.create({
        data: {
          clientId,
          clientSecretHash,
          secretPrefix,
          name: data.name,
          description: data.description || null,
          scopes,
          allowedOrigins,
          expiresAt: data.expiresAt || null,
          status: TokenStatus.ACTIVE,
        },
        include: {
          _count: {
            select: { usageLogs: true },
          },
        },
      });
      return { credential: created as ClientCredentialData, clientSecret };
    } catch {
      // Fallback
    }

    await initMemoryDefaults();
    const id = `cred_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const newCred: ClientCredentialData = {
      id,
      clientId,
      clientSecretHash,
      secretPrefix,
      name: data.name,
      description: data.description || null,
      scopes,
      allowedOrigins,
      status: TokenStatus.ACTIVE,
      expiresAt: data.expiresAt || null,
      lastUsedAt: null,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { usageLogs: 0 },
    };
    memoryClientCredentials.set(id, newCred);
    return { credential: newCred, clientSecret };
  },

  async updateClientCredential(
    id: string,
    data: {
      name?: string;
      description?: string | null;
      scopes?: string[];
      allowedOrigins?: string[];
      status?: TokenStatus;
      expiresAt?: Date | null;
    }
  ): Promise<ClientCredentialData | null> {
    try {
      return (await prisma.clientCredential.update({
        where: { id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(data.scopes !== undefined ? { scopes: data.scopes } : {}),
          ...(data.allowedOrigins !== undefined ? { allowedOrigins: data.allowedOrigins } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt } : {}),
        },
        include: {
          _count: {
            select: { usageLogs: true },
          },
        },
      })) as ClientCredentialData | null;
    } catch {
      // Fallback
    }

    await initMemoryDefaults();
    const cred = memoryClientCredentials.get(id);
    if (!cred || cred.deletedAt) return null;

    const updated: ClientCredentialData = {
      ...cred,
      name: data.name ?? cred.name,
      description: data.description !== undefined ? data.description : cred.description,
      scopes: data.scopes ?? cred.scopes,
      allowedOrigins: data.allowedOrigins ?? cred.allowedOrigins,
      status: data.status ?? cred.status,
      expiresAt: data.expiresAt !== undefined ? data.expiresAt : cred.expiresAt,
      updatedAt: new Date(),
    };
    memoryClientCredentials.set(id, updated);
    return updated;
  },

  async deleteClientCredential(id: string): Promise<boolean> {
    try {
      await prisma.clientCredential.update({
        where: { id },
        data: { deletedAt: new Date(), status: TokenStatus.REVOKED },
      });
      return true;
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const c = memoryClientCredentials.get(id);
    if (c) {
      c.deletedAt = new Date();
      c.status = TokenStatus.REVOKED;
      return true;
    }
    return false;
  },

  async recordClientCredentialUsage(data: {
    credentialId: string;
    endpoint: string;
    method: string;
    statusCode: number;
    origin?: string | null;
    referer?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    latencyMs?: number;
  }): Promise<void> {
    try {
      await prisma.clientCredentialUsageLog.create({
        data: {
          credentialId: data.credentialId,
          endpoint: data.endpoint,
          method: data.method,
          statusCode: data.statusCode,
          origin: data.origin || null,
          referer: data.referer || null,
          ipAddress: data.ipAddress || null,
          userAgent: data.userAgent || null,
          latencyMs: data.latencyMs ?? 0,
        },
      });
      await prisma.clientCredential.update({
        where: { id: data.credentialId },
        data: { lastUsedAt: new Date() },
      });
      return;
    } catch {
      // Fallback
    }

    await initMemoryDefaults();
    memoryCredentialLogs.push({
      id: `cred_log_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      credentialId: data.credentialId,
      endpoint: data.endpoint,
      method: data.method,
      statusCode: data.statusCode,
      origin: data.origin || null,
      referer: data.referer || null,
      ipAddress: data.ipAddress || null,
      userAgent: data.userAgent || null,
      latencyMs: data.latencyMs ?? 0,
      timestamp: new Date(),
    });

    const c = memoryClientCredentials.get(data.credentialId);
    if (c) {
      c.lastUsedAt = new Date();
    }
  },

  async getClientCredentialLogs(credentialId?: string): Promise<ClientCredentialUsageLogData[]> {
    try {
      return (await prismaReadOnly.clientCredentialUsageLog.findMany({
        where: credentialId ? { credentialId } : undefined,
        include: {
          credential: {
            select: { id: true, clientId: true, name: true },
          },
        },
        orderBy: { timestamp: "desc" },
        take: 500,
      })) as ClientCredentialUsageLogData[];
    } catch {
      // Fallback
    }
    await initMemoryDefaults();
    const logs = credentialId
      ? memoryCredentialLogs.filter((l) => l.credentialId === credentialId)
      : memoryCredentialLogs;
    return logs.map((l) => {
      const c = memoryClientCredentials.get(l.credentialId);
      return {
        ...l,
        credential: c ? { id: c.id, clientId: c.clientId, name: c.name } : undefined,
      };
    });
  },

  async getClientCredentialsAnalytics(period: string = "7d") {
    const [credentials, logs] = await Promise.all([
      this.listClientCredentials(),
      this.getClientCredentialLogs(),
    ]);

    const now = Date.now();
    let windowMs = 7 * 24 * 60 * 60 * 1000;
    if (period === "24h") windowMs = 24 * 60 * 60 * 1000;
    else if (period === "30d") windowMs = 30 * 24 * 60 * 60 * 1000;
    else if (period === "all") windowMs = 365 * 24 * 60 * 60 * 1000;

    const filteredLogs = logs.filter(
      (l) => now - new Date(l.timestamp).getTime() <= windowMs
    );

    const totalCalls = filteredLogs.length;
    const successfulCalls = filteredLogs.filter((l) => l.statusCode >= 200 && l.statusCode < 300).length;
    const errorCalls = filteredLogs.filter((l) => l.statusCode >= 400).length;
    const avgLatency =
      filteredLogs.length > 0
        ? Math.round(filteredLogs.reduce((acc, l) => acc + (l.latencyMs || 0), 0) / filteredLogs.length)
        : 0;

    // Leaderboard by Credential
    const credMap = new Map<
      string,
      {
        id: string;
        name: string;
        clientId: string;
        scopes: string[];
        status: string;
        totalCalls: number;
        successCalls: number;
        errorCalls: number;
        lastUsedAt: string | null;
      }
    >();

    for (const c of credentials) {
      credMap.set(c.id, {
        id: c.id,
        name: c.name,
        clientId: c.clientId,
        scopes: c.scopes,
        status: c.status,
        totalCalls: 0,
        successCalls: 0,
        errorCalls: 0,
        lastUsedAt: c.lastUsedAt ? c.lastUsedAt.toISOString() : null,
      });
    }

    for (const l of filteredLogs) {
      const c = credMap.get(l.credentialId);
      if (c) {
        c.totalCalls += 1;
        if (l.statusCode >= 200 && l.statusCode < 300) c.successCalls += 1;
        else if (l.statusCode >= 400) c.errorCalls += 1;
        if (!c.lastUsedAt || new Date(l.timestamp) > new Date(c.lastUsedAt)) {
          c.lastUsedAt = new Date(l.timestamp).toISOString();
        }
      }
    }

    const leaderboard = Array.from(credMap.values()).sort((a, b) => b.totalCalls - a.totalCalls);

    // Top Endpoints
    const endpointMap = new Map<string, { endpoint: string; method: string; count: number; errorCount: number }>();
    for (const l of filteredLogs) {
      const key = `${l.method} ${l.endpoint}`;
      const entry = endpointMap.get(key) || { endpoint: l.endpoint, method: l.method, count: 0, errorCount: 0 };
      entry.count += 1;
      if (l.statusCode >= 400) entry.errorCount += 1;
      endpointMap.set(key, entry);
    }
    const topEndpoints = Array.from(endpointMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Top Caller Origins
    const originMap = new Map<string, { origin: string; count: number; errorCount: number }>();
    for (const l of filteredLogs) {
      const o = l.origin || l.referer || l.ipAddress || "Direct (No Origin)";
      const entry = originMap.get(o) || { origin: o, count: 0, errorCount: 0 };
      entry.count += 1;
      if (l.statusCode >= 400) entry.errorCount += 1;
      originMap.set(o, entry);
    }
    const topOrigins = Array.from(originMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Time-Series
    const numBuckets = period === "24h" ? 24 : 7;
    const bucketDurationMs = windowMs / numBuckets;
    const timeSeries = [];

    for (let i = numBuckets - 1; i >= 0; i--) {
      const bucketEnd = now - i * bucketDurationMs;
      const bucketStart = bucketEnd - bucketDurationMs;
      const bucketLogs = filteredLogs.filter((l) => {
        const t = new Date(l.timestamp).getTime();
        return t >= bucketStart && t < bucketEnd;
      });

      const total = bucketLogs.length;
      const success = bucketLogs.filter((l) => l.statusCode >= 200 && l.statusCode < 300).length;
      const rateLimited = bucketLogs.filter((l) => l.statusCode === 429).length;
      const error = bucketLogs.filter((l) => l.statusCode >= 400 && l.statusCode !== 429).length;

      const dateObj = new Date(bucketEnd);
      const label =
        period === "24h"
          ? `${dateObj.getHours().toString().padStart(2, "0")}:00`
          : `${dateObj.getMonth() + 1}/${dateObj.getDate()}`;

      timeSeries.push({
        label,
        timestamp: bucketEnd,
        total,
        success,
        rateLimited,
        error,
      });
    }

    return {
      period,
      summary: {
        totalCredentials: credentials.length,
        activeCredentials: credentials.filter((c) => c.status === TokenStatus.ACTIVE).length,
        totalCalls,
        successfulCalls,
        errorCalls,
        avgLatencyMs: avgLatency,
        successRate: totalCalls > 0 ? Math.round((successfulCalls / totalCalls) * 100 * 10) / 10 : 100,
      },
      leaderboard,
      topEndpoints,
      topOrigins,
      timeSeries,
    };
  },

  async getOriginsAnalytics(period: string = "7d") {
    const [tokenLogs, credLogs] = await Promise.all([
      this.getLogs(),
      this.getClientCredentialLogs(),
    ]);

    const now = Date.now();
    let windowMs = 7 * 24 * 60 * 60 * 1000;
    if (period === "24h") windowMs = 24 * 60 * 60 * 1000;
    else if (period === "30d") windowMs = 30 * 24 * 60 * 60 * 1000;
    else if (period === "all") windowMs = 365 * 24 * 60 * 60 * 1000;

    const filteredTokenLogs = tokenLogs.filter(
      (l) => now - new Date(l.timestamp).getTime() <= windowMs
    );
    const filteredCredLogs = credLogs.filter(
      (l) => now - new Date(l.timestamp).getTime() <= windowMs
    );

    const originMap = new Map<
      string,
      {
        origin: string;
        tokenCalls: number;
        credentialCalls: number;
        totalCalls: number;
        successfulCalls: number;
        rateLimitedCalls: number;
        errorCalls: number;
        lastActive: string | null;
      }
    >();

    for (const l of filteredTokenLogs) {
      const o = l.origin || l.referer || l.ipAddress || "Direct / Server (No Origin)";
      const entry = originMap.get(o) || {
        origin: o,
        tokenCalls: 0,
        credentialCalls: 0,
        totalCalls: 0,
        successfulCalls: 0,
        rateLimitedCalls: 0,
        errorCalls: 0,
        lastActive: null,
      };
      entry.tokenCalls += 1;
      entry.totalCalls += 1;
      if (l.statusCode === 200) entry.successfulCalls += 1;
      else if (l.statusCode === 429) entry.rateLimitedCalls += 1;
      else if (l.statusCode >= 400) entry.errorCalls += 1;
      if (!entry.lastActive || new Date(l.timestamp) > new Date(entry.lastActive)) {
        entry.lastActive = new Date(l.timestamp).toISOString();
      }
      originMap.set(o, entry);
    }

    for (const l of filteredCredLogs) {
      const o = l.origin || l.referer || l.ipAddress || "Direct / Server (No Origin)";
      const entry = originMap.get(o) || {
        origin: o,
        tokenCalls: 0,
        credentialCalls: 0,
        totalCalls: 0,
        successfulCalls: 0,
        rateLimitedCalls: 0,
        errorCalls: 0,
        lastActive: null,
      };
      entry.credentialCalls += 1;
      entry.totalCalls += 1;
      if (l.statusCode >= 200 && l.statusCode < 300) entry.successfulCalls += 1;
      else if (l.statusCode === 429) entry.rateLimitedCalls += 1;
      else if (l.statusCode >= 400) entry.errorCalls += 1;
      if (!entry.lastActive || new Date(l.timestamp) > new Date(entry.lastActive)) {
        entry.lastActive = new Date(l.timestamp).toISOString();
      }
      originMap.set(o, entry);
    }

    const origins = Array.from(originMap.values()).sort((a, b) => b.totalCalls - a.totalCalls);

    return {
      period,
      totalTrackedOrigins: origins.length,
      totalRequestsAcrossOrigins: origins.reduce((acc, o) => acc + o.totalCalls, 0),
      topOrigins: origins.slice(0, 15),
      allOrigins: origins,
    };
  },

  async getUserAnalytics(userId: string, options?: { serviceId?: string; period?: string }) {
    const period = options?.period || "7d";
    const selectedServiceId = options?.serviceId && options.serviceId !== "all" ? options.serviceId : undefined;

    const [user, userTokens, userEntitlements, servicesIncludingHidden] = await Promise.all([
      this.getUserById(userId),
      this.listTokens(userId),
      this.listEntitlements(userId),
      this.listServices(),
    ]);
    // DRAFT / TESTING services are admin-only
    const allServices =
      user?.role === "ADMIN" ? servicesIncludingHidden : servicesIncludingHidden.filter((s) => s.stage === "LIVE");

    const entitledServiceIds = new Set<string>();
    for (const ent of userEntitlements) {
      entitledServiceIds.add(ent.serviceId);
    }
    // Also include services where user already has tokens
    for (const tok of userTokens) {
      entitledServiceIds.add(tok.serviceId);
    }

    // Filter services list
    let relevantServices = allServices.filter((s) => entitledServiceIds.has(s.id));
    if (relevantServices.length === 0 && allServices.length > 0) {
      // If user has no explicit entitlements yet, show available active services
      relevantServices = allServices.filter((s) => s.isActive);
    }

    if (selectedServiceId) {
      relevantServices = relevantServices.filter((s) => s.id === selectedServiceId);
    }

    // Filter user tokens based on selected service
    const filteredTokens = selectedServiceId
      ? userTokens.filter((t) => t.serviceId === selectedServiceId)
      : userTokens;

    const userTokenIds = new Set(filteredTokens.map((t) => t.id));

    // Calculate time window
    const now = Date.now();
    let windowMs = 7 * 24 * 60 * 60 * 1000;
    let windowMinutes = 7 * 24 * 60;
    if (period === "24h") {
      windowMs = 24 * 60 * 60 * 1000;
      windowMinutes = 24 * 60;
    } else if (period === "30d") {
      windowMs = 30 * 24 * 60 * 60 * 1000;
      windowMinutes = 30 * 24 * 60;
    } else if (period === "all") {
      windowMs = 365 * 24 * 60 * 60 * 1000;
      windowMinutes = 365 * 24 * 60;
    }
    const windowStart = new Date(now - windowMs);

    // Fetch logs for user's tokens
    let userLogs: UsageLogData[] = [];
    try {
      const dbLogs = await prismaReadOnly.tokenUsageLog.findMany({
        where: {
          tokenId: { in: Array.from(userTokenIds) },
          timestamp: { gte: windowStart },
        },
        orderBy: { timestamp: "desc" },
      });
      userLogs = dbLogs as UsageLogData[];
    } catch {
      // Fallback to memory logs
      await initMemoryDefaults();
      userLogs = memoryLogs.filter((l) => {
        const matchesToken = userTokenIds.has(l.tokenId);
        const matchesTime = new Date(l.timestamp).getTime() >= windowStart.getTime();
        return matchesToken && matchesTime;
      });
    }

    // Apply service filter if selected
    if (selectedServiceId) {
      userLogs = userLogs.filter((l) => l.serviceId === selectedServiceId);
    }

    // Total counts
    const totalCalls = userLogs.length;
    const successfulCalls = userLogs.filter((l) => l.statusCode >= 200 && l.statusCode < 300).length;
    const rateLimitedCalls = userLogs.filter((l) => l.statusCode === 429).length;
    const errorCalls = userLogs.filter((l) => l.statusCode >= 400 && l.statusCode !== 429).length;

    // Per-Service Breakdown & Rate Limit comparison
    const serviceMap = new Map<
      string,
      {
        serviceId: string;
        serviceName: string;
        serviceSlug: string;
        rateLimitPerMinute: number;
        rateLimitPerHour: number;
        maxTokensAllowed: number;
        activeTokensCount: number;
        totalCalls: number;
        successfulCalls: number;
        rateLimitedCalls: number;
        errorCalls: number;
        averageRpm: number;
        peakRpm: number;
        limitUtilizationPercent: number;
      }
    >();

    for (const s of relevantServices) {
      const effectiveRpm = user?.tier?.rateLimitPerMinute || s.rateLimitPerMinute || 60;
      const effectiveRph = user?.tier?.rateLimitPerHour || s.rateLimitPerHour || 1000;
      const activeTokCount = filteredTokens.filter((t) => t.serviceId === s.id && t.status === "ACTIVE").length;

      serviceMap.set(s.id, {
        serviceId: s.id,
        serviceName: s.name,
        serviceSlug: s.slug,
        rateLimitPerMinute: effectiveRpm,
        rateLimitPerHour: effectiveRph,
        maxTokensAllowed: s.maxTokensPerUser || 5,
        activeTokensCount: activeTokCount,
        totalCalls: 0,
        successfulCalls: 0,
        rateLimitedCalls: 0,
        errorCalls: 0,
        averageRpm: 0,
        peakRpm: 0,
        limitUtilizationPercent: 0,
      });
    }

    // Aggregate calls per service
    for (const l of userLogs) {
      const sEntry = serviceMap.get(l.serviceId);
      if (sEntry) {
        sEntry.totalCalls += 1;
        if (l.statusCode >= 200 && l.statusCode < 300) sEntry.successfulCalls += 1;
        else if (l.statusCode === 429) sEntry.rateLimitedCalls += 1;
        else if (l.statusCode >= 400) sEntry.errorCalls += 1;
      }
    }

    // Calculate RPM and utilization per service
    for (const sEntry of serviceMap.values()) {
      // Calculate average requests per minute during active period
      const avgRpm = Math.round((sEntry.totalCalls / windowMinutes) * 100) / 100;
      sEntry.averageRpm = avgRpm;
      // Estimate peak or utilization
      const utilPercent = sEntry.rateLimitPerMinute > 0
        ? Math.min(100, Math.round((avgRpm / sEntry.rateLimitPerMinute) * 1000) / 10)
        : 0;
      sEntry.limitUtilizationPercent = utilPercent;
    }

    const serviceBreakdown = Array.from(serviceMap.values()).sort((a, b) => b.totalCalls - a.totalCalls);

    // Calculate overall Limit Comparison
    const totalEffectiveLimitRpm = serviceBreakdown.reduce((acc, s) => acc + s.rateLimitPerMinute, 0) || 60;
    const avgCallsPerMin = Math.round((totalCalls / windowMinutes) * 100) / 100;
    const overallUtilization = totalEffectiveLimitRpm > 0
      ? Math.min(100, Math.round((avgCallsPerMin / totalEffectiveLimitRpm) * 1000) / 10)
      : 0;

    const limitComparison = {
      effectiveLimitPerMinute: selectedServiceId && serviceBreakdown[0]
        ? serviceBreakdown[0].rateLimitPerMinute
        : totalEffectiveLimitRpm,
      effectiveLimitPerHour: selectedServiceId && serviceBreakdown[0]
        ? serviceBreakdown[0].rateLimitPerHour
        : totalEffectiveLimitRpm * 60,
      averageRequestsPerMinute: avgCallsPerMin,
      totalRequests: totalCalls,
      rateLimitedRequests: rateLimitedCalls,
      utilizationPercentage: overallUtilization,
      headroomPercentage: Math.max(0, Math.round((100 - overallUtilization) * 10) / 10),
      throttleRatePercentage: totalCalls > 0 ? Math.round((rateLimitedCalls / totalCalls) * 1000) / 10 : 0,
      isThrottled: rateLimitedCalls > 0,
    };

    // Whitelisted addresses & Caller Origins
    const originMap = new Map<
      string,
      {
        origin: string;
        totalCalls: number;
        successfulCalls: number;
        rateLimitedCalls: number;
        errorCalls: number;
        percentage: number;
        isWhitelisted: boolean;
        lastActive: string | null;
      }
    >();

    // Collect all whitelisted origins across user's tokens
    const allWhitelisted = new Set<string>();
    for (const t of filteredTokens) {
      if (t.allowedOrigins && Array.isArray(t.allowedOrigins)) {
        for (const o of t.allowedOrigins) allWhitelisted.add(o.toLowerCase());
      }
    }

    for (const l of userLogs) {
      const o = l.origin || l.referer || l.ipAddress || "Direct / Local Client";
      const entry = originMap.get(o) || {
        origin: o,
        totalCalls: 0,
        successfulCalls: 0,
        rateLimitedCalls: 0,
        errorCalls: 0,
        percentage: 0,
        isWhitelisted: allWhitelisted.has(o.toLowerCase()),
        lastActive: null,
      };

      entry.totalCalls += 1;
      if (l.statusCode >= 200 && l.statusCode < 300) entry.successfulCalls += 1;
      else if (l.statusCode === 429) entry.rateLimitedCalls += 1;
      else if (l.statusCode >= 400) entry.errorCalls += 1;

      if (!entry.lastActive || new Date(l.timestamp) > new Date(entry.lastActive)) {
        entry.lastActive = new Date(l.timestamp).toISOString();
      }
      originMap.set(o, entry);
    }

    const topOrigins = Array.from(originMap.values())
      .sort((a, b) => b.totalCalls - a.totalCalls)
      .map((entry) => ({
        ...entry,
        percentage: totalCalls > 0 ? Math.round((entry.totalCalls / totalCalls) * 1000) / 10 : 0,
      }));

    // Tokens Activity Leaderboard
    const tokenUsageMap = new Map<string, { totalCalls: number; rateLimitedCalls: number; errorCalls: number }>();
    for (const l of userLogs) {
      const tStat = tokenUsageMap.get(l.tokenId) || { totalCalls: 0, rateLimitedCalls: 0, errorCalls: 0 };
      tStat.totalCalls += 1;
      if (l.statusCode === 429) tStat.rateLimitedCalls += 1;
      else if (l.statusCode >= 400) tStat.errorCalls += 1;
      tokenUsageMap.set(l.tokenId, tStat);
    }

    const tokenLeaderboard = filteredTokens.map((t) => {
      const s = allServices.find((svc) => svc.id === t.serviceId);
      const stats = tokenUsageMap.get(t.id) || { totalCalls: 0, rateLimitedCalls: 0, errorCalls: 0 };
      return {
        id: t.id,
        name: t.name,
        keyPrefix: t.keyPrefix,
        serviceId: t.serviceId,
        serviceName: s?.name || "Unknown Service",
        serviceSlug: s?.slug || "unknown",
        status: t.status,
        allowedOrigins: t.allowedOrigins || [],
        totalCalls: stats.totalCalls,
        rateLimitedCalls: stats.rateLimitedCalls,
        errorCalls: stats.errorCalls,
        lastUsedAt: t.lastUsedAt ? new Date(t.lastUsedAt).toISOString() : null,
        createdAt: new Date(t.createdAt).toISOString(),
      };
    }).sort((a, b) => b.totalCalls - a.totalCalls);

    // Time Series for Charting
    const numBuckets = period === "24h" ? 24 : period === "30d" ? 30 : 7;
    const bucketDurationMs = windowMs / numBuckets;
    const timeSeries = [];

    for (let i = numBuckets - 1; i >= 0; i--) {
      const bucketEnd = now - i * bucketDurationMs;
      const bucketStart = bucketEnd - bucketDurationMs;
      const bucketLogs = userLogs.filter((l) => {
        const t = new Date(l.timestamp).getTime();
        return t >= bucketStart && t < bucketEnd;
      });

      const total = bucketLogs.length;
      const success = bucketLogs.filter((l) => l.statusCode >= 200 && l.statusCode < 300).length;
      const rateLimited = bucketLogs.filter((l) => l.statusCode === 429).length;
      const error = bucketLogs.filter((l) => l.statusCode >= 400 && l.statusCode !== 429).length;

      const dateObj = new Date(bucketEnd);
      const label =
        period === "24h"
          ? `${dateObj.getHours().toString().padStart(2, "0")}:00`
          : `${dateObj.getMonth() + 1}/${dateObj.getDate()}`;

      timeSeries.push({
        label,
        timestamp: bucketEnd,
        total,
        success,
        rateLimited,
        error,
      });
    }

    return {
      period,
      selectedServiceId: selectedServiceId || "all",
      user: {
        id: user?.id,
        email: user?.email,
        name: user?.name,
        tier: user?.tier || { name: "Free Tier", rateLimitPerMinute: 60, rateLimitPerHour: 1000 },
      },
      summary: {
        totalCalls,
        successfulCalls,
        rateLimitedCalls,
        errorCalls,
        activeTokensCount: filteredTokens.filter((t) => t.status === "ACTIVE").length,
        totalTokensCount: filteredTokens.length,
        entitledServicesCount: relevantServices.length,
        successRatePercentage: totalCalls > 0 ? Math.round((successfulCalls / totalCalls) * 1000) / 10 : 100,
      },
      limitComparison,
      serviceBreakdown,
      topOrigins,
      tokenLeaderboard,
      timeSeries,
      servicesList: relevantServices.map((s) => ({ id: s.id, name: s.name, slug: s.slug })),
    };
  },
};
