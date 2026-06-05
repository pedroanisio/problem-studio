// Unit tests for the FRAME Phase 4 bibliographic parsers (pure, fixtures).
import { describe, it, expect } from "vitest";
import { parseArxivAtom, parsePubmedSummary } from "../../src/domain/bibliographic-import.js";

const ARXIV_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2401.00001v2</id>
    <published>2024-01-02T10:00:00Z</published>
    <title>On the Constancy of Light &amp; Other Tales</title>
    <summary>An abstract.</summary>
    <author><name>Jane Doe</name></author>
    <author><name>John Smith</name></author>
    <arxiv:doi>10.1234/example.doi</arxiv:doi>
    <arxiv:journal_ref>Journal of Examples 12 (2024) 1-10</arxiv:journal_ref>
    <link href="http://arxiv.org/abs/2401.00001v2" rel="alternate" type="text/html"/>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2402.99999v1</id>
    <published>2024-02-15T00:00:00Z</published>
    <title>A Preprint Without a DOI</title>
    <author><name>Ada Lovelace</name></author>
  </entry>
  <entry>
    <published>1999-01-01T00:00:00Z</published>
    <summary>no title → skipped</summary>
  </entry>
</feed>`;

describe("parseArxivAtom", () => {
  it("extracts entries, normalizing title/id/authors/doi/year and skipping title-less entries", () => {
    const works = parseArxivAtom(ARXIV_FEED);
    expect(works).toHaveLength(2); // the third entry has no title

    const [a, b] = works;
    expect(a.source).toBe("arxiv");
    expect(a.kind).toBe("preprint");
    expect(a.title).toBe("On the Constancy of Light & Other Tales"); // entity-decoded
    expect(a.externalId).toBe("arxiv:2401.00001"); // prefix + version stripped
    expect(a.authorsFreeText).toEqual(["Jane Doe", "John Smith"]);
    expect(a.doi).toBe("10.1234/example.doi");
    expect(a.year).toBe(2024);
    expect(a.venue).toContain("Journal of Examples");
    expect(a.url).toBe("http://arxiv.org/abs/2401.00001v2");

    expect(b.doi).toBeNull(); // no DOI
    expect(b.externalId).toBe("arxiv:2402.99999");
  });

  it("returns [] for empty / entryless input", () => {
    expect(parseArxivAtom("<feed></feed>")).toEqual([]);
    expect(parseArxivAtom("")).toEqual([]);
  });

  it("falls back to a title-derived id and nulls empty doi/journal_ref/url", () => {
    const works = parseArxivAtom(
      `<feed><entry><title>No ID Work</title><arxiv:doi></arxiv:doi><arxiv:journal_ref></arxiv:journal_ref></entry></feed>`,
    );
    expect(works).toHaveLength(1);
    expect(works[0].externalId).toBe("arxiv:No ID Work"); // no <id> → title-derived
    expect(works[0].doi).toBeNull(); // empty <arxiv:doi>
    expect(works[0].venue).toBeNull(); // empty <arxiv:journal_ref>
    expect(works[0].url).toBeNull(); // no <id>
  });
});

const PUBMED_JSON = {
  result: {
    uids: ["38000001", "38000002"],
    "38000001": {
      uid: "38000001",
      title: "A Clinical Study.",
      authors: [{ name: "Doe J" }, { name: "Smith A" }],
      pubdate: "2023 Dec 15",
      articleids: [
        { idtype: "pubmed", value: "38000001" },
        { idtype: "doi", value: "10.1000/clinical" },
      ],
      fulljournalname: "Journal of Medicine",
    },
    "38000002": {
      uid: "38000002",
      title: "",
      authors: [],
      pubdate: "2022",
    },
  },
};

describe("parsePubmedSummary", () => {
  it("maps esummary docs to works, taking the DOI article id and skipping title-less docs", () => {
    const works = parsePubmedSummary(PUBMED_JSON);
    expect(works).toHaveLength(1); // second doc has empty title
    const w = works[0];
    expect(w.source).toBe("pubmed");
    expect(w.kind).toBe("journal-article");
    expect(w.externalId).toBe("pubmed:38000001");
    expect(w.title).toBe("A Clinical Study.");
    expect(w.authorsFreeText).toEqual(["Doe J", "Smith A"]);
    expect(w.doi).toBe("10.1000/clinical");
    expect(w.year).toBe(2023);
    expect(w.venue).toBe("Journal of Medicine");
    expect(w.url).toBe("https://pubmed.ncbi.nlm.nih.gov/38000001/");
  });

  it("accepts a JSON string and returns [] for malformed input", () => {
    expect(parsePubmedSummary(JSON.stringify(PUBMED_JSON))).toHaveLength(1);
    expect(parsePubmedSummary("not json")).toEqual([]);
    expect(parsePubmedSummary({})).toEqual([]);
    expect(parsePubmedSummary(null)).toEqual([]);
  });

  it("handles docs with missing optional fields (no authors/articleids; source as venue; missing doc skipped)", () => {
    const works = parsePubmedSummary({
      result: {
        uids: ["1", "2"], // uid "2" has no doc → skipped
        "1": { uid: "1", title: "Minimal record.", pubdate: "2020", source: "Short Journal" },
      },
    });
    expect(works).toHaveLength(1);
    expect(works[0].authorsFreeText).toEqual([]); // no authors array
    expect(works[0].doi).toBeNull(); // no articleids
    expect(works[0].venue).toBe("Short Journal"); // falls back to `source`
    expect(works[0].year).toBe(2020);
  });

  it("returns [] when result carries no uids array", () => {
    expect(parsePubmedSummary({ result: { foo: "bar" } })).toEqual([]);
  });

  it("skips a non-string title, drops non-string author names, and nulls a missing venue", () => {
    const works = parsePubmedSummary({
      result: {
        uids: ["1", "2"],
        "1": { uid: "1", title: 12345, pubdate: "2021" }, // non-string title → skipped
        "2": { uid: "2", title: "Kept.", authors: [{ name: 99 }, { name: "Real Name" }], pubdate: "2021" }, // no venue at all
      },
    });
    expect(works).toHaveLength(1);
    expect(works[0].title).toBe("Kept.");
    expect(works[0].authorsFreeText).toEqual(["Real Name"]); // numeric name dropped
    expect(works[0].venue).toBeNull(); // no fulljournalname / source
  });
});
