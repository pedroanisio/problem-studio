// ═══════════════════════════════════════════════════════════════════════════
// FRAME — canonical derivations (D3)
//
// Single source of truth for the two computed quantities the rest of FRAME
// must never re-implement: the DERIVED frontier and the clause-based
// confidence. The backend imports these; the Python migrator calls this file
// via `tsx frame-derive.ts <payload.json>` so there is exactly ONE
// implementation and Python ↔ backend cannot drift.
//
// Disclaimer: nothing here is taken for granted; the rules mirror
// frame-method.md §3.4 and frame-vocabulary.md §4.3 verbatim.
// ═══════════════════════════════════════════════════════════════════════════

import { frameConfidenceFromClauses } from "./frame-schema.ts";

export type FrontierStatusCode =
  | "FR:UNT" | "FR:VIA" | "FR:PRM" | "FR:DED" | "FR:BLK" | "FR:RTY";

export interface FrontierEntryOut {
  strategy: string;
  status: FrontierStatusCode;
  basis: string[];
  priority: number | null;
  note: string;
}

export interface FrontierInput {
  obstructions: { id: string; severity: "Blocking" | "Partial"; blocks: string[] }[];
  constructions: { id: string; name?: string }[];
  trials: { id: string; outcome: string; discharges?: string }[];
}

/**
 * The frontier is DERIVED, never authored:
 *   (a) obstructions — Blocking ⇒ FR:DED, Partial ⇒ FR:BLK on the blocked constructions;
 *   (b) trial outcomes — TO:EXC ⇒ FR:DED, TO:PAR ⇒ FR:PRM (unless already FR:DED);
 *   (c) constructions with no trial/obstruction ⇒ FR:UNT.
 * FR:DED dominates FR:BLK. Basis records the obstruction/trial ids that set the status.
 */
export function deriveFrontier(input: FrontierInput): FrontierEntryOut[] {
  const status = new Map<string, FrontierEntryOut>();
  const ensure = (id: string, note = ""): FrontierEntryOut => {
    let e = status.get(id);
    if (!e) { e = { strategy: id, status: "FR:UNT", basis: [], priority: null, note }; status.set(id, e); }
    return e;
  };

  for (const c of input.constructions) ensure(c.id, c.name ?? "");

  for (const o of input.obstructions) {
    const next: FrontierStatusCode = o.severity === "Blocking" ? "FR:DED" : "FR:BLK";
    for (const cid of o.blocks) {
      const e = ensure(cid);
      if (e.status !== "FR:DED") e.status = next; // FR:DED dominates
      e.basis.push(o.id);
    }
  }

  for (const t of input.trials) {
    const cid = t.discharges;
    if (!cid || !status.has(cid)) continue;
    const e = status.get(cid)!;
    if (t.outcome === "TO:EXC") e.status = "FR:DED";
    else if (t.outcome === "TO:PAR" && e.status !== "FR:DED") e.status = "FR:PRM";
    e.basis.push(t.id);
  }

  return [...status.values()];
}

export { frameConfidenceFromClauses as confidenceFromClauses };

// ── Direction frontier: how an EXECUTED trial moves a planned direction ───────
// The plan (ProposedTrial[]) gives each direction an initial frontier; executed
// Trials move it per their outcome + failure mode. Mirrors the TRAIL records'
// own "Frontier update" lines and frame-method §3.4.
export interface DirectionFrontierInput {
  proposedTrials: { directionId: string; frontier: FrontierStatusCode; label?: string }[];
  executedTrials: { id: string; directionId: string; outcome: string;
                    failureMode?: { code: string } }[];
}
const RANK: Record<string, number> = {  // higher = more decisive; wins for a direction
  "FR:UNT": 0, "FR:VIA": 1, "FR:RTY": 2, "FR:PRM": 3, "FR:BLK": 4, "FR:DED": 5,
};
function trialToStatus(outcome: string, fm?: string): FrontierStatusCode {
  if (outcome === "TO:EXC") return "FR:DED";
  if (fm === "FM:SUN" || fm === "FM:SIN") return "FR:DED";        // strategy-unsound ⇒ dead
  if (fm === "FM:KNG" || fm === "FM:PRE") return "FR:BLK";        // depends on an unknown/false prereq
  if (fm === "FM:CPX") return "FR:VIA";                            // sound route, just expensive
  if (fm === "FM:EXE" || fm === "FM:EXI") return "FR:RTY";        // execution issue ⇒ retry
  if (outcome === "TO:PAR") return "FR:PRM";                       // partial progress
  if (outcome === "TO:FAL") return "FR:RTY";
  return "FR:UNT";
}
export function deriveDirectionFrontier(
  input: DirectionFrontierInput,
): { directionId: string; status: FrontierStatusCode; basis: string[]; label: string }[] {
  const cur = new Map<string, { directionId: string; status: FrontierStatusCode; basis: string[]; label: string }>();
  for (const p of input.proposedTrials)
    cur.set(p.directionId, { directionId: p.directionId, status: p.frontier, basis: [], label: p.label ?? "" });
  for (const t of input.executedTrials) {
    const e = cur.get(t.directionId)
      ?? { directionId: t.directionId, status: "FR:UNT" as FrontierStatusCode, basis: [], label: "" };
    const s = trialToStatus(t.outcome, t.failureMode?.code);
    if (RANK[s] >= RANK[e.status]) e.status = s;   // most-decisive wins
    e.basis.push(t.id);
    cur.set(t.directionId, e);
  }
  return [...cur.values()];
}

