import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Regression tests for the doc-drift guards added after the 2026-07-23
 * doc-hygiene audit. Each guard closes a drift class that shipped past CI:
 *
 *   1. checkDocumentedPorts — commit 37b2b05 changed the compose publish from
 *      8080:8080 to 8086:8080. README.md, scripts/README.md and two Python CLI
 *      defaults kept saying 8080. CI was green.
 *   2. checkLineCitations — src/application/tenancy/routes.ts grew 455 -> 1060
 *      lines in commit 7074064, silently invalidating all four
 *      `tenancy/routes.ts:NNN` citations in docs/product/product-features-and-tiering.md.
 *   3. projectDocs breadth — the guard read README.md + docs/** only, so
 *      scripts/README.md (273 lines of copy-pasteable CLI) was unguarded, which
 *      is precisely why its drift survived.
 */

describe("documented port drift", () => {
  it("keeps documented ports aligned with docker-compose.yml", async () => {
    const { checkDocumentedPorts, projectDocs } = await import("../../scripts/check-doc-drift.mjs");

    const problems = checkDocumentedPorts({
      composeText: readFileSync("docker-compose.yml", "utf8"),
      docs: projectDocs(process.cwd()).map((file) => ({ file, text: readFileSync(file, "utf8") })),
      devPort: "8080",
    });

    expect(problems).toEqual([]);
  });

  it("reproduces the 37b2b05 drift: compose moved to 8086, docs still say 8080", async () => {
    const { checkDocumentedPorts } = await import("../../scripts/check-doc-drift.mjs");

    const problems = checkDocumentedPorts({
      composeText: 'services:\n  api:\n    ports:\n      - "8086:8080"\n',
      docs: [{ file: "README.md", text: "The service starts on http://localhost:8080." }],
      devPort: "8080",
      externalPorts: {},
    });

    expect(problems).toEqual([
      "docker-compose.yml publishes host port 8086 but no checked doc mentions it (stale port docs)",
    ]);
  });

  it("reads the host port from a loopback-bound mapping (127.0.0.1:8086:8080)", async () => {
    const { checkDocumentedPorts } = await import("../../scripts/check-doc-drift.mjs");

    const problems = checkDocumentedPorts({
      composeText: 'services:\n  api:\n    ports:\n      - "127.0.0.1:8086:8080"\n',
      docs: [{ file: "README.md", text: "The service starts on http://localhost:9999." }],
      devPort: "8080",
      externalPorts: {},
    });

    expect(problems).toEqual([
      "README.md: documents http://localhost:9999, which is neither a docker-compose published port (8086), the dev port (8080), nor a declared external service port (none)",
      "docker-compose.yml publishes host port 8086 but no checked doc mentions it (stale port docs)",
    ]);
  });

  it("accepts a published port described in prose rather than linked as a URL", async () => {
    const { checkDocumentedPorts } = await import("../../scripts/check-doc-drift.mjs");

    // 5432/3030 are real published ports that docs describe ("Postgres on 5432")
    // instead of linking to. Demanding URL form would fail truthful docs.
    const problems = checkDocumentedPorts({
      composeText: 'services:\n  db:\n    ports:\n      - "5432:5432"\n',
      docs: [{ file: "README.md", text: "Compose publishes Postgres on 5432." }],
      devPort: "8080",
      externalPorts: {},
    });

    expect(problems).toEqual([]);
  });

  it("fails on a documented port that is neither published, dev, nor external", async () => {
    const { checkDocumentedPorts } = await import("../../scripts/check-doc-drift.mjs");

    const problems = checkDocumentedPorts({
      composeText: 'services:\n  api:\n    ports:\n      - "8086:8080"\n',
      docs: [{ file: "README.md", text: "curl http://localhost:8086/healthz and http://localhost:9999/x" }],
      devPort: "8080",
      externalPorts: {},
    });

    expect(problems).toEqual([
      expect.stringContaining("README.md: documents http://localhost:9999"),
    ]);
  });

  it("allows a declared external-service port (sibling-repo Vite dev server)", async () => {
    const { checkDocumentedPorts, EXTERNAL_SERVICE_PORTS } = await import("../../scripts/check-doc-drift.mjs");

    expect(EXTERNAL_SERVICE_PORTS).toHaveProperty("5173");

    const problems = checkDocumentedPorts({
      composeText: 'services:\n  api:\n    ports:\n      - "8086:8080"\n',
      docs: [{ file: "docs/x.md", text: "8086 — open http://localhost:5173 for the UI" }],
      devPort: "8080",
    });

    expect(problems).toEqual([]);
  });
});

