/** One guide at /docs/<slug>. `#` headings are the page's sections; `¦` stands for a backtick in bodies (see `md`). */
export interface DocPage {
  slug: string;
  title: string;
  description: string;
  group: DocGroup;
  body: string;
  /** Swagger tag on /docs/api that documents the same endpoints. */
  apiTag?: string;
}

export const DOC_GROUPS = ["Getting started", "Token validation", "Authentication", "Operations"] as const;
export type DocGroup = (typeof DOC_GROUPS)[number];

/** Lets bodies use backticks without escaping: write ¦ instead. */
export const md = (s: string) => s.replace(/¦/g, "`").replace(/¡/g, "$");

export const HOST = "https://auth.daywalker.dev";
