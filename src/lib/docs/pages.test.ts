import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DOC_GROUPS, DOC_PAGES, docNeighbors, docSections } from "./pages";
import { parseMarkdown } from "./markdown";
import { userOpenApiSpec } from "../swagger";

describe("user docs pages", () => {
  it("ships every guide, each in a known group", () => {
    assert.equal(DOC_PAGES.length, 13);
    for (const page of DOC_PAGES) {
      assert(DOC_GROUPS.includes(page.group), `${page.slug}: unknown group ${page.group}`);
      assert(page.title.length > 0 && page.description.length > 0, page.slug);
    }
  });

  it("has unique slugs that never shadow /docs/api", () => {
    const slugs = DOC_PAGES.map((p) => p.slug);
    assert.equal(new Set(slugs).size, slugs.length);
    assert(!slugs.includes("api"));
  });

  it("links only to existing guides", () => {
    const slugs = new Set(DOC_PAGES.map((p) => p.slug));
    for (const page of DOC_PAGES) {
      for (const m of page.body.matchAll(/\]\(\/docs\/([a-z-]+)[^)]*\)/g)) {
        assert(m[1] === "api" || slugs.has(m[1]), `${page.slug} links to unknown /docs/${m[1]}`);
      }
    }
  });

  it("points each page at a real Swagger tag", () => {
    const tags = new Set(Object.values(userOpenApiSpec.paths).flatMap((p: any) => Object.values(p).flatMap((o: any) => o.tags ?? [])));
    for (const page of DOC_PAGES) assert(!page.apiTag || tags.has(page.apiTag), `${page.slug}: unknown tag ${page.apiTag}`);
  });

  it("parses sections, tables and code fences", () => {
    for (const page of DOC_PAGES) {
      assert(docSections(page).length > 0, page.slug);
      assert(!page.body.includes("¦"), `${page.slug} has an unreplaced backtick marker`);
    }
    const blocks = parseMarkdown("# T\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```bash\n# not a heading\n```\n");
    assert.deepEqual(blocks.map((b) => b.t), ["h", "table", "code"]);
  });

  it("chains previous and next", () => {
    assert.equal(docNeighbors(DOC_PAGES[0].slug).prev, undefined);
    assert.equal(docNeighbors(DOC_PAGES[0].slug).next?.slug, DOC_PAGES[1].slug);
  });
});