describe("source line-number citation drift", () => {
  it("keeps every `file.ts:NNN` citation within the file's real length", async () => {
    const { checkLineCitations, projectDocs } = await import("../../scripts/check-doc-drift.mjs");

    const problems = checkLineCitations({
      docs: projectDocs(process.cwd()).map((file) => ({ file, text: readFileSync(file, "utf8") })),
      root: process.cwd(),
    });

    expect(problems).toEqual([]);
  });

  it("fails on a citation past the end of the file", async () => {
    const { checkLineCitations } = await import("../../scripts/check-doc-drift.mjs");

    const problems = checkLineCitations({
      docs: [{ file: "docs/x.md", text: "see `src/application/crud/entities.ts:999999` for the registry" }],
      root: process.cwd(),
    });

    expect(problems).toEqual([
      expect.stringContaining("docs/x.md: citation 'src/application/crud/entities.ts:999999' points past end of file"),
    ]);
  });

  it("ignores citations whose path cannot be resolved to a repo file", async () => {
    const { checkLineCitations } = await import("../../scripts/check-doc-drift.mjs");

    const problems = checkLineCitations({
      docs: [{ file: "docs/x.md", text: "see `node_modules/whatever/x.ts:42`" }],
      root: process.cwd(),
    });

    expect(problems).toEqual([]);
  });
});

describe("guard document coverage", () => {
  it("checks every README.md in the repo, not just the root one", async () => {
    const { projectDocs } = await import("../../scripts/check-doc-drift.mjs");

    const docs = projectDocs(process.cwd()).map((file) => file.replace(`${process.cwd()}/`, ""));

    expect(docs).toContain("README.md");
    expect(docs).toContain("scripts/README.md");
    expect(docs.some((file) => file.startsWith("docs/"))).toBe(true);
  });

  // Doc-hygiene 2026-08-13 recs #1/#2: the canonical spec + OWL-mapping docs
  // and the changelog were unguarded — exactly where the next drift would
  // have shipped.
  it("covers the canonical human-readable spec docs and the changelog", async () => {
    const { projectDocs } = await import("../../scripts/check-doc-drift.mjs");

    const docs = projectDocs(process.cwd()).map((file) => file.replace(`${process.cwd()}/`, ""));

    expect(docs).toContain("CHANGELOG.md");
    expect(docs).toContain("static/refs/human-readable/frame-vocabulary.md");
    expect(docs).toContain("static/refs/human-readable/epcl-owl-mapping.md");
    expect(docs).toContain("static/refs/human-readable/trail-owl-mapping.md");
  });
});

