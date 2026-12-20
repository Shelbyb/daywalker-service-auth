"use client";
import Image from "next/image";

/**
 * Optimized logo for the hosted storefront. Only renders inside a Next.js app, so embeds don't use it.
 * The logo sits at the top of the page, so it loads with priority; the blurred placeholder shows while it loads.
 */
export function StorefrontLogo({ src, blurDataUrl }: { src: string; blurDataUrl?: string | null }) {
  // AVIF/WebP, responsive sizes. The logo's host is allow-listed in next.config.ts.
  return (
    <Image
      src={src}
      alt=""
      width={160}
      height={160}
      sizes="160px"
      priority
      placeholder={blurDataUrl ? "blur" : "empty"}
      blurDataURL={blurDataUrl ?? undefined}
      className="sf-logo"
      style={{ height: "auto", width: "auto", maxWidth: 160, maxHeight: 160 }}
    />
  );
}
