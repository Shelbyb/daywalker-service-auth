/**
 * Application-level style presets. One preset is chosen per application and every storefront page
 * (pricing, sign-in, checkout, order complete) reads it, so the pages stay uniform. The creator's
 * colors still apply on top. The preset names are stored in the database and must match the
 * `data-style` selectors in storefront.css.
 */
export const STYLE_PRESETS = ["modern", "classic", "minimal", "dark"] as const;
export type StylePreset = (typeof STYLE_PRESETS)[number];
export const DEFAULT_STYLE_PRESET: StylePreset = "modern";

export const STYLE_PRESET_LABELS: Record<StylePreset, { name: string; description: string }> = {
  modern: { name: "Modern", description: "Rounded corners, soft shadows, one accent color." },
  classic: { name: "Classic", description: "Serif type, square corners, warm paper background." },
  minimal: { name: "Minimal", description: "Hairline borders, square corners, black and white." },
  dark: { name: "Dark", description: "Dark surfaces with a bright accent." },
};

export function isStylePreset(value: unknown): value is StylePreset {
  return typeof value === "string" && (STYLE_PRESETS as readonly string[]).includes(value);
}

/** The preset to render: a stored value when it is valid, otherwise the default. */
export function resolveStylePreset(value: unknown): StylePreset {
  return isStylePreset(value) ? value : DEFAULT_STYLE_PRESET;
}