describe("ADR index drift (doc-hygiene rec #4)", () => {
  it("passes when every ADR file has a link row in docs/README.md", async () => {
    const { checkAdrIndex } = await import("../../scripts/check-doc-drift.mjs");
    expect(
      checkAdrIndex({
        adrFiles: ["docs/adr/0001-a.md", "docs/adr/0002-b.md"],
        indexText: "| [a](./adr/0001-a.md) | x |\n| [b](./adr/0002-b.md) | y |",
      }),
    ).toEqual([]);
  });

  it("fails on an ADR that shipped without an index row", async () => {
    const { checkAdrIndex } = await import("../../scripts/check-doc-drift.mjs");
    const problems = checkAdrIndex({
      adrFiles: ["docs/adr/0004-unindexed.md"],
      indexText: "| [a](./adr/0001-a.md) | x |",
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("0004-unindexed.md");
  });

  it("holds against the real repo state", async () => {
    const { checkAdrIndex } = await import("../../scripts/check-doc-drift.mjs");
    const { readdirSync } = await import("node:fs");
    const adrFiles = readdirSync("docs/adr").filter((f) => f.endsWith(".md")).map((f) => `docs/adr/${f}`);
    expect(adrFiles.length).toBeGreaterThanOrEqual(3);
    expect(checkAdrIndex({ adrFiles, indexText: readFileSync("docs/README.md", "utf8") })).toEqual([]);
  });
});

// Coupling #11 of the drift-risk map: the index check asserted indexed-NESS and
// nothing else. An ADR number is an IDENTITY — it is how every code comment,
// changelog line and sibling ADR cites a decision — and identity was unchecked.
describe("ADR number identity (ADR-0034)", () => {
  const indexed = (files: string[]) => files.map((f) => `| [x](./adr/${f}) |`).join("\n");

  it("FLAGS THE COLLISION: two files claiming the same ADR number", async () => {
    // This nearly shipped. Two concurrent sessions each wrote an "ADR-0031" —
    // one about CI guards, one about execution provenance — and every existing
    // citation of ADR-0031 would then have named two different decisions.
    const { checkAdrIndex } = await import("../../scripts/check-doc-drift.mjs");
    const files = ["0031-guards-that-run.md", "0031-execution-provenance.md"];
    const problems = checkAdrIndex({ adrFiles: files.map((f) => `docs/adr/${f}`), indexText: indexed(files) });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("ADR-0031 is claimed by 2 files");
  });

  it("flags a citation of an ADR number no file carries", async () => {
    const { checkAdrIndex } = await import("../../scripts/check-doc-drift.mjs");
    const problems = checkAdrIndex({
      adrFiles: ["docs/adr/0001-a.md"],
      indexText: indexed(["0001-a.md"]),
      citations: [{ file: "src/x.ts", text: "// implements ADR-0099." }],
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("cites ADR-0099, which no file in docs/adr/ carries");
  });

  it("accepts a citation that resolves", async () => {
    const { checkAdrIndex } = await import("../../scripts/check-doc-drift.mjs");
    expect(
      checkAdrIndex({
        adrFiles: ["docs/adr/0001-a.md"],
        indexText: indexed(["0001-a.md"]),
        citations: [{ file: "src/x.ts", text: "// implements ADR-0001." }],
      }),
    ).toEqual([]);
  });

  it("flags a filename that carries no ADR number at all", async () => {
    const { checkAdrIndex } = await import("../../scripts/check-doc-drift.mjs");
    const problems = checkAdrIndex({ adrFiles: ["docs/adr/notes.md"], indexText: "| [x](./adr/notes.md) |" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("does not start with a 4-digit ADR number");
  });

  it("flags a title whose number disagrees with its filename", async () => {
    // A link resolves the filename; a reader believes the title.
    const { checkAdrTitles } = await import("../../scripts/check-doc-drift.mjs");
    const problems = checkAdrTitles([
      { file: "docs/adr/0031-guards-that-run.md", text: 'title: "ADR-0030: Guards That Run"\n' },
    ]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("the filename says ADR-0031 and the title says ADR-0030");
  });

  it("accepts a title that agrees, and flags one that names no number", async () => {
    const { checkAdrTitles } = await import("../../scripts/check-doc-drift.mjs");
    expect(
      checkAdrTitles([{ file: "docs/adr/0031-x.md", text: 'title: "ADR-0031: Guards That Run (v9.8.0)"\n' }]),
    ).toEqual([]);
    expect(checkAdrTitles([{ file: "docs/adr/0031-x.md", text: 'title: "Guards That Run"\n' }])[0]).toContain(
      "names no ADR number",
    );
  });

  it("flags an ADR with no title frontmatter", async () => {
    const { checkAdrTitles } = await import("../../scripts/check-doc-drift.mjs");
    expect(checkAdrTitles([{ file: "docs/adr/0031-x.md", text: "# ADR-0031\n" }])[0]).toContain(
      "no 'title:' frontmatter",
    );
  });

  it("holds against the real ADR registry", async () => {
    const { checkAdrTitles } = await import("../../scripts/check-doc-drift.mjs");
    const { readdirSync } = await import("node:fs");
    const adrs = readdirSync("docs/adr")
      .filter((f) => f.endsWith(".md"))
      .map((f) => ({ file: `docs/adr/${f}`, text: readFileSync(`docs/adr/${f}`, "utf8") }));
    expect(adrs.length).toBeGreaterThanOrEqual(30);
    expect(checkAdrTitles(adrs)).toEqual([]);
  });
});

describe("changelog/version sync (Keep-a-Changelog 3a; doc-hygiene rec #2)", () => {
  it("passes when the package version has a matching entry heading", async () => {
    const { checkChangelogVersion } = await import("../../scripts/check-doc-drift.mjs");
    expect(checkChangelogVersion({ version: "2.0.0", changelogText: "## [2.0.0] — 2026-08-13" })).toEqual([]);
  });

  it("fails on a version bump without a changelog entry", async () => {
    const { checkChangelogVersion } = await import("../../scripts/check-doc-drift.mjs");
    const problems = checkChangelogVersion({ version: "2.1.0", changelogText: "## [2.0.0] — 2026-08-13" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("2.1.0");
  });

  it("holds against the real repo state", async () => {
    const { checkChangelogVersion } = await import("../../scripts/check-doc-drift.mjs");
    const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    expect(checkChangelogVersion({ version, changelogText: readFileSync("CHANGELOG.md", "utf8") })).toEqual([]);
  });
});
