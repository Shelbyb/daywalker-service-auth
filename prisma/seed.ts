import { PrismaClient, Role, TokenStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "crypto";

const prisma = new PrismaClient();

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/**
 * DEMO DATA ONLY. Creates sample tiers, services, users with well-known
 * passwords, and a wildcard-scope client credential with a published secret.
 *
 * This never runs automatically. Run it explicitly with `npm run db:seed`.
 * It refuses to run when NODE_ENV=production unless --force is passed.
 */
async function main() {
  if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
    console.error(
      "❌ Refusing to seed demo data with NODE_ENV=production (it creates accounts with public passwords). " +
        "Pass --force if you really mean it."
    );
    process.exit(1);
  }

  console.log("🌱 Seeding database with DEMO data...");

  // 1. Create Tiers
  const freeTier = await prisma.tier.upsert({
    where: { slug: "free" },
    update: {
      name: "Free Tier",
      description: "Default free access tier for testing and personal development.",
      price: 0,
      billingFrequency: "FREE",
      rateLimitPerMinute: 60,
      rateLimitPerHour: 1000,
      maxTokensPerUser: 5,
      isDefault: true,
    },
    create: {
      name: "Free Tier",
      slug: "free",
      description: "Default free access tier for testing and personal development.",
      price: 0,
      billingFrequency: "FREE",
      rateLimitPerMinute: 60,
      rateLimitPerHour: 1000,
      maxTokensPerUser: 5,
      isDefault: true,
    },
  });

  const premiumTier = await prisma.tier.upsert({
    where: { slug: "premium" },
    update: {
      name: "Premium Tier",
      description: "Higher throughput and expanded key limits for production applications.",
      price: 29.0,
      billingFrequency: "MONTHLY",
      rateLimitPerMinute: 300,
      rateLimitPerHour: 6000,
      maxTokensPerUser: 15,
      isDefault: false,
    },
    create: {
      name: "Premium Tier",
      slug: "premium",
      description: "Higher throughput and expanded key limits for production applications.",
      price: 29.0,
      billingFrequency: "MONTHLY",
      rateLimitPerMinute: 300,
      rateLimitPerHour: 6000,
      maxTokensPerUser: 15,
      isDefault: false,
    },
  });

  const turboTier = await prisma.tier.upsert({
    where: { slug: "turbo-user" },
    update: {
      name: "Turbo User",
      description: "Ultra-fast burst rate limits and exclusive access to high-compute microservices.",
      price: 99.0,
      billingFrequency: "MONTHLY",
      rateLimitPerMinute: 1200,
      rateLimitPerHour: 25000,
      maxTokensPerUser: 50,
      isDefault: false,
    },
    create: {
      name: "Turbo User",
      slug: "turbo-user",
      description: "Ultra-fast burst rate limits and exclusive access to high-compute microservices.",
      price: 99.0,
      billingFrequency: "MONTHLY",
      rateLimitPerMinute: 1200,
      rateLimitPerHour: 25000,
      maxTokensPerUser: 50,
      isDefault: false,
    },
  });

  console.log("✅ Tiers seeded: Free, Premium, Turbo User");

  // 2. Create Users with Tiers
  const adminPasswordHash = await bcrypt.hash("AdminPassword123!", 10);
  const userPasswordHash = await bcrypt.hash("UserPassword123!", 10);

  const admin = await prisma.user.upsert({
    where: { email: "admin@platform.local" },
    update: { passwordHash: adminPasswordHash, role: Role.ADMIN, tierId: turboTier.id },
    create: {
      email: "admin@platform.local",
      name: "Platform Administrator",
      passwordHash: adminPasswordHash,
      emailVerifiedAt: new Date(),
      role: Role.ADMIN,
      tierId: turboTier.id,
    },
  });

  const devUser = await prisma.user.upsert({
    where: { email: "developer@company.com" },
    update: { passwordHash: userPasswordHash, role: Role.USER, tierId: freeTier.id },
    create: {
      email: "developer@company.com",
      name: "Alex Developer",
      passwordHash: userPasswordHash,
      emailVerifiedAt: new Date(),
      role: Role.USER,
      tierId: freeTier.id,
    },
  });

  const partnerUser = await prisma.user.upsert({
    where: { email: "client@partner.org" },
    update: { passwordHash: userPasswordHash, role: Role.USER, tierId: premiumTier.id },
    create: {
      email: "client@partner.org",
      name: "Sarah Partner",
      passwordHash: userPasswordHash,
      emailVerifiedAt: new Date(),
      role: Role.USER,
      tierId: premiumTier.id,
    },
  });

  console.log("✅ Users seeded with tiers:", admin.email, devUser.email, partnerUser.email);

  // 3. Create Services with Tier links and Key Limits
  const services = [
    {
      name: "Fast Geo IP API",
      slug: "fast-geo-ip",
      description: "Ultra-fast IP geolocation, ISP detection, and ASN intelligence provider.",
      rateLimitPerMinute: 120,
      rateLimitPerHour: 3000,
      maxTokensPerUser: 5,
      isExclusiveTier: false,
      isActive: true,
      tiers: { connect: [{ id: freeTier.id }, { id: premiumTier.id }, { id: turboTier.id }] },
    },
    {
      name: "Premium Font CDN",
      slug: "premium-font-cdn",
      description: "High-speed custom typography optimization and dynamic font subsetting.",
      rateLimitPerMinute: 300,
      rateLimitPerHour: 6000,
      maxTokensPerUser: 10,
      isExclusiveTier: false,
      isActive: true,
      tiers: { connect: [{ id: freeTier.id }, { id: premiumTier.id }, { id: turboTier.id }] },
    },
    {
      name: "PDF Generation Utility",
      slug: "pdf-generator",
      description: "Serverless high-fidelity HTML-to-PDF invoice and document rendering engine.",
      rateLimitPerMinute: 30,
      rateLimitPerHour: 600,
      maxTokensPerUser: 5,
      isExclusiveTier: false,
      isActive: true,
      tiers: { connect: [{ id: freeTier.id }, { id: premiumTier.id }, { id: turboTier.id }] },
    },
    {
      name: "Scraper Shield Gateway",
      slug: "scraper-shield",
      description: "Anti-bot proxy and scraping defense gateway for e-commerce catalog protection (Exclusive to Turbo Tier).",
      rateLimitPerMinute: 60,
      rateLimitPerHour: 1200,
      maxTokensPerUser: 25,
      isExclusiveTier: true,
      isActive: true,
      tiers: { connect: [{ id: turboTier.id }] },
    },
  ];

  const createdServices: Record<string, { id: string; slug: string }> = {};

  for (const s of services) {
    const { tiers, ...serviceData } = s;
    const service = await prisma.service.upsert({
      where: { slug: s.slug },
      update: {
        name: serviceData.name,
        description: serviceData.description,
        rateLimitPerMinute: serviceData.rateLimitPerMinute,
        rateLimitPerHour: serviceData.rateLimitPerHour,
        maxTokensPerUser: serviceData.maxTokensPerUser,
        isExclusiveTier: serviceData.isExclusiveTier,
        isActive: serviceData.isActive,
        tiers,
      },
      create: {
        ...serviceData,
        tiers,
      },
    });
    createdServices[s.slug] = { id: service.id, slug: service.slug };
  }

  console.log("✅ Services seeded:", Object.keys(createdServices).join(", "));

  // 3. Create User Entitlements
  // Alex has fast-geo-ip and pdf-generator
  await prisma.userEntitlement.upsert({
    where: {
      userId_serviceId: {
        userId: devUser.id,
        serviceId: createdServices["fast-geo-ip"].id,
      },
    },
    update: {},
    create: {
      userId: devUser.id,
      serviceId: createdServices["fast-geo-ip"].id,
    },
  });

  await prisma.userEntitlement.upsert({
    where: {
      userId_serviceId: {
        userId: devUser.id,
        serviceId: createdServices["pdf-generator"].id,
      },
    },
    update: {},
    create: {
      userId: devUser.id,
      serviceId: createdServices["pdf-generator"].id,
    },
  });

  // Sarah has premium-font-cdn
  await prisma.userEntitlement.upsert({
    where: {
      userId_serviceId: {
        userId: partnerUser.id,
        serviceId: createdServices["premium-font-cdn"].id,
      },
    },
    update: {},
    create: {
      userId: partnerUser.id,
      serviceId: createdServices["premium-font-cdn"].id,
    },
  });

  console.log("✅ Entitlements seeded.");

  // 4. Create Pre-seeded API Tokens for Alex and Admin
  const sampleTokens = [
    {
      name: "Production Geo Backend",
      rawToken: "srv_live_demo111111111111111111111111111111111111111111111111111111111111",
      userId: devUser.id,
      serviceId: createdServices["fast-geo-ip"].id,
    },
    {
      name: "Staging PDF Invoicer",
      rawToken: "srv_live_demo222222222222222222222222222222222222222222222222222222222222",
      userId: devUser.id,
      serviceId: createdServices["pdf-generator"].id,
    },
    {
      name: "Admin Master Diagnostics",
      rawToken: "srv_live_admin9999999999999999999999999999999999999999999999999999999999",
      userId: admin.id,
      serviceId: createdServices["fast-geo-ip"].id,
    },
  ];

  for (const t of sampleTokens) {
    const hash = hashToken(t.rawToken);
    const keyPrefix = `${t.rawToken.substring(0, 15)}...`;

    const tokenRecord = await prisma.apiToken.upsert({
      where: { tokenHash: hash },
      update: { name: t.name, status: TokenStatus.ACTIVE },
      create: {
        name: t.name,
        keyPrefix,
        tokenHash: hash,
        userId: t.userId,
        serviceId: t.serviceId,
        status: TokenStatus.ACTIVE,
        lastUsedAt: new Date(),
      },
    });

    // Add some sample token usage logs with origins
    const now = Date.now();
    const sampleOrigins = [
      "https://dashboard.daywalker.dev",
      "https://partner.org",
      "https://api.myapp.com",
      "http://localhost:3000",
      "https://cdn.partner.org",
    ];

    for (let i = 0; i < 5; i++) {
      await prisma.tokenUsageLog.create({
        data: {
          tokenId: tokenRecord.id,
          serviceId: t.serviceId,
          statusCode: 200,
          origin: sampleOrigins[i % sampleOrigins.length],
          referer: sampleOrigins[i % sampleOrigins.length] + "/docs",
          ipAddress: `192.168.1.${10 + i}`,
          userAgent: "Mozilla/5.0 (Node.js SDK)",
          timestamp: new Date(now - i * 3600 * 1000),
        },
      });
    }
  }

  // 5. Create Client Credentials
  const masterSecret = "sec_live_adminmastersecret20260929";
  const masterSecretHash = hashToken(masterSecret);
  const masterCred = await prisma.clientCredential.upsert({
    where: { clientId: "client_live_adminmaster" },
    update: {
      clientSecretHash: masterSecretHash,
      scopes: ["*"],
      allowedOrigins: [],
      status: TokenStatus.ACTIVE,
    },
    create: {
      clientId: "client_live_adminmaster",
      clientSecretHash: masterSecretHash,
      secretPrefix: "sec_live_adminm...",
      name: "Master Admin API Client",
      description: "Default full-access administrative client credentials with wildcard permissions.",
      scopes: ["*"],
      allowedOrigins: [],
      status: TokenStatus.ACTIVE,
      rateLimitPerMinute: 600,
      rateLimitPerHour: 20000,
    },
  });

  const partnerSecret = "sec_live_partnerintegrationsecret";
  const partnerSecretHash = hashToken(partnerSecret);
  const partnerCred = await prisma.clientCredential.upsert({
    where: { clientId: "client_live_partnersdk" },
    update: {
      clientSecretHash: partnerSecretHash,
      scopes: ["services:read", "tokens:validate", "analytics:read"],
      allowedOrigins: ["https://partner.org", "https://*.partner.org"],
      status: TokenStatus.ACTIVE,
    },
    create: {
      clientId: "client_live_partnersdk",
      clientSecretHash: partnerSecretHash,
      secretPrefix: "sec_live_partne...",
      name: "Partner Microservices Integration",
      description: "Scoped credentials for automated font cdn and geo verification services.",
      scopes: ["services:read", "tokens:validate", "analytics:read"],
      allowedOrigins: ["https://partner.org", "https://*.partner.org"],
      status: TokenStatus.ACTIVE,
      rateLimitPerMinute: 300,
      rateLimitPerHour: 6000,
    },
  });

  // Seed sample client credential logs
  const now = Date.now();
  for (let i = 0; i < 8; i++) {
    await prisma.clientCredentialUsageLog.create({
      data: {
        credentialId: i % 2 === 0 ? masterCred.id : partnerCred.id,
        endpoint: i % 2 === 0 ? "/api/v1/services" : "/api/v1/tokens/validate",
        method: "GET",
        statusCode: 200,
        origin: i % 2 === 0 ? "https://dashboard.daywalker.dev" : "https://partner.org",
        ipAddress: "10.0.0.1",
        userAgent: "Daywalker-Client-SDK/1.0",
        latencyMs: 14 + i * 2,
        timestamp: new Date(now - i * 1800 * 1000),
      },
    });
  }

  console.log("✅ Client credentials and usage logs seeded.");
  console.log("🎉 Seed finished successfully!");
}

main()
  .catch((e) => {
    console.error("❌ Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
