/** Maximum length of a display name, in characters, after trimming. */
export const MAX_NAME_LENGTH = 100;

/** Trims a display name and collapses runs of whitespace to one space. */
export function normalizeDisplayName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

/** Whether a normalized name fits the length limit. */
export function isNameWithinLimit(normalized: string): boolean {
  return normalized.length <= MAX_NAME_LENGTH;
}
