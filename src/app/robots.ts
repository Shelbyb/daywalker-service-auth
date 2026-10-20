import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/**
 * Crawlers are welcome on the marketing and documentation surfaces and nowhere else: the API is
 * not useful to index, and the dashboard routes are behind authentication anyway.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/admin", "/account", "/tokens", "/login", "/signup", "/reset-password", "/verify-email"],
      },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
