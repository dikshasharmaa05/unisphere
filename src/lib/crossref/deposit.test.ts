import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { buildDeposit, crossrefTimestamp, depositWarnings, licenceUrl, suggestDoi, type DepositArticle } from "./deposit";

const base: DepositArticle = {
  id: "a1",
  doi: "10.99999/unisphere.2026.00001",
  url: "https://journal.example/articles/sleep",
  title: "Sleep & memory <in> “adolescents”",
  abstract: "First paragraph.\n\nSecond paragraph with a \u0007 control char.",
  published_at: "2026-11-23T10:00:00Z",
  paper_no: 1,
  first_page: 5,
  last_page: 14,
  licence: "CC BY 4.0",
  authors: [
    { full_name: "Zoë van der Berg", affiliation: "University of Lund", affiliation_ror: "https://ror.org/012a77v79", orcid: "0000-0002-1825-0097" },
    { full_name: "Plato", affiliation: null, affiliation_ror: null, orcid: "bad" },
  ],
  issue: { volume: 1, number: 3, published_at: "2026-11-01T00:00:00Z" },
};

const parse = (xml: string) => {
  const errors: string[] = [];
  const doc = new DOMParser({ errorHandler: { warning: () => {}, error: (m: string) => errors.push(m), fatalError: (m: string) => errors.push(m) } }).parseFromString(xml, "text/xml");
  return { doc, errors };
};
const NS = "http://www.crossref.org/schema/5.3.1";

describe("Crossref deposit XML", () => {
  const xml = buildDeposit([base, { ...base, id: "a2", doi: "10.99999/x.2", paper_no: 2, issue: null, first_page: null, last_page: null, licence: null, authors: [] }], { batchId: "unisphere-test-1", now: new Date("2026-12-01T12:34:56.789Z") });
  const { doc, errors } = parse(xml);

  it("is well-formed XML in the 5.3.1 namespace", () => {
    expect(errors).toEqual([]);
    expect(doc.documentElement.namespaceURI).toBe(NS);
    expect(doc.documentElement.getAttribute("version")).toBe("5.3.1");
  });
  it("head: batch id + 17-digit timestamp", () => {
    expect(doc.getElementsByTagName("doi_batch_id")[0]!.textContent).toBe("unisphere-test-1");
    expect(doc.getElementsByTagName("timestamp")[0]!.textContent).toBe("20261201123456789");
    expect(crossrefTimestamp(new Date("2026-01-02T03:04:05.006Z"))).toBe("20260102030405006");
  });
  it("one <journal> per issue, online-first last", () => {
    const journals = doc.getElementsByTagName("journal");
    expect(journals.length).toBe(2);
    expect(journals[0]!.getElementsByTagName("issue")[0]!.textContent).toBe("3");
    expect(journals[1]!.getElementsByTagName("journal_issue").length).toBe(0);
  });
  it("escapes titles, splits names, keeps particles, validates ORCID/ROR", () => {
    expect(doc.getElementsByTagName("title")[0]!.textContent).toBe("Sleep & memory <in> “adolescents”");
    const people = doc.getElementsByTagName("person_name");
    expect(people[0]!.getAttribute("sequence")).toBe("first");
    expect(people[0]!.getElementsByTagName("given_name")[0]!.textContent).toBe("Zoë");
    expect(people[0]!.getElementsByTagName("surname")[0]!.textContent).toBe("van der Berg");
    expect(people[0]!.getElementsByTagName("ORCID")[0]!.textContent).toBe("https://orcid.org/0000-0002-1825-0097");
    expect(people[0]!.getElementsByTagName("institution_id")[0]!.textContent).toBe("https://ror.org/012a77v79");
    expect(people[1]!.getAttribute("sequence")).toBe("additional");
    expect(people[1]!.getElementsByTagName("given_name").length).toBe(0);
    expect(people[1]!.getElementsByTagName("ORCID").length).toBe(0);
  });
  it("abstract paragraphs (JATS), control chars removed", () => {
    const ps = doc.getElementsByTagNameNS("http://www.ncbi.nlm.nih.gov/JATS1", "p");
    expect(ps.length).toBe(4); // 2 per article
    expect(ps[1]!.textContent).toBe("Second paragraph with a  control char.");
  });
  it("dates, pages, article number, licence, doi_data", () => {
    const art = doc.getElementsByTagName("journal_article")[0]!;
    const pd = art.getElementsByTagName("publication_date")[0]!;
    expect([pd.getElementsByTagName("year")[0]!.textContent, pd.getElementsByTagName("month")[0]!.textContent, pd.getElementsByTagName("day")[0]!.textContent]).toEqual(["2026", "11", "23"]);
    expect(art.getElementsByTagName("first_page")[0]!.textContent).toBe("5");
    expect(art.getElementsByTagName("item_number")[0]!.textContent).toBe("1");
    expect(art.getElementsByTagNameNS("http://www.crossref.org/AccessIndicators.xsd", "license_ref")[0]!.textContent).toBe("https://creativecommons.org/licenses/by/4.0/");
    expect(art.getElementsByTagName("doi")[0]!.textContent).toBe("10.99999/unisphere.2026.00001");
    expect(art.getElementsByTagName("resource")[0]!.textContent).toBe("https://journal.example/articles/sleep");
    const second = doc.getElementsByTagName("journal_article")[1]!;
    expect(second.getElementsByTagName("pages").length).toBe(0);
    expect(second.getElementsByTagName("contributors").length).toBe(0);
  });
  it("element order inside journal_article follows the schema", () => {
    const art = doc.getElementsByTagName("journal_article")[0]!;
    const names: string[] = [];
    for (let n = art.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) names.push((n as Element).localName);
    expect(names).toEqual(["titles", "contributors", "abstract", "publication_date", "pages", "publisher_item", "program", "doi_data"]);
  });
  it("refuses an empty batch", () => expect(() => buildDeposit([], { batchId: "x" })).toThrow());
});

describe("helpers", () => {
  it("licence URLs", () => {
    expect(licenceUrl("CC BY 4.0")).toBe("https://creativecommons.org/licenses/by/4.0/");
    expect(licenceUrl("[CC BY-NC-SA 4.0]")).toBe("https://creativecommons.org/licenses/by-nc-sa/4.0/");
    expect(licenceUrl("CC0")).toBe("https://creativecommons.org/publicdomain/zero/1.0/");
    expect(licenceUrl("All rights reserved")).toBeNull();
  });
  it("placeholders block DOI suggestions and produce warnings", () => {
    expect(suggestDoi(7, "2026-01-01T00:00:00Z")).toBeNull(); // journal.doiPrefix is a placeholder in this repo
    const w = depositWarnings([{ id: "a", doi: "10.1/x", title: "T" }]);
    expect(w.some((m) => m.includes("DOI prefix"))).toBe(true);
    expect(w.some((m) => m.includes("ISSN"))).toBe(true);
  });
});
