/**
 * Public base URL for crawler-facing files (robots, sitemap, canonical links).
 *
 * Deliberately not `getAppUrl()`: that throws when NEXT_PUBLIC_APP_URL is missing in production,
 * and a missing env var must not take down the site's metadata. Mirrors `metadataBase` in
 * src/app/layout.tsx, with no trailing slash.
 */
export const siteUrl = (): string => (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
