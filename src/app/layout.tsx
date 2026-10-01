import type { Metadata } from "next";
import { connection } from "next/server";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
  title: "Service Authorization & Token Platform",
  applicationName: "Daywalker ServiceAuth",
  description: "Multi-tenant API token issuance, entitlement management, and rate limiting platform.",
  // favicon.ico, icon.png and apple-icon.png in src/app are linked automatically
  openGraph: {
    title: "Daywalker ServiceAuth",
    description: "Multi-tenant API token issuance, entitlement management, and rate limiting platform.",
    images: [{ url: "/brand/logo-512.png", width: 512, height: 512, alt: "Daywalker" }],
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Render per request so Next.js can apply the CSP nonce from middleware
  await connection();
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-slate-950 text-slate-50 antialiased">
        {children}
      </body>
    </html>
  );
}
