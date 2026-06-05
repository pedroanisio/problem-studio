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
  });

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
  });
});
