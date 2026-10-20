import type { MetadataRoute } from "next";
import { DOC_PAGES } from "@/lib/docs/pages";
import { siteUrl } from "@/lib/site-url";

/**
 * Every public page. The guide list is generated from DOC_PAGES rather than hardcoded, so adding a
 * guide cannot leave the sitemap stale.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const lastModified = new Date();

  return [
    { url: `${base}/`, lastModified, changeFrequency: "monthly", priority: 1 },
    { url: `${base}/docs`, lastModified, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/docs/api`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    ...DOC_PAGES.map((page) => ({
      url: `${base}/docs/${page.slug}`,
      lastModified,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    { url: `${base}/status`, lastModified, changeFrequency: "daily" as const, priority: 0.5 },
  ];
}
