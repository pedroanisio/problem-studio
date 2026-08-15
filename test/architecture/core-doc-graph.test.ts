import { describe, expect, it } from "vitest";

/**
 * The governing documents must reference each other well enough that a reader —
 * human or agent — arriving at any one of them can reach all the others.
 *
 * This guard exists because `check-doc-drift.mjs` cannot see a link that was never
 * written. It proves every link that EXISTS resolves, and reported a clean bill of
 * health while FRAME-VISION.md — a governing document that decides questions
 * PURPOSE.md and CLAUDE.md defer to — sat at zero inbound and zero outbound
 * markdown links. An agent followed references from README.md and CLAUDE.md,
 * never arrived, and made a design decision without it.
 *
 * Strong connectivity is asserted rather than a link count because counts are
 * satisfiable by two disjoint islands, and an island is precisely how a document
 * becomes unreachable while every individual link is valid.
 */
describe("core document graph", () => {
  it("has no sinks, no orphans, and is strongly connected", async () => {
    const { buildGraph, checkCoreDocGraph } = await import("../../scripts/check-core-doc-graph.mjs");

    expect(checkCoreDocGraph(buildGraph())).toEqual([]);
  });

  it("keeps every core document reachable in one hop from every other", async () => {
    // Stronger than connectivity and currently true: the core set is a complete
    // digraph. If a future edit makes a governing document two hops away, this
    // fails first and states which edge went missing, rather than waiting for the
    // connectivity check to fail only once an island forms.
    const { buildGraph } = await import("../../scripts/check-core-doc-graph.mjs");
    const { nodes, edges } = buildGraph();

    const missing: string[] = [];
    for (const from of nodes) {
      for (const to of nodes) {
        if (from !== to && !edges.get(from)!.has(to)) missing.push(`${from} -> ${to}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("ranks every core document inside the corpus rather than leaving it stranded", async () => {
    // The core-only graph is complete, so its PageRank is uniform by symmetry and
    // measures nothing. The corpus-wide rank is the informative one: a governing
    // document the rest of the repository never cites would sink here even while
    // the core set stays perfectly connected among itself.
    const { corpusRank, buildGraph } = await import("../../scripts/check-core-doc-graph.mjs");
    const { nodes } = buildGraph();
    const { ranks } = corpusRank();

    const ordered = [...ranks.entries()].sort((a, b) => b[1] - a[1]).map(([file]) => file);
    const worst = Math.max(...nodes.map((n: string) => ordered.indexOf(n)));

    // Every governing document sits in the top quartile of all docs by PageRank.
    expect(worst).toBeLessThan(Math.ceil(ordered.length / 4));
  });
});
