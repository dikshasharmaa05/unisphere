import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/env", () => ({ siteUrl: () => "https://j.example" }));
const { breadcrumbLd, ldJson, metaDescription } = await import("./jsonld");

describe("seo helpers", () => {
  it("breadcrumbs", () => {
    const b = breadcrumbLd([["Home", "/"], ["Archive", "/archive"]]);
    expect(b.itemListElement[1]).toEqual({ "@type": "ListItem", position: 2, name: "Archive", item: "https://j.example/archive" });
  });
  it("ld+json escapes <", () => expect(ldJson({ a: "</script>" })).toBe('{"a":"\\u003c/script>"}'));
  it("meta descriptions cut on a word and stay short", () => {
    const d = metaDescription("word ".repeat(80));
    expect(d.length).toBeLessThanOrEqual(158);
    expect(d.endsWith("word…")).toBe(true);
    expect(metaDescription("Short\n text.")).toBe("Short text.");
  });
});
