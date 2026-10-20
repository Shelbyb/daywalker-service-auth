import { ImageResponse } from "next/og";

/**
 * Share image for every page that does not define its own. The 512px square logo looked wrong
 * cropped to 1.91:1, so this renders a proper landscape card instead. `next/og` ships with Next.
 */
export const alt = "Daywalker ServiceAuth — API token issuance, validation and rate limiting";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(135deg, #020617 0%, #0f172a 55%, #1e1b4b 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20, color: "#818cf8", fontSize: 30, letterSpacing: 2 }}>
          <div style={{ width: 20, height: 20, borderRadius: 999, background: "#818cf8" }} />
          DAYWALKER
        </div>
        <div style={{ marginTop: 28, fontSize: 76, fontWeight: 700, lineHeight: 1.1 }}>
          Service authorization &amp; token platform
        </div>
        <div style={{ marginTop: 28, fontSize: 32, color: "#94a3b8", lineHeight: 1.4 }}>
          Issue API tokens, validate them from anywhere, and enforce entitlements and rate limits.
        </div>
        <div style={{ marginTop: 44, fontSize: 28, color: "#64748b" }}>auth.daywalker.dev/docs</div>
      </div>
    ),
    size
  );
}
