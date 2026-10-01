import Image from "next/image";

/**
 * Daywalker emblem. Source PNGs live in public/brand (64/128/192/512 px).
 */
export function BrandLogo({ size = 36, className = "", priority = false }: { size?: number; className?: string; priority?: boolean }) {
  return (
    <Image
      src={size > 96 ? "/brand/logo-512.png" : "/brand/logo-128.png"}
      alt="Daywalker"
      width={size}
      height={size}
      priority={priority}
      className={`shrink-0 drop-shadow-md ${className}`}
    />
  );
}
