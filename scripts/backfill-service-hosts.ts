/**
 * Gives every existing service without a generated address one, e.g. sonalyze-blue-birds.playground.daywalker.host.
 * Safe to re-run: services that already have an address are skipped.
 *
 *   npx tsx scripts/backfill-service-hosts.ts
 */
import { prisma } from "../src/lib/prisma";
import { uniqueServiceHostSlug } from "../src/lib/hosted-domains";

async function main() {
  const services = await prisma.service.findMany({ where: { hostedSlug: null }, select: { id: true, slug: true } });
  for (const service of services) {
    const hostedSlug = await uniqueServiceHostSlug(service.slug);
    await prisma.service.update({ where: { id: service.id }, data: { hostedSlug } });
    console.log(`${service.slug} -> ${hostedSlug}`);
  }
  console.log(`Backfilled ${services.length} service(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
