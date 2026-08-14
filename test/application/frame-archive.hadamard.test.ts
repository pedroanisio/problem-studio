import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { canonicalizeFrameArchive, exportFrameArchive, importFrameArchive } from "../../src/application/frame-archive.js";
import { deriveFrontier, monitorWatches } from "../../src/domain/frame-core.js";

const fixture = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "static/fixture/frame-hadamard-consolidated.json"), "utf8"),
);

describe("FRAME DM-7 H(668) archive round-trip", () => {
  const ids = (rows: Record<string, unknown>[]) => rows.map((row) => String(row.id)).sort();

  it("imports the consolidated H(668) problem-studio-v3 archive and re-exports without canonical loss", async () => {
    await getRouteHarness();
    const { db } = await import("../../src/generated/db.js");

    const expected = await importFrameArchive(db, fixture);
    const exported = await exportFrameArchive(db, "problem:hadamard-668");

    expect(exported.archiveExtras).toEqual(expected.archiveExtras);
    expect(exported.problem.problemVerdict).toBe("V:OPN");
    expect(exported.claims).toHaveLength(10);
    expect(exported.trials).toHaveLength(17);
    expect(exported.proposedTrials).toHaveLength(14);
    expect(exported.statusCorrections).toHaveLength(6);
    expect(exported.watchConditions).toHaveLength(6);
    expect(exported.archiveExtras.rawObservations).toHaveLength(2);
    expect(ids(exported.claims)).toEqual(ids(expected.claims));
    expect(ids(exported.facts)).toEqual(ids(expected.facts));
    expect(ids(exported.constructions)).toEqual(ids(expected.constructions));
    expect(ids(exported.obstructions)).toEqual(ids(expected.obstructions));
    expect(ids(exported.works)).toEqual(ids(expected.works));
    expect(exported.claims.find((claim) => claim.id === "claim:had-668")?.statement).toBe(
      "∃ H ∈ Mat(668, {±1}) : H Hᵀ = 668 · I₆₆₈",
    );
  }, 20_000);

  it("derives an honest frontier and monitor state from the re-exported archive", async () => {
    await getRouteHarness();
    const { db } = await import("../../src/generated/db.js");

    const exported = await exportFrameArchive(db, "problem:hadamard-668");
    const frontier = deriveFrontier({
      constructions: exported.constructions.map((construction) => ({
        id: String(construction.id),
        name: String(construction.name ?? ""),
      })),
      obstructions: exported.obstructions.map((obstruction) => ({
        id: String(obstruction.id),
        severity: obstruction.severity as "Blocking" | "Partial",
        blocks: obstruction.blocks as string[],
      })),
      trials: exported.trials.map((trial) => ({
        id: String(trial.id),
        outcome: String(trial.outcome),
        discharges: trial.discharges == null ? null : String(trial.discharges),
        failureModeCode:
          trial.failureMode && typeof trial.failureMode === "object"
            ? String((trial.failureMode as { code?: unknown }).code ?? "")
            : null,
      })),
    });

    expect(frontier.some((entry) => entry.status === "FR:DED")).toBe(true);
    expect(frontier.some((entry) => entry.status === "FR:UNT" || entry.status === "FR:BLK")).toBe(true);
    expect((exported.archiveExtras.directionFrontier as Array<{ status: string }>).some((entry) => entry.status === "FR:VIA")).toBe(true);
    expect(exported.problem.problemVerdict).not.toBe("V:SOL");

    const monitor = monitorWatches({
      watches: exported.watchConditions.map((watch) => ({
        id: String(watch.id),
        effect: watch.effect as any,
        status: watch.status as any,
        affects: watch.affects as { directionId?: string; claimId?: string; factId?: string },
        resultingStatus: watch.resultingStatus == null ? null : String(watch.resultingStatus),
      })),
      observations: [],
    });
    expect(monitor.triggered).toEqual([]);
    expect(monitor.pending).toHaveLength(6);
  }, 20_000);

  it("normalizes sparse problem-studio-v3 archives without inventing authored history", () => {
    const archive = canonicalizeFrameArchive({
      problem: {
        id: "problem:sparse",
        title: "Sparse",
        domain: "math",
        target: "target",
        context: "legacy text context",
      },
      agents: [
        { id: "agent:human", kind: "human", name: "Human", createdAt: "2026-01-01T00:00:00Z" },
        { id: "agent:default", name: "Defaulted", createdAt: "2026-01-01T00:00:00Z" },
      ],
      works: [
        { id: "work:preprint", kind: "preprint", title: "Preprint", createdAt: "2026-01-01T00:00:00Z" },
        { id: "work:note", kind: "note", title: "Note", createdAt: "2026-01-01T00:00:00Z" },
      ],
      claims: [
        {
          id: "claim:defaulted",
          problemId: "problem:sparse",
          agentId: "agent:human",
          statement: "Defaulted claim",
          domainContext: "math",
          kind: "hypothesis",
          falsifier: "a concrete counterexample would refute this",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
      evidence: [
        { problemId: "problem:sparse", claimId: "claim:defaulted", createdAt: "2026-01-01T00:00:00Z" },
        { problemId: "problem:sparse", claimId: "claim:defaulted", note: "note text", createdAt: "2026-01-01T00:00:00Z" },
        {
          problemId: "problem:sparse",
          claimId: "claim:defaulted",
          statement: "statement text",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
      facts: [
        {
          id: "fact:defaulted",
          problemId: "problem:sparse",
          statement: "Sparse fact",
          domainContext: "math",
          kind: "given",
          falsifier: "a concrete counterexample would refute this",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
      constructions: [
        {
          id: "construction:references",
          problemId: "problem:sparse",
          name: "References",
          references: ["work:preprint"],
          createdAt: "2026-01-01T00:00:00Z",
        },
        { id: "construction:none", problemId: "problem:sparse", name: "None", createdAt: "2026-01-01T00:00:00Z" },
      ],
      reductions: [
        { id: "reduction:reference", problemId: "problem:sparse", reference: "work:note", createdAt: "2026-01-01T00:00:00Z" },
        { id: "reduction:none", problemId: "problem:sparse", createdAt: "2026-01-01T00:00:00Z" },
      ],
      trials: [
        { id: "trial:no-session", problemId: "problem:sparse", timestamp: "2026-01-01T00:00:00Z", outcome: "failed" },
      ],
      observations: [
        { id: "observation:orphan", problemId: "problem:sparse", statement: "No watch", evidenceType: "E:REF", createdAt: "2026-01-01T00:00:00Z" },
      ],
    });

    expect(archive.problem.problemVerdict).toBe("V:UNA");
    expect(archive.problem.verdictConfidence).toBe("0");
    expect(archive.agents.map((agent) => agent.type)).toEqual(["human", "ai_model"]);
    expect(archive.works.find((work) => work.id === "work:preprint")?.peerReview).toBe("preprint");
    expect(archive.works.find((work) => work.id === "work:note")?.peerReview).toBeNull();
    expect(archive.works.some((work) => work.id === "work:frame-in-session")).toBe(true);
    expect(archive.claims[0]).toMatchObject({ qualityStatus: "ASR", lifecyclePhase: "ACT", lifecycleStatus: "asserted" });
    expect(archive.evidence.map((item) => item.extractedText)).toEqual(["archive evidence", "note text", "statement text"]);
    expect(archive.facts[0]).toMatchObject({ derivedFromFactIds: [], provisional: false, truthValue: "unknown" });
    expect(archive.constructions.map((item) => item.referenceIds)).toEqual([["work:preprint"], []]);
    expect(archive.reductions.map((item) => item.referenceWorkId)).toEqual(["work:note", null]);
    expect(archive.frameSessions).toEqual([]);
    expect(archive.trials[0]).toMatchObject({ frameSessionId: null, insights: [], blockedBy: [] });
    expect(archive.structuralScans).toEqual([]);
    expect(archive.statusCorrections).toEqual([]);
    expect(archive.observations[0].watchId).toBe("watch:archive");
    expect(archive.archiveExtras).toMatchObject({
      sessionSummaryTrials: [],
      constructionFrontier: [],
      directionFrontier: [],
      resumption: null,
      rawObservations: [
        {
          id: "observation:orphan",
          problemId: "problem:sparse",
          statement: "No watch",
          evidenceType: "E:REF",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    });
  });

  it("persists build-2 status corrections as first-class archive rows", async () => {
    await getRouteHarness();
    const { db } = await import("../../src/generated/db.js");

    const source = {
      problem: { id: "problem:status-correction", title: "Status Correction", domain: "math", target: "target" },
      statusCorrections: [
        {
          id: "status-correction:split-route",
          problemId: "problem:status-correction",
          statement: "Split D6a into cheap and large subroutes",
          reason: "The stale label collapsed two distinct frontier states.",
          oldStatus: { D6a: "FR:PRM" },
          newStatus: { "D6a-cheap": "FR:DED", "D6a-large": "FR:UNT" },
          oldLabel: "D6a",
          newLabel: "D6a-cheap/D6a-large",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-02T00:00:00Z",
        },
      ],
    };

    const expected = await importFrameArchive(db, source);
    const exported = await exportFrameArchive(db, "problem:status-correction");

    expect(expected.statusCorrections).toEqual([
      expect.objectContaining({
        id: "status-correction:split-route",
        oldStatus: { D6a: "FR:PRM" },
        newStatus: { "D6a-cheap": "FR:DED", "D6a-large": "FR:UNT" },
      }),
    ]);
    expect(exported.statusCorrections).toEqual(expected.statusCorrections);
    expect(exported.archiveExtras.statusCorrections).toEqual(source.statusCorrections);
  }, 20_000);

  it("normalizes session-scoped defaults and export edge cases", async () => {
    const archive = canonicalizeFrameArchive({
      problem: { id: "problem:session", title: "Session", domain: "math", target: "target" },
      session: { id: "session:one", problemId: "problem:session", startedAt: "2026-01-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z" },
      structuralScan: { id: "scan:one", problemId: "problem:session", createdAt: "2026-01-01T00:00:00Z" },
      trials: [{ id: "trial:session", problemId: "problem:session", timestamp: "2026-01-01T00:00:00Z", outcome: "open" }],
      watchConditions: [{ id: "watch:one", problemId: "problem:session", watching: "watch", createdAt: "2026-01-01T00:00:00Z" }],
      observations: [
        { id: "observation:one", problemId: "problem:session", statement: "one", evidenceType: "E:REF", createdAt: "2026-01-01T00:00:00Z" },
        { id: "observation:two", problemId: "problem:session", statement: "two", evidenceType: "E:CMP", createdAt: "2026-01-01T00:00:00Z" },
      ],
    });

    expect(archive.problem.createdAt).toEqual(new Date("2026-06-04T00:00:00.000Z"));
    expect(archive.frameSessions).toHaveLength(1);
    expect(archive.trials[0].frameSessionId).toBe("session:one");
    expect(archive.structuralScans[0].gboAnalysis).toEqual([]);
    expect(archive.observations.map((observation) => observation.watchId)).toEqual(["watch:one", "watch:one"]);

    await getRouteHarness();
    const { db } = await import("../../src/generated/db.js");
    const { problems } = await import("../../src/generated/db/schema.js");

    await expect(exportFrameArchive(db, "problem:missing")).rejects.toThrow("Problem 'problem:missing' not found");
    await db.insert(problems).values({
      id: "problem:no-archive-meta",
      title: "No archive metadata",
      domain: "math",
      target: "target",
      context: null,
    });

    const exported = await exportFrameArchive(db, "problem:no-archive-meta");
    expect(exported.works).toEqual([]);
    expect(exported.agents).toEqual([]);
    expect(exported.clauseStatusUpdates).toEqual([]);
    expect(exported.archiveExtras).toEqual({});
  }, 20_000);
});
