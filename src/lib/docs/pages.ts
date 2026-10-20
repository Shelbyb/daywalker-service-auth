import { markdownSections } from "./markdown";
import { DOC_GROUPS, type DocGroup, type DocPage } from "./types";
import { gettingStarted } from "./guides/getting-started";
import { concepts } from "./guides/concepts";
import { validatingTokens } from "./guides/validating-tokens";
import { multipleServices } from "./guides/multiple-services";
import { rateLimits } from "./guides/rate-limits";
import { callerAllowlists } from "./guides/caller-allowlists";
import { clientCredentials } from "./guides/client-credentials";
import { requestSigning } from "./guides/request-signing";
import { configBundles } from "./guides/config-bundles";
import { serviceLifecycle } from "./guides/service-lifecycle";
import { billingAndEntitlements } from "./guides/billing-and-entitlements";
import { errorCodes } from "./guides/error-codes";
import { troubleshooting } from "./guides/troubleshooting";

export { DOC_GROUPS };
export type { DocGroup, DocPage };

/** Every guide, in reading order. Each body lives in its own module under ./guides. */
export const DOC_PAGES: DocPage[] = [
  gettingStarted,
  concepts,
  validatingTokens,
  multipleServices,
  rateLimits,
  callerAllowlists,
  clientCredentials,
  requestSigning,
  configBundles,
  serviceLifecycle,
  billingAndEntitlements,
  errorCodes,
  troubleshooting,
];

export const getDocPage = (slug: string) => DOC_PAGES.find((p) => p.slug === slug);

export function docNavigation(): { group: DocGroup; pages: DocPage[] }[] {
  return DOC_GROUPS.map((group) => ({ group, pages: DOC_PAGES.filter((p) => p.group === group) })).filter(
    (g) => g.pages.length > 0,
  );
}

export function docNeighbors(slug: string): { prev?: DocPage; next?: DocPage } {
  const ordered = docNavigation().flatMap((g) => g.pages);
  const i = ordered.findIndex((p) => p.slug === slug);
  return i < 0 ? {} : { prev: ordered[i - 1], next: ordered[i + 1] };
}

export const docSections = (page: DocPage) => markdownSections(page.body);