// ── Living monitor: evaluate watch conditions against observations ───────────
// An observation fires the watch it names (deterministic — no text matching).
// A fired watch emits the delta its effect implies; verdict-changing effects
// require tool-grade evidence (Verification Law), so E:HEU/E:NIL never fire.
export interface MonitorWatch {
  id: string; effect: string; status?: string;
  affects: { directionId?: string; claimId?: string; factId?: string };
  resultingStatus?: string;
}
export interface MonitorObservation { watchId: string; evidenceType?: string }

const WEAK_EVIDENCE = new Set(["E:HEU", "E:NIL"]);

export function monitorWatches(input: { watches: MonitorWatch[]; observations?: MonitorObservation[] }) {
  const obsByWatch = new Map<string, MonitorObservation[]>();
  for (const o of input.observations ?? []) {
    if (!obsByWatch.has(o.watchId)) obsByWatch.set(o.watchId, []);
    obsByWatch.get(o.watchId)!.push(o);
  }
  const triggered: any[] = [], frontierDeltas: any[] = [], verdictDeltas: any[] = [], factDeltas: any[] = [];
  const pending: string[] = [];
  for (const w of input.watches) {
    const obs = (obsByWatch.get(w.id) ?? []).filter(o => !WEAK_EVIDENCE.has(o.evidenceType ?? "E:CMP"));
    const fires = obs.length > 0 && w.status !== "dismissed";
    if (!fires) { if (w.status !== "dismissed") pending.push(w.id); continue; }
    triggered.push({ watchId: w.id, effect: w.effect, affects: w.affects });
    switch (w.effect) {
      case "solves-problem":
        verdictDeltas.push({ claimId: w.affects.claimId, verdict: "V:SOL", basis: w.id }); break;
      case "unblocks-direction":
        if (w.affects.directionId) frontierDeltas.push({ directionId: w.affects.directionId, status: w.resultingStatus ?? "FR:PRM" }); break;
      case "advances-frontier":
        if (w.affects.directionId) frontierDeltas.push({ directionId: w.affects.directionId, status: w.resultingStatus ?? "FR:PRM" }); break;
      case "excludes-direction":
        if (w.affects.directionId) frontierDeltas.push({ directionId: w.affects.directionId, status: "FR:DED" }); break;
      case "confirms-fact":
        if (w.affects.factId) factDeltas.push({ factId: w.affects.factId, provisional: false }); break;
      case "refutes-fact":
        if (w.affects.factId) factDeltas.push({ factId: w.affects.factId, refuted: true }); break;
    }
  }
  return { triggered, frontierDeltas, verdictDeltas, factDeltas, pending };
}

// ── CLI: `tsx frame-derive.ts payload.json` → JSON on stdout ──────────────────
// payload = { op: "frontier", obstructions, constructions, trials }
//         | { op: "confidence", clauses }
//         | { op: "monitor", watches, observations }
async function main(): Promise<void> {
  const file = process.argv[2];
  if (!file) { process.stderr.write("usage: tsx frame-derive.ts <payload.json>\n"); process.exit(1); }
  const fs = await import("fs");
  const p = JSON.parse(fs.readFileSync(file, "utf8"));
  if (p.op === "frontier") {
    process.stdout.write(JSON.stringify({ frontier: deriveFrontier(p) }));
  } else if (p.op === "direction-frontier") {
    process.stdout.write(JSON.stringify({ frontier: deriveDirectionFrontier(p) }));
  } else if (p.op === "confidence") {
    process.stdout.write(JSON.stringify(frameConfidenceFromClauses(p.clauses)));
  } else if (p.op === "monitor") {
    process.stdout.write(JSON.stringify(monitorWatches(p)));
  } else {
    process.stderr.write(`unknown op: ${p.op}\n`); process.exit(1);
  }
}

// Run only when invoked directly (not when imported by the backend).
import { fileURLToPath } from "url";
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
