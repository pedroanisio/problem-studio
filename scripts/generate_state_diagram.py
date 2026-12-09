#!/usr/bin/env python3
"""Generate the complete FRAME protocol state diagram — every machine, every transition.

FRAME is not one state machine. It is sixteen interlocking ones: a claim carries
two orthogonal state axes plus three system-set flags, a clause carries a check
status, a problem carries a verdict, a direction carries a frontier status, and
the session, conflict, evidence, watch and conformance rows each carry their own
lifecycle. This script emits all of them, with the guard and the enforcement lane
on every edge.

WHAT IS DERIVED AND WHAT IS DECLARED
------------------------------------
The STATE SETS and three of the TRANSITION RELATIONS are extracted from the
TypeScript sources at run time — never retyped here:

  src/domain/frame-core.ts        the `as const` enum arrays, CLAIM_QUALITY_
                                  TRANSITIONS, trialToFrontierStatus's rule
                                  chain, FRONTIER_DECISIVENESS
  src/generated/db/schema.ts      the pgEnum value lists and the column defaults
                                  that fix each machine's initial state

Everything else — the guards, the enforcement lane, the edges of the machines
that live in the application layer (quarantine, conflict, review, session) — is
DECLARED in `MACHINES` below with a `source` citation on every transition, then
cross-checked against the extraction. `--check` fails on any divergence, so a new
enum member or a changed transition matrix breaks this script rather than
silently producing a diagram that lies.

⚠ ARCHITECTURAL CONTRACT (PALS's LAW) — this script does NOT call an LLM; its
input is deterministic TypeScript source. It nonetheless treats that input as
untrusted: every extraction is validated for presence and shape, and a parse
that finds nothing is a hard error rather than a silently empty diagram.

ENFORCEMENT LANES (the honest part)
-----------------------------------
Every transition declares HOW it is held, and the diagram draws that difference:

  gate        a write-path function refuses the illegal move        solid
  db          a database CHECK/trigger holds it independently       solid, blue
  derived     a read model recomputes it; nothing writes it         dashed
  system      a system mutation performs it, bypassing the          solid, amber
              authored write path (audited, not gated)
  documented  the spec says so and NOTHING enforces it              dotted, grey

The dotted edges are not decoration. They are the current gaps.

Usage:
    python scripts/generate_state_diagram.py                     # docs/reference/frame-state-machine.svg
    python scripts/generate_state_diagram.py --format mermaid    # .mmd
    python scripts/generate_state_diagram.py --format md         # transition tables
    python scripts/generate_state_diagram.py --format json       # machine-readable model
    python scripts/generate_state_diagram.py --format all
    python scripts/generate_state_diagram.py --machine claim-quality --format svg
    python scripts/generate_state_diagram.py --check             # parity guard, no output

No third-party dependencies; Python 3.8+ standard library only.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
import textwrap
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

TOOL_ID = "scripts/generate_state_diagram.py"

# --------------------------------------------------------------------------- #
# Model
# --------------------------------------------------------------------------- #

#: Enforcement lanes, in declared strength order. See the module docstring.
LANES = ("db", "gate", "system", "derived", "documented")

LANE_NOTE = {
    "gate": "write-path gate refuses the illegal move",
    "db": "database constraint or trigger holds it independently of the API",
    "derived": "recomputed by a read model; no row stores the result",
    "system": "performed by a system mutation that bypasses the authored write path",
    "documented": "specified, but nothing in the system enforces it",
}


@dataclass(frozen=True)
class State:
    id: str
    name: str = ""
    kind: str = "normal"  # normal | initial | terminal | absorbing | cluster
    note: str = ""
    #: for kind == "cluster": the concrete states this node stands for
    members: Tuple[str, ...] = ()
    #: draw the entry marker even when `kind` is not "initial" — a cluster can
    #: be where a row starts life without every member being an entry point.
    entry: bool = False


@dataclass(frozen=True)
class Transition:
    src: str
    dst: str
    event: str
    guard: str = ""
    lane: str = "gate"
    source: str = ""


@dataclass
class Machine:
    id: str
    title: str
    subject: str
    source: str
    states: List[State]
    transitions: List[Transition]
    note: str = ""
    #: name of the extracted enum this machine's state set must equal, if any
    enum_binding: Optional[str] = None

    def state(self, sid: str) -> State:
        for s in self.states:
            if s.id == sid:
                return s
        # A transition may name a single member of a cluster — the graph draws
        # the edge against the cluster box, but the endpoint stays exact in the
        # legend and in the expansion.
        for s in self.states:
            if s.kind == "cluster" and sid in s.members:
                return State(id=sid, name=s.name, kind="normal")
        raise KeyError(f"{self.id}: no state {sid!r}")

    def node_for(self, sid: str) -> str:
        """The state id that is actually DRAWN for this endpoint."""
        for s in self.states:
            if s.id == sid:
                return sid
        for s in self.states:
            if s.kind == "cluster" and sid in s.members:
                return s.id
        raise KeyError(f"{self.id}: no state {sid!r}")

    def concrete_states(self) -> List[str]:
        out: List[str] = []
        for s in self.states:
            out.extend(s.members if s.kind == "cluster" else [s.id])
        return out

    def expanded_transitions(self) -> List[Tuple[str, str, str, str]]:
        """(src, dst, event, lane) with every cluster node expanded to members."""
        out: List[Tuple[str, str, str, str]] = []
        for t in self.transitions:
            srcs = self._expand(t.src)
            dsts = self._expand(t.dst)
            for a in srcs:
                for b in dsts:
                    out.append((a, b, t.event, t.lane))
        return out

    def _expand(self, sid: str) -> List[str]:
        s = self.state(sid)
        return list(s.members) if s.kind == "cluster" else [s.id]


@dataclass
class Relation:
    """A transition RELATION that is a lookup table, not a graph — rendered as one."""

    id: str
    title: str
    subject: str
    source: str
    headers: List[str]
    rows: List[List[str]]
    note: str = ""


@dataclass
class Extraction:
    """Everything read out of the TypeScript sources."""

    enums: Dict[str, List[str]] = field(default_factory=dict)
    pg_enums: Dict[str, List[str]] = field(default_factory=dict)
    claim_quality_transitions: Dict[str, List[str]] = field(default_factory=dict)
    trial_rules: List[Tuple[str, str, str]] = field(default_factory=list)
    frontier_decisiveness: Dict[str, int] = field(default_factory=dict)
    column_defaults: Dict[str, str] = field(default_factory=dict)


# --------------------------------------------------------------------------- #
# Extraction from the TypeScript sources
# --------------------------------------------------------------------------- #

_AS_CONST = re.compile(
    r"export const (?P<name>[A-Z][A-Z0-9_]*)\s*=\s*\[(?P<body>.*?)\]\s*as const;",
    re.DOTALL,
)
_PG_ENUM = re.compile(
    r"export const (?P<name>\w+)\s*=\s*pgEnum\(\s*\"(?P<db>\w+)\"\s*,\s*\[(?P<body>.*?)\]\s*\)",
    re.DOTALL,
)
_QUOTED = re.compile(r"\"([^\"]+)\"")


def _read(path: Path) -> str:
    if not path.is_file():
        sys.exit(f"error: source not found: {path}")
    return path.read_text(encoding="utf-8")


def extract_enums(src: str) -> Dict[str, List[str]]:
    out: Dict[str, List[str]] = {}
    for m in _AS_CONST.finditer(src):
        body = m.group("body")
        # Skip spread-composed aliases (ANY_OPERATORS) — they add no new members.
        if "..." in body and not _QUOTED.search(body):
            continue
        values = _QUOTED.findall(body)
        if values:
            out[m.group("name")] = values
    return out


def extract_pg_enums(src: str) -> Dict[str, List[str]]:
    out: Dict[str, List[str]] = {}
    for m in _PG_ENUM.finditer(src):
        values = _QUOTED.findall(m.group("body"))
        if values:
            out[m.group("db")] = values
    return out


def extract_claim_quality_transitions(src: str, quality: Sequence[str]) -> Dict[str, List[str]]:
    """Parse CLAIM_QUALITY_TRANSITIONS, resolving the `...QUALITY_STATUSES` spread."""
    m = re.search(
        r"export const CLAIM_QUALITY_TRANSITIONS[^=]*=\s*\{(?P<body>.*?)\n\};",
        src,
        re.DOTALL,
    )
    if not m:
        sys.exit("error: CLAIM_QUALITY_TRANSITIONS not found in frame-core.ts")
    out: Dict[str, List[str]] = {}
    for line in m.group("body").splitlines():
        entry = re.match(r"\s*(?P<key>[A-Z]+)\s*:\s*\[(?P<body>[^\]]*)\]", line)
        if not entry:
            continue
        body = entry.group("body")
        values = list(quality) if "...QUALITY_STATUSES" in body else _QUOTED.findall(body)
        out[entry.group("key")] = values
    if not out:
        sys.exit("error: CLAIM_QUALITY_TRANSITIONS parsed to an empty relation")
    return out


def extract_trial_rules(src: str) -> List[Tuple[str, str, str]]:
    """Parse trialToFrontierStatus's ordered if-chain into (field, codes, result).

    Order is semantic here — the function returns on the first match, so
    `TO:SOL` beating a recorded failure mode is a fact about the sequence, not
    about the individual rules. The list preserves it.
    """
    m = re.search(
        r"export function trialToFrontierStatus\([^)]*\)[^{]*\{(?P<body>.*?)\n\}",
        src,
        re.DOTALL,
    )
    if not m:
        sys.exit("error: trialToFrontierStatus not found in frame-core.ts")
    rules: List[Tuple[str, str, str]] = []
    for line in m.group("body").splitlines():
        stmt = re.match(r"\s*if \((?P<cond>.+?)\) return \"(?P<result>FR:[A-Z]+)\";", line)
        if not stmt:
            continue
        cond = stmt.group("cond")
        field_name = "outcome" if "outcome ===" in cond else "failureModeCode"
        codes = " | ".join(_QUOTED.findall(cond))
        rules.append((field_name, codes, stmt.group("result")))
    if not rules:
        sys.exit("error: trialToFrontierStatus parsed to zero rules")
    return rules


def extract_frontier_decisiveness(src: str) -> Dict[str, int]:
    m = re.search(
        r"const FRONTIER_DECISIVENESS[^=]*=\s*\{(?P<body>.*?)\n\};",
        src,
        re.DOTALL,
    )
    if not m:
        sys.exit("error: FRONTIER_DECISIVENESS not found in frame-core.ts")
    out: Dict[str, int] = {}
    for key, value in re.findall(r"\"(FR:[A-Z]+)\"\s*:\s*(\d+)", m.group("body")):
        out[key] = int(value)
    if not out:
        sys.exit("error: FRONTIER_DECISIVENESS parsed to an empty order")
    return out


def extract_column_defaults(src: str) -> Dict[str, str]:
    """The `.default("X")` that fixes a machine's initial state, keyed by db column."""
    out: Dict[str, str] = {}
    for col, default in re.findall(
        r"\w+\(\s*\"(?P<col>\w+)\"\s*\)[^,\n]*?\.default\(\s*\"(?P<default>[^\"]+)\"\s*\)", src
    ):
        out.setdefault(col, default)
    return out


def extract_all(repo_root: Path) -> Extraction:
    core_path = repo_root / "src" / "domain" / "frame-core.ts"
    schema_path = repo_root / "src" / "generated" / "db" / "schema.ts"
    core = _read(core_path)
    schema = _read(schema_path)

    enums = extract_enums(core)
    for required in ("QUALITY_STATUSES", "LIFECYCLE_PHASES", "FRONTIER_STATUSES", "PROBLEM_VERDICTS"):
        if required not in enums:
            sys.exit(f"error: {required} not found in {core_path}")

    return Extraction(
        enums=enums,
        pg_enums=extract_pg_enums(schema),
        claim_quality_transitions=extract_claim_quality_transitions(core, enums["QUALITY_STATUSES"]),
        trial_rules=extract_trial_rules(core),
        frontier_decisiveness=extract_frontier_decisiveness(core),
        column_defaults=extract_column_defaults(schema),
    )


# --------------------------------------------------------------------------- #
# The declared model
# --------------------------------------------------------------------------- #

C = "src/domain/frame-core.ts"
F = "src/application/crud/factory.ts"
V = "static/refs/human-readable/frame-vocabulary.md"


def build_machines(x: Extraction) -> List[Machine]:
    quality_open = ("RCL", "ASR", "DRV", "CNJ", "UNK", "OPN")

    claim_quality = Machine(
        id="claim-quality",
        title="Claim — quality axis (`qualityStatus`)",
        subject="claims.quality_status",
        source=f"{C} CLAIM_QUALITY_TRANSITIONS · ADR-0003 · {V} §1.1",
        enum_binding="QUALITY_STATUSES",
        note=(
            "Evidential strength, ordered UNK ≺ OPN ≺ CNJ ≺ DRV ≺ ASR ≺ RCL ≺ VRF, with RFT a "
            "separate terminal. ADR-0003 constrains exactly two statuses: VRF exits only by "
            "refutation or supersession, and RFT never changes status again. The other six are "
            "declared OPEN nodes — the ontology enumerates the states but legislates no "
            "transitions between them, and over-constraining here would be fabrication. They are "
            "drawn as one cluster; the JSON output expands it to all "
            f"{len(quality_open) * len(x.enums['QUALITY_STATUSES'])} concrete pairs."
        ),
        states=[
            State("OPEN*", "open quality nodes", kind="cluster", members=quality_open, entry=True,
                  note="any → any; unconstrained beyond state legality. A new claim enters here at "
                       "ASR — the claims.quality_status default — NOT at UNK; UNK is the "
                       "vocabulary's 'no evidence either way' value, which the write path never "
                       "assigns on its own"),
            State("VRF", "Verified", note="proof object or verification trace"),
            State("RFT", "Refuted", kind="terminal", note="terminal on the quality axis"),
        ],
        transitions=[
            Transition("OPEN*", "OPEN*", "any → any", "no transition constraint beyond legality (ADR-0003 open node)",
                       "gate", f"{C} claimTransitionErrors"),
            Transition("OPEN*", "VRF", "verify",
                       "evidence of strength ≥ medium {E:PRF,E:CMP,E:ENM,E:REF,E:DRV,E:WIT} AND ≥1 Verification "
                       "row with result=true AND the claim's declared minStrength floor is met",
                       "gate", f"{C} assertClaimEvidenceConsistency + assertClaimVerificationConsistency"),
            Transition("OPEN*", "DRV", "derive", "derivation evidence E:DRV or stronger {E:PRF,E:CMP,E:ENM,E:DRV}",
                       "gate", f"{C} assertClaimEvidenceConsistency"),
            Transition("OPEN*", "RFT", "refute", "counter-evidence E:CTR present; target phase must be SUP",
                       "gate", f"{C} assertClaimEvidenceConsistency + isLegalClaimState"),
            Transition("VRF", "VRF", "re-verify", "the only self-transition the matrix keeps for VRF",
                       "gate", f"{C} CLAIM_QUALITY_TRANSITIONS"),
            Transition("VRF", "RFT", "refute", "counter-evidence E:CTR — trusted knowledge falls only to counter-evidence",
                       "gate", f"{C} claimTransitionErrors"),
            Transition("VRF", "OPEN*", "supersede", "ONLY via lifecyclePhase → SUP; any other demotion is a "
                       "correction, and corrections are new claims (append-only)",
                       "gate", f"{C} claimTransitionErrors (supersession escape hatch)"),
            Transition("VRF", "OPN", "sweep demotion",
                       "a depends_on / justification-set path reaches a claim that is RFT or lifecycle "
                       "refuted|superseded — proved_now fails, so the claim is demoted with its invalid roots",
                       "system", "src/application/frame/sweep.ts:310 · src/domain/sweep.ts · ADR-0009"),
            Transition("DRV", "OPN", "sweep demotion", "same rule: {VRF, DRV} are the demotable set",
                       "system", "src/domain/sweep.ts DEMOTABLE · ADR-0009"),
            Transition("RFT", "RFT", "terminal", "RFT is terminal even under supersession; its correction is a NEW claim",
                       "gate", f"{C} claimTransitionErrors"),
        ],
    )

    claim_phase = Machine(
        id="claim-phase",
        title="Claim — lifecycle axis (`lifecyclePhase`)",
        subject="claims.lifecycle_phase",
        source=f"{C} LIFECYCLE_PHASES · {V} §1.2",
        enum_binding="LIFECYCLE_PHASES",
        note=(
            "Orthogonal to the quality axis: this one says whether the claim is in play, not how "
            "well it is supported. Only the SUP boundary is enforced — the write path treats "
            "phase → SUP as the escape hatch that admits any status. The remaining edges are "
            "documented terminality with nothing holding them."
        ),
        states=[
            State("ACT", "Active", kind="initial", note="current and under consideration (DB default)"),
            State("CTD", "Contested", note="a contradicting claim exists; resolution pending"),
            State("SUP", "Superseded", kind="terminal", note="replaced by a stronger claim"),
            State("VAC", "Vacuous", kind="terminal", note="preconditions unsatisfiable; trivially true"),
        ],
        transitions=[
            Transition("ACT", "CTD", "contradiction raised", "a contradicts ClaimRelationship names this claim",
                       "system", "src/application/crud/factory.ts raiseConflict · ADR-0014"),
            Transition("CTD", "ACT", "conflict resolved", "the contradicts edge carries a resolution AND this claim "
                       "has no OTHER unresolved conflict",
                       "gate", "src/application/frame/conflicts.ts · ADR-0014"),
            Transition("ACT", "SUP", "supersede", "supersededBy must be set (DB CHECK); admits any quality status",
                       "db", "schema.ts lifecycle_superseded_requires_replacement"),
            Transition("CTD", "SUP", "supersede", "same; a contested claim may be retired rather than resolved",
                       "db", "schema.ts lifecycle_superseded_requires_replacement"),
            Transition("ACT", "VAC", "vacate", "preconditions shown unsatisfiable, so the claim is trivially true",
                       "documented", f"{V} §1.2 — no gate, no constraint"),
            Transition("CTD", "VAC", "vacate", "same", "documented", f"{V} §1.2 — no gate, no constraint"),
            Transition("SUP", "SUP", "terminal", "documented terminal; nothing refuses a write out of SUP",
                       "documented", f"{V} §1.2"),
            Transition("VAC", "VAC", "terminal", "documented terminal; nothing refuses a write out of VAC",
                       "documented", f"{V} §1.2"),
        ],
    )

    quarantine = Machine(
        id="quarantine",
        title="Claim — quarantine (`quarantined`)",
        subject="claims.quarantined",
        source="ADR-0014 · FRAME-VISION §Contradiction Is an Event",
        note=(
            "System-set, never authored. A quarantined claim cannot serve as a premise: it is "
            "held, not judged, and its epistemic state is untouched. Both parties to the "
            "contradiction are held — FRAME does not guess which side is wrong."
        ),
        states=[
            State("free", "Usable as a premise", kind="initial"),
            State("held", "Quarantined", note="unusable as a premise until every conflict naming it is resolved"),
        ],
        transitions=[
            Transition("free", "held", "conflict raised",
                       "a contradicts edge is written; BOTH endpoints are set quarantined and the mutation is "
                       "audited with actor=conflict, axis=quarantine",
                       "system", "factory.ts raiseConflict"),
            Transition("held", "free", "last conflict resolved",
                       "the resolving edge is stamped AND the claim participates in no other unresolved "
                       "contradicts edge",
                       "system", "src/application/frame/conflicts.ts"),
            Transition("held", "held", "still held", "another unresolved conflict remains",
                       "system", "src/application/frame/conflicts.ts"),
        ],
    )

    review = Machine(
        id="review",
        title="Claim — bounded review (`dirty`)",
        subject="claims.dirty / claims.dirtied_at",
        source="ADR-0013 · ADR-0022",
        note=(
            "The mechanism that makes review bounded rather than total. Dirt cascades along the "
            "dependents edge, so changing one claim marks everything that leans on it. Cleanliness "
            "is per-session: `dirtied_at` is compared against the acting session's revalidation "
            "watermark, so one session's sweep cannot shrink another session's queue."
        ),
        states=[
            State("clean", "Revalidated", kind="initial", note="not in this session's review queue"),
            State("dirty", "Dirty", note="changed since this session last revalidated"),
        ],
        transitions=[
            Transition("clean", "dirty", "cascadeDirty",
                       "the claim, its evidence, its justification sets or its state changed — the transitive "
                       "closure over dependents is marked, not just the touched row",
                       "system", "factory.ts cascadeDirty · src/application/frame/merge.ts"),
            Transition("dirty", "clean", "sweep revalidation",
                       "the sweep clears `dirty` but KEEPS `dirtied_at`, so 'how long has this been wrong' "
                       "survives the clear",
                       "system", "src/application/frame/sweep.ts:373"),
            Transition("clean", "clean", "still dirty for you",
                       "dirtied_at ≥ another session's watermark: cleared globally, queued locally",
                       "derived", "src/application/frame/slate.ts · ADR-0022"),
        ],
    )

    disposition = Machine(
        id="session-disposition",
        title="Session disposition toward a claim",
        subject="session_assessments.disposition",
        source="ADR-0007 · ADR-0021 · law VISION:methodic-doubt",
        enum_binding=None,
        note=(
            "One row per (session, claim). Orthogonal to the claim's own state, which only "
            "evidence may move. Disposition is session-relative BY DEFINITION — an acceptance "
            "recorded in another session says nothing about this one, and treating it as global "
            "would reopen exactly the hole ADR-0021 closed."
        ),
        states=[
            State("unreviewed", "Unreviewed", kind="initial", note="what a fresh session inherits for every claim"),
            State("accepted", "Accepted", note="the only disposition that admits the claim as a premise"),
            State("contested", "Contested", note="reviewed and rejected by this session"),
        ],
        transitions=[
            Transition("unreviewed", "accepted", "accept", "recorded by the acting session; required before this "
                       "session may use the claim as a premise (use forces disposition)",
                       "gate", "enforceDispositionGate"),
            Transition("unreviewed", "contested", "contest", "recorded by the acting session with a rationale",
                       "gate", "enforceDispositionGate"),
            Transition("accepted", "contested", "revoke", "a session may withdraw its own acceptance",
                       "gate", "CRUD PATCH /session-assessments"),
            Transition("contested", "accepted", "re-accept", "same row, updated; one row per (session, claim) is "
                       "held by a unique index",
                       "db", "schema.ts session_assessments_session_claim_uq"),
        ],
    )

    conflict = Machine(
        id="conflict",
        title="Contradiction — the conflict edge",
        subject="claim_relationships[type=contradicts].conflict_resolution",
        source="ADR-0014 · law VISION:contradiction",
        note=(
            "Resolution order is prescribed, not free: scope repair first (one side was true of "
            "its own source, time or environment), supersession next, refutation last — reserved "
            "for claims false within their own stated scope. The resolution is stamped on the "
            "edge itself so the conflict cannot silently recur; a recurrence is a NEW edge."
        ),
        states=[
            State("open", "Unresolved", kind="initial", note="conflict_resolution IS NULL; both endpoints quarantined"),
            State("scope-repair", "Resolved — scope repair", kind="terminal",
                  note="each side was true of its own validity context"),
            State("supersession", "Resolved — supersession", kind="terminal", note="one side replaced the other"),
            State("refutation", "Resolved — refutation", kind="terminal",
                  note="one side is false within its own stated scope"),
        ],
        transitions=[
            Transition("open", "scope-repair", "resolve", "preferred: repair the validity context of one side",
                       "gate", "src/application/frame/conflicts.ts"),
            Transition("open", "supersession", "resolve", "second choice: one claim replaces the other",
                       "gate", "src/application/frame/conflicts.ts"),
            Transition("open", "refutation", "resolve", "last resort: drives the loser's quality status to RFT",
                       "gate", "src/application/frame/conflicts.ts"),
            Transition("scope-repair", "scope-repair", "terminal",
                       "re-resolving is refused (rule conflict-already-resolved); a recurrence is a new edge",
                       "gate", "src/application/frame/conflicts.ts"),
        ],
    )

    evidence = Machine(
        id="evidence",
        title="Evidence — admissibility lifecycle",
        subject="evidence.lifecycle",
        source="ADR-0011 · FRAME-VISION v2 (Evidence has strength)",
        note=(
            "Evidence is never deleted, only voided — a retracted paper must stay visible as the "
            "reason a claim once stood. Admissible support requires supports=true AND "
            "lifecycle≠voided, so voiding a row can demote every claim resting on it."
        ),
        states=[
            State("valid", "Valid", kind="initial", note="counts toward the strength floor while it supports"),
            State("voided", "Voided", kind="terminal", note="retained for the audit trail; props nothing up"),
        ],
        transitions=[
            Transition("valid", "voided", "void", "the source was retracted, the computation was wrong, or the "
                       "witness failed to reproduce",
                       "gate", "CRUD PATCH /evidence"),
            Transition("voided", "voided", "terminal", "kept for the record; isAdmissibleSupport already excludes it",
                       "derived", f"{C} isAdmissibleSupport"),
        ],
    )

    clause = Machine(
        id="clause",
        title="Clause — check status (`clauseStatus`)",
        subject="clauses.status",
        source=f"{C} CLAUSE_STATUSES · {V} §4.2",
        enum_binding="CLAUSE_STATUSES",
        note=(
            "The unit the problem verdict is computed from. Verdict-critical types are CL:UNV, "
            "CL:EXT and CL:POST; confidence = satisfied / critical over exactly those. Note what "
            "is NOT here: FRAME enumerates these four statuses and enforces NO transition "
            "relation between them — any status may be written over any other. Every edge below "
            "is therefore `documented`, and that is a real gap, not a rendering choice."
        ),
        states=[
            State("CS:UCK", "Unchecked", kind="initial", note="no verification act has touched this clause"),
            State("CS:SAT", "Satisfied", note="counts toward verdict confidence"),
            State("CS:VIO", "Violated", note="any verdict-critical CS:VIO invalidates V:SOL outright"),
            State("CS:UPV", "Unprovable", note="checked, and shown not decidable by the available means"),
        ],
        transitions=[
            Transition("CS:UCK", "CS:SAT", "check passes", "a verification act satisfied the clause",
                       "documented", f"{V} §4.2 — no transition gate exists"),
            Transition("CS:UCK", "CS:VIO", "check fails", "a verification act violated the clause",
                       "documented", f"{V} §4.2 — no transition gate exists"),
            Transition("CS:UCK", "CS:UPV", "undecidable", "shown unprovable by the available means",
                       "documented", f"{V} §4.2 — no transition gate exists"),
            Transition("CS:SAT", "CS:VIO", "re-check fails", "a later check overturns the satisfaction",
                       "documented", f"{V} §4.2 — no transition gate exists"),
            Transition("CS:VIO", "CS:SAT", "repaired", "the construction was fixed and re-checked",
                       "documented", f"{V} §4.2 — no transition gate exists"),
            Transition("CS:UPV", "CS:SAT", "new method", "a stronger tool decided what was unprovable before",
                       "documented", f"{V} §4.2 — no transition gate exists"),
        ],
    )

    verdict = Machine(
        id="problem-verdict",
        title="Problem — verdict (`problemVerdict`)",
        subject="problems.problem_verdict",
        source=f"{C} deriveProblemVerdictFromClauses + problemVerdictErrors · EPCL §5.2 · {V} §3.1",
        enum_binding="PROBLEM_VERDICTS",
        note=(
            "Two families that behave differently under recompute. V:SOL / V:RUV / V:UNA are "
            "DERIVED from verdict-critical clause satisfaction. V:IMP / V:ENC / V:OPN are "
            "JUDGMENT verdicts — asserted determinations about a problem for which no solution "
            "object is constructed, which clause progress does not speak to, so the recompute "
            "PRESERVES them rather than clobbering them to V:UNA. Only a full verified solution "
            "dominates a judgment verdict. Every judgment verdict carries a write gate that no "
            "amount of clause progress can satisfy."
        ),
        states=[
            State("V:UNA", "Unable to determine", kind="initial",
                  note="also the honest floor: no critical clauses, or a critical CS:VIO"),
            State("V:RUV", "Recalled — unverified", note="≥1 verdict-critical clause unchecked, or GT-3 never fired"),
            State("V:SOL", "Solved", kind="absorbing", note="dominates every judgment verdict"),
            State("V:IMP", "Impossible", note="judgment verdict; preserved under recompute"),
            State("V:ENC", "Exists, no construction", note="judgment verdict; preserved under recompute"),
            State("V:OPN", "Open in the field", note="judgment verdict; preserved under recompute"),
        ],
        transitions=[
            Transition("V:UNA", "V:RUV", "clauses appear", "critical > 0 and not every critical clause is CS:SAT",
                       "derived", f"{C} deriveProblemVerdictFromClauses"),
            Transition("V:RUV", "V:SOL", "GT-3 fires",
                       "confidence = 1.0 AND no critical clause is CS:VIO AND ≥1 GT-3 GateRecord exists for the "
                       "problem — full clause satisfaction WITHOUT the gate derives V:RUV, naming the missing gate",
                       "gate", f"{C} problemVerdictErrors (frame-method §3.1)"),
            Transition("V:RUV", "V:UNA", "clause violated", "any verdict-critical clause goes CS:VIO",
                       "derived", f"{C} deriveProblemVerdictFromClauses"),
            Transition("V:SOL", "V:UNA", "solution invalidated",
                       "a verdict-critical clause goes CS:VIO — solInvalidated makes V:SOL unwritable",
                       "gate", f"{C} problemVerdictErrors"),
            Transition("V:UNA", "V:IMP", "assert impossible",
                       "a cited impossibility theorem WITH authors, year and a formal statement (EPCL RULE V-3/P-1, E-4)",
                       "gate", f"{C} problemVerdictErrors"),
            Transition("V:UNA", "V:ENC", "assert existence",
                       "a Proved existence proof, its parameterRange, the problem's parameterRange, an EXPLICIT "
                       "coversParameterRange assertion (keyword presence is not entailment) and proofVerified",
                       "gate", f"{C} problemVerdictErrors (EPCL AX-7/VU-2)"),
            Transition("V:UNA", "V:OPN", "assert open", "≥1 reference establishing the problem is open in the field",
                       "gate", f"{C} problemVerdictErrors (EPCL RULE V-7)"),
            Transition("V:IMP", "V:IMP", "preserved", "the clause-driven recompute may not clobber a judgment verdict",
                       "derived", f"{C} isJudgmentVerdict"),
            Transition("V:OPN", "V:SOL", "solved anyway",
                       "a complete, non-invalidated, GT-3-gated solution dominates any asserted judgment",
                       "derived", f"{C} deriveProblemVerdictFromClauses (fullSolution)"),
            Transition("V:IMP", "V:SOL", "solved anyway", "same domination rule — the construction refutes the judgment",
                       "derived", f"{C} deriveProblemVerdictFromClauses (fullSolution)"),
            Transition("V:UNA", "V:SOL", "watch fires",
                       "a monitor watch with effect=solves-problem produces a V:SOL delta — still subject to the "
                       "GT-3 gate on write",
                       "derived", f"{C} monitorWatches"),
        ],
    )

    frontier = Machine(
        id="frontier",
        title="Direction — frontier status (`frontierStatus`)",
        subject="directions.status (stored) vs. deriveDirectionFrontier (authority)",
        source=f"{C} deriveDirectionFrontier + trialToFrontierStatus · ADR-0030 · TRAIL §10.2",
        enum_binding="FRONTIER_STATUSES",
        note=(
            "The stored column is NOT the authority. `directions.status` is authored at plan "
            "time and only the watch-delta path ever moves it, so it shadows a value the trial "
            "records already imply — the ungated mirror layer FRAME-VISION forbids. The "
            "derivation is the authority; the stored value is reported beside it and any "
            "disagreement is FLAGGED as drift rather than silently resolved. The first real "
            "trial outcome always displaces the authored guess, however decisive that guess "
            "claimed to be; after that, decisiveness decides: "
            + " ≺ ".join(k for k, _ in sorted(x.frontier_decisiveness.items(), key=lambda kv: kv[1]))
            + ". FR:SOL is FRAME's only extension to the frozen TRAIL value set — TRAIL has no "
            "member for a direction a trial has DISCHARGED, and without one a solved route "
            "reported as FR:UNT, never attempted."
        ),
        states=[
            State("FR:UNT", "Untried", kind="initial", note="never attempted — distinct from 'attempted, moved nothing'"),
            State("FR:VIA", "Viable", note="still open; a deferral or a complexity barrier preserves it"),
            State("FR:RTY", "Retry", note="reinstatement candidate, or an execution fault worth re-running"),
            State("FR:PRM", "Promising", note="a partial result landed"),
            State("FR:BLK", "Blocked", note="a conditional barrier or a knowledge gap stands in the way"),
            State("FR:DED", "Dead", note="excluded, or a Blocking barrier holds; sticky against demotion"),
            State("FR:SOL", "Solved", kind="absorbing", note="a trial constructed AND verified a solution"),
        ],
        transitions=[
            Transition("FR:UNT", "FR:SOL", "TO:SOL", "the trial constructed and verified a solution — every "
                       "targeted clause at CS:SAT (TRAIL RULE TO-1)",
                       "derived", f"{C} trialToFrontierStatus"),
            Transition("FR:UNT", "FR:DED", "TO:EXC / FM:SUN / FM:SIN",
                       "the strategy is excluded, unsound, or provably incomplete for this target",
                       "derived", f"{C} trialToFrontierStatus"),
            Transition("FR:UNT", "FR:BLK", "FM:KNG / FM:PRE", "a knowledge gap or a false prerequisite blocks it",
                       "derived", f"{C} trialToFrontierStatus"),
            Transition("FR:UNT", "FR:VIA", "TO:DEF / FM:CPX",
                       "deferred (TRAIL RULE TO-5 preserves it as viable) or stopped at a complexity barrier",
                       "derived", f"{C} trialToFrontierStatus"),
            Transition("FR:UNT", "FR:RTY", "TO:FAL / FM:EXE / FM:EXI",
                       "failed with an execution fault — the strategy was never actually tested",
                       "derived", f"{C} trialToFrontierStatus"),
            Transition("FR:UNT", "FR:PRM", "TO:PAR", "a partial result; the direction is worth pursuing first",
                       "derived", f"{C} trialToFrontierStatus"),
            Transition("FR:UNT", "FR:UNT", "TO:SUP / unknown",
                       "moves NOTHING. TO:SUP is governed by the trial that superseded it, and an unrecognised "
                       "code must never be laundered into a confident 'untried'",
                       "derived", f"{C} trialToFrontierStatus returns null"),
            Transition("FR:VIA", "FR:PRM", "more decisive", "a later, more decisive outcome overwrites a weaker one",
                       "derived", f"{C} FRONTIER_DECISIVENESS"),
            Transition("FR:RTY", "FR:DED", "more decisive", "same rule, so the result does not depend on trial order",
                       "derived", f"{C} FRONTIER_DECISIVENESS"),
            Transition("FR:PRM", "FR:BLK", "more decisive", "same rule",
                       "derived", f"{C} FRONTIER_DECISIVENESS"),
            Transition("FR:DED", "FR:SOL", "TO:SOL overrides",
                       "FR:SOL is absorbing and dominates FR:DED — a constructed, verified solution is the "
                       "counterexample to its own exclusion. BOTH ids stay in `basis`, so the reviewer sees the "
                       "disagreement instead of inheriting the winner",
                       "derived", f"{C} deriveFrontier"),
            Transition("FR:DED", "FR:RTY", "barrier defeated",
                       "a VALIDATED Bypass (β=0) defeats the barrier — grounded reinstatement, written only over "
                       "FR:UNT/FR:RTY so it is order-independent, and any undefeated barrier still governs",
                       "derived", f"{C} deriveFrontier · ADR-0008 (Dung/Caminada grounded labelling)"),
            Transition("FR:BLK", "FR:PRM", "watch fires",
                       "a monitor watch with effect=unblocks-direction / advances-frontier writes "
                       "resultingStatus ?? FR:PRM",
                       "system", f"{C} monitorWatches"),
            Transition("FR:VIA", "FR:DED", "watch excludes", "effect=excludes-direction writes FR:DED",
                       "system", f"{C} monitorWatches"),
            Transition("FR:SOL", "FR:SOL", "absorbing", "no later trial moves a solved direction",
                       "derived", f"{C} deriveFrontier"),
        ],
    )

    session = Machine(
        id="session",
        title="FrameSession — the reasoning run",
        subject="frame_sessions.verdict / .termination_reason / .revalidated_at",
        source="ADR-0022 · SPARC §11 · frame-vocabulary §1.2 (session-boundary rule)",
        note=(
            "A session is the unit that makes review bounded and re-entrant. Closing one is a "
            "gated act, not a timestamp: a session that records a verdict or a termination "
            "reason is REFUSED (422) while any claim of its problem sits in the transient "
            "VRF×CTD state — verified and contested at once is a state no successor may inherit. "
            "TM-1 additionally requires GT-3 to have passed, with no exceptions."
        ),
        states=[
            State("open", "Open", kind="initial", note="started_at set; verdict and termination_reason both null"),
            State("swept", "Revalidated", note="revalidated_at set — this session's review watermark has moved"),
            State("closed", "Closed", kind="terminal", note="verdict and/or termination_reason recorded"),
        ],
        transitions=[
            Transition("open", "swept", "sweep", "the enumeration sweep runs and stamps this session's watermark; "
                       "before it, `started_at` is the fallback, which makes a fresh session's queue the changes "
                       "made since it opened",
                       "system", "src/application/frame/sweep.ts · ADR-0022"),
            Transition("swept", "swept", "re-sweep", "watermarks are per-session, so one sweep cannot shrink another "
                       "session's queue",
                       "system", "src/application/frame/sweep.ts"),
            Transition("open", "closed", "close",
                       "TM-1 solved+verified (requires GT-3) · TM-2 impossibility proved · TM-3 frontier exhausted · "
                       "TM-4 resource limit · TM-5 user interrupt · TM-6 recognized open. REFUSED while any claim "
                       "of the problem is VRF×CTD",
                       "gate", "factory.ts:1437 assertStableAtSessionBoundary"),
            Transition("swept", "closed", "close", "same gate", "gate", "factory.ts:1437"),
            Transition("closed", "closed", "terminal", "a closed session is a historical record; the successor "
                       "session is a new row that inherits nothing unreviewed",
                       "documented", "FRAME-VISION §clean-slate rule"),
        ],
    )

    watch = Machine(
        id="watch",
        title="Monitor watch — the deferred trigger",
        subject="watches.status",
        source=f"{C} monitorWatches · WATCH_STATUSES",
        note=(
            "A watch is how FRAME records 'this conclusion is contingent on something that has "
            "not happened yet'. It fires only on evidence that carries admissible strength: an "
            "observation tagged E:HEU or E:NIL is discarded and the watch stays pending, because "
            "a heuristic prioritizes investigation and does not prove."
        ),
        states=[
            State("pending", "Pending", kind="initial", note="no usable observation yet"),
            State("triggered", "Triggered", note="emits a frontier / verdict / fact delta"),
            State("dismissed", "Dismissed", kind="terminal", note="skipped outright by the monitor"),
        ],
        transitions=[
            Transition("pending", "triggered", "usable observation",
                       "≥1 observation whose evidenceType is NOT in {E:HEU, E:NIL}",
                       "derived", f"{C} monitorWatches"),
            Transition("pending", "pending", "weak observation only",
                       "every observation is E:HEU or E:NIL — the watch stays pending",
                       "derived", f"{C} WEAK_MONITOR_EVIDENCE"),
            Transition("pending", "dismissed", "dismiss", "an operator judges the trigger no longer relevant",
                       "gate", "CRUD PATCH /watches"),
            Transition("dismissed", "dismissed", "terminal", "a dismissed watch is skipped before its observations "
                       "are even read",
                       "derived", f"{C} monitorWatches"),
        ],
    )

    conformance = Machine(
        id="conformance",
        title="Conformance finding — the self-audit row",
        subject="conformance_findings.resolved_at",
        source="ADR-0027 · src/domain/conformance.ts",
        note=(
            "'This row's stored state is not supported by the record.' Written only by the "
            "reconciliation run — deliberately NOT a CRUD entity, because a client able to "
            "delete a conformance finding could erase the evidence of its own divergence. "
            "`observed_at` is never bumped on re-observation: 'how long has this been wrong' is "
            "the question that separates a fresh bug from rot."
        ),
        states=[
            State("open", "Open", kind="initial", note="one open row per (problem, law, rule, subject)"),
            State("resolved", "Resolved", kind="terminal", note="closed, never deleted"),
        ],
        transitions=[
            Transition("open", "open", "re-observed", "a later run derives it again — the row is NOT duplicated and "
                       "its age is NOT reset",
                       "db", "schema.ts conformance_findings_open_uq (partial, resolved_at IS NULL)"),
            Transition("open", "resolved", "no longer derived", "a later reconciliation run does not reproduce the "
                       "finding",
                       "system", "src/application/frame/reconcile.ts"),
            Transition("resolved", "resolved", "terminal", "the same divergence recurring later is a NEW row with "
                       "its own age, not a resurrection",
                       "db", "schema.ts conformance_findings_open_uq"),
        ],
    )

    node_verdict = Machine(
        id="node-verdict",
        title="Reason-DAG node verdict (`nodeVerdict`)",
        subject="reason DAG node resolution, inside one attempt",
        source=f"{C} NODE_VERDICTS · {V} §3.2",
        enum_binding="NODE_VERDICTS",
        note=(
            "Per-node resolution inside an attempt — do not conflate with the problem verdict. "
            "Roll-up rule: all verdict-critical leaves PROVED ⇒ problem V:SOL. FRAME enumerates "
            "these seven and enforces NO transition relation between them, so every edge here is "
            "`documented`. The set is drawn as the reachability it actually has: UNDETERMINED is "
            "the entry, everything else is an outcome of resolving the node."
        ),
        states=[
            State("UNDETERMINED", "Undetermined", kind="initial", note="not yet resolved"),
            State("PROVED", "Proved", note="the only verdict that feeds the V:SOL roll-up"),
            State("CONFIRMED", "Confirmed"),
            State("PLAUSIBLE", "Plausible"),
            State("IMPLAUSIBLE", "Implausible"),
            State("REFUTED", "Refuted"),
            State("UNREACHABLE", "Unreachable", note="no path in the DAG reaches this node"),
        ],
        transitions=[
            Transition("UNDETERMINED", "PROVED", "resolve", "formally established", "documented", f"{V} §3.2"),
            Transition("UNDETERMINED", "CONFIRMED", "resolve", "checked, short of proof", "documented", f"{V} §3.2"),
            Transition("UNDETERMINED", "PLAUSIBLE", "resolve", "supported, not checked", "documented", f"{V} §3.2"),
            Transition("UNDETERMINED", "IMPLAUSIBLE", "resolve", "evidence leans against it", "documented", f"{V} §3.2"),
            Transition("UNDETERMINED", "REFUTED", "resolve", "shown false", "documented", f"{V} §3.2"),
            Transition("UNDETERMINED", "UNREACHABLE", "prune", "the DAG no longer reaches this node",
                       "documented", f"{V} §3.2"),
            Transition("PLAUSIBLE", "CONFIRMED", "strengthen", "a check landed", "documented", f"{V} §3.2"),
            Transition("CONFIRMED", "PROVED", "strengthen", "a proof landed", "documented", f"{V} §3.2"),
            Transition("PLAUSIBLE", "REFUTED", "overturn", "counter-evidence landed", "documented", f"{V} §3.2"),
        ],
    )

    return [
        claim_quality,
        claim_phase,
        quarantine,
        review,
        disposition,
        conflict,
        evidence,
        clause,
        verdict,
        frontier,
        session,
        watch,
        conformance,
        node_verdict,
    ]


def build_relations(x: Extraction) -> List[Relation]:
    """The two FRAME transition relations that are lookup tables, not graphs."""
    trial_rows = [
        [n, field_name, codes, result, "first match wins" if n == "1" else ""]
        for n, (field_name, codes, result) in (
            (str(i + 1), rule) for i, rule in enumerate(x.trial_rules)
        )
    ]
    trial_rows.append(
        [str(len(x.trial_rules) + 1), "outcome", "TO:SUP | unrecognised", "(no move)",
         "moves nothing — distinct from FR:UNT"]
    )

    trial = Relation(
        id="trial-to-frontier",
        title="Trial outcome × failure mode → frontier status",
        subject="one executed trial, applied to the direction it discharged",
        source=f"{C} trialToFrontierStatus (extracted, in evaluation order)",
        headers=["#", "field", "code", "→ frontier", "note"],
        rows=trial_rows,
        note=(
            "ORDER IS SEMANTIC: the function returns on the first match. TO:SOL is tested before "
            "any failure mode, so a trial that solved the problem is not re-read as blocked or "
            "expensive merely because it also recorded one. Returning `null` — 'this outcome "
            "moves nothing' — is a distinct fact from FR:UNT, 'never attempted'. The previous "
            "fallthrough returned FR:UNT for every unhandled outcome, so a solved trial and an "
            "unattempted direction were indistinguishable in the read model: the ledger reported "
            "a history that never happened (ADR-0030)."
        ),
    )

    legality_rows: List[List[str]] = []
    phases = x.enums["LIFECYCLE_PHASES"]
    for q in x.enums["QUALITY_STATUSES"]:
        row = [q]
        for p in phases:
            if q == "UNK":
                cell = "legal" if p == "ACT" else "ILLEGAL"
            elif q == "OPN":
                cell = "legal" if p in ("ACT", "SUP") else "ILLEGAL"
            elif q == "RFT":
                cell = "legal" if p == "SUP" else "ILLEGAL"
            elif q == "VRF" and p == "CTD":
                cell = "transient"
            else:
                cell = "legal"
            row.append(cell)
        legality_rows.append(row)

    legality = Relation(
        id="claim-legality",
        title="Claim state legality — quality × lifecycle",
        subject="the product state (qualityStatus, lifecyclePhase)",
        source=f"{C} isLegalClaimState · schema.ts claims_legal_state · {V} §1.2",
        headers=["quality \\ phase"] + list(phases),
        rows=legality_rows,
        note=(
            "A claim's state is the PAIR. The public five-name lifecycle "
            "(asserted / assumed / proven / refuted / superseded) and the confidence band are "
            "DERIVED views over it, never stored as the source of truth. `transient` marks "
            "VRF×CTD: legal to hold inside a session, refused at the session boundary — "
            "verified and contested at once is not a state a successor may inherit. This matrix "
            "is one of the few FRAME rules with a real database backstop: the CHECK constraint "
            "`claims_legal_state` holds all three reachability rules independently of the API."
        ),
    )

    return [legality, trial]


# --------------------------------------------------------------------------- #
# Parity check — the declared model against the extracted source
# --------------------------------------------------------------------------- #


def check_parity(machines: List[Machine], x: Extraction) -> Tuple[List[str], List[str]]:
    """Return (failures, notes). Failures mean the diagram would lie."""
    failures: List[str] = []
    notes: List[str] = []

    for m in machines:
        if not m.enum_binding:
            continue
        declared = set(m.concrete_states())
        actual = set(x.enums.get(m.enum_binding, []))
        if not actual:
            failures.append(f"{m.id}: enum {m.enum_binding} not found in the source")
            continue
        missing = actual - declared
        extra = declared - actual
        if missing:
            failures.append(
                f"{m.id}: {m.enum_binding} gained {sorted(missing)} — the diagram omits a real state"
            )
        if extra:
            failures.append(
                f"{m.id}: declares {sorted(extra)}, which {m.enum_binding} does not contain"
            )

    # The claim quality relation, as the AUTHORED write path defines it.
    quality = next(m for m in machines if m.id == "claim-quality")
    authored = {
        (a, b) for a, b, _, lane in quality.expanded_transitions() if lane in ("gate", "db")
    }
    actual_pairs = {
        (src, dst) for src, dsts in x.claim_quality_transitions.items() for dst in dsts
    }
    # The supersession escape hatch is an edge of the machine, not a member of the
    # matrix: claimTransitionErrors returns early on phase → SUP. Exclude it here
    # or the comparison would demand the matrix contain what it deliberately bypasses.
    escape = {
        (a, b)
        for a, b, event, _ in quality.expanded_transitions()
        if event == "supersede"
    }
    authored -= escape

    if authored - actual_pairs:
        failures.append(
            "claim-quality: declared gated edges absent from CLAIM_QUALITY_TRANSITIONS: "
            + ", ".join(f"{a}->{b}" for a, b in sorted(authored - actual_pairs))
        )
    if actual_pairs - authored:
        failures.append(
            "claim-quality: CLAIM_QUALITY_TRANSITIONS permits edges the diagram omits: "
            + ", ".join(f"{a}->{b}" for a, b in sorted(actual_pairs - authored))
        )

    # System-lane edges that the authored matrix forbids. Not a failure — it is
    # the finding. A system mutation that the write path would refuse is exactly
    # what the `system` lane exists to make visible.
    for src, dst, event, lane in quality.expanded_transitions():
        if lane != "system":
            continue
        if dst not in x.claim_quality_transitions.get(src, []):
            notes.append(
                f"claim-quality: {src} -> {dst} ({event}) is performed by a system mutation and "
                f"would be REFUSED as an authored write — CLAIM_QUALITY_TRANSITIONS[{src}] = "
                f"{x.claim_quality_transitions.get(src, [])}"
            )

    frontier = next(m for m in machines if m.id == "frontier")
    declared_targets = {t.dst for t in frontier.transitions}
    rule_targets = {result for _, _, result in x.trial_rules}
    if rule_targets - declared_targets:
        failures.append(
            "frontier: trialToFrontierStatus can produce statuses the diagram has no edge for: "
            + ", ".join(sorted(rule_targets - declared_targets))
        )

    order = x.frontier_decisiveness
    missing_order = set(x.enums["FRONTIER_STATUSES"]) - set(order)
    if missing_order:
        failures.append(
            f"frontier: FRONTIER_DECISIVENESS has no rank for {sorted(missing_order)} — "
            "the most-decisive-wins rule is undefined for them"
        )

    for machine_id, column, expected in (
        ("claim-quality", "quality_status", None),
        ("claim-phase", "lifecycle_phase", "ACT"),
    ):
        default = x.column_defaults.get(column)
        if default is None:
            notes.append(f"{machine_id}: no column default extracted for {column}")
            continue
        if expected and default != expected:
            failures.append(
                f"{machine_id}: {column} defaults to {default!r}, but the diagram marks "
                f"{expected!r} as the initial state"
            )

    # The quality machine's initial state is the DB default, which is NOT the
    # vocabulary's "no evidence" default. Say so rather than letting the reader
    # assume UNK.
    q_default = x.column_defaults.get("quality_status")
    if q_default:
        notes.append(
            f"claim-quality: a new claim starts at {q_default} (claims.quality_status default), "
            "not at UNK — UNK is the vocabulary's 'no evidence either way' value, which the "
            "write path never assigns on its own"
        )

    return failures, notes


# --------------------------------------------------------------------------- #
# Layout
# --------------------------------------------------------------------------- #

PANEL_W = 760.0
PANEL_PAD = 18.0
NODE_H = 34.0
CLUSTER_H = 46.0
RANK_GAP = 96.0
ROW_GAP = 26.0
CHAR_W = 6.4  # ~11px sans advance
TITLE_H = 24.0
MARGIN = 32.0
COL_GAP = 34.0


@dataclass
class Node:
    id: str
    label: str
    kind: str
    entry: bool = False
    x: float = 0.0
    y: float = 0.0
    w: float = 0.0
    h: float = 0.0
    rank: int = 0

    @property
    def cx(self) -> float:
        return self.x + self.w / 2

    @property
    def cy(self) -> float:
        return self.y + self.h / 2


@dataclass
class Panel:
    machine_id: str
    title: str
    subject: str
    source: str
    note: str
    nodes: List[Node]
    #: (badge number, transition, drawn source node id, drawn target node id)
    edges: List[Tuple[int, Transition, str, str]]
    legend_lines: List[Tuple[str, str]]  # (kind, text)
    graph_w: float = 0.0
    graph_h: float = 0.0
    h: float = 0.0
    x: float = 0.0
    y: float = 0.0
    table: Optional[Relation] = None


def _node_width(label: str, kind: str) -> float:
    return max(84.0, len(label) * CHAR_W + 26.0) if kind != "cluster" else PANEL_W * 0.42


def rank_nodes(nodes: List[Node], edges: List[Tuple[str, str]]) -> None:
    """BFS rank from the declared initial states; unreached nodes follow the last rank."""
    by_id = {n.id: n for n in nodes}
    adj: Dict[str, List[str]] = {n.id: [] for n in nodes}
    for src, dst in edges:
        if src != dst and src in by_id and dst in by_id:
            adj[src].append(dst)

    incoming: Dict[str, int] = {n.id: 0 for n in nodes}
    for src, dst in edges:
        if src != dst and dst in by_id:
            incoming[dst] += 1

    seeds = [n.id for n in nodes if n.kind in ("initial", "cluster")]
    if not seeds:
        seeds = [n.id for n in nodes if incoming[n.id] == 0]
    if not seeds:
        seeds = [nodes[0].id]

    rank: Dict[str, int] = {s: 0 for s in seeds}
    queue = list(seeds)
    while queue:
        cur = queue.pop(0)
        for nxt in adj[cur]:
            if nxt not in rank:
                rank[nxt] = rank[cur] + 1
                queue.append(nxt)
    fallback = max(rank.values(), default=0) + 1
    for n in nodes:
        n.rank = rank.get(n.id, fallback)


def order_within_ranks(nodes: List[Node], edges: List[Tuple[str, str]]) -> Dict[int, List[Node]]:
    """Two barycenter passes — enough to untangle graphs this small."""
    by_rank: Dict[int, List[Node]] = {}
    for n in nodes:
        by_rank.setdefault(n.rank, []).append(n)

    pos = {n.id: float(i) for r in sorted(by_rank) for i, n in enumerate(by_rank[r])}
    preds: Dict[str, List[str]] = {n.id: [] for n in nodes}
    for src, dst in edges:
        if src != dst and src in pos and dst in pos:
            preds[dst].append(src)

    for _ in range(2):
        for r in sorted(by_rank):
            if r == 0:
                continue
            group = by_rank[r]
            group.sort(key=lambda n: (
                sum(pos[p] for p in preds[n.id]) / len(preds[n.id]) if preds[n.id] else pos[n.id]
            ))
            for i, n in enumerate(group):
                pos[n.id] = float(i)
    return by_rank


def layout_graph(machine: Machine) -> Tuple[List[Node], List[Tuple[str, str]], float, float]:
    nodes = [
        Node(
            id=s.id,
            label=(" · ".join(s.members) if s.kind == "cluster" else s.id),
            kind=s.kind,
            entry=s.entry or s.kind == "initial",
        )
        for s in machine.states
    ]
    for n in nodes:
        n.w = _node_width(n.label, n.kind)
        n.h = CLUSTER_H if n.kind == "cluster" else NODE_H

    # An edge may name a cluster member; it is DRAWN against the cluster box.
    drawn = [(machine.node_for(t.src), machine.node_for(t.dst)) for t in machine.transitions]

    rank_nodes(nodes, drawn)
    by_rank = order_within_ranks(nodes, drawn)

    # Column x positions from the widest node in each rank.
    ranks = sorted(by_rank)
    x_cursor = 40.0  # room for the initial-state marker
    col_x: Dict[int, float] = {}
    for r in ranks:
        col_x[r] = x_cursor
        x_cursor += max(n.w for n in by_rank[r]) + RANK_GAP

    # Self-loops are drawn ABOVE their node, so a node carrying several of them
    # needs its headroom reserved in the layout — otherwise stacked loops climb
    # into the box above and the diagram lies about which state they belong to.
    loop_count: Dict[str, int] = {}
    for src, dst in drawn:
        if src == dst:
            loop_count[src] = loop_count.get(src, 0) + 1
    reach = {n.id: (34.0 + (loop_count[n.id] - 1) * 20.0 + 12.0) if loop_count.get(n.id) else 8.0
             for n in nodes}

    def block_height(group: List[Node]) -> float:
        return sum(reach[n.id] + n.h for n in group) + ROW_GAP * (len(group) - 1)

    tallest = max(block_height(group) for group in by_rank.values())
    for r in ranks:
        group = by_rank[r]
        y = 12.0 + (tallest - block_height(group)) / 2
        for n in group:
            n.x = col_x[r]
            n.y = y + reach[n.id]
            y += reach[n.id] + n.h + ROW_GAP

    width = x_cursor - RANK_GAP + 40.0
    height = tallest + 76.0
    return nodes, drawn, width, height


# --------------------------------------------------------------------------- #
# SVG rendering
# --------------------------------------------------------------------------- #

INK = "#0f172a"
MUTED = "#64748b"
FAINT = "#94a3b8"
PAPER = "#ffffff"
GROUND = "#f8fafc"

LANE_STYLE = {
    "gate": {"stroke": "#0f172a", "dash": "", "width": 1.5},
    "db": {"stroke": "#1d4ed8", "dash": "", "width": 1.5},
    "system": {"stroke": "#b45309", "dash": "", "width": 1.5},
    "derived": {"stroke": "#0d9488", "dash": "6 4", "width": 1.4},
    "documented": {"stroke": "#94a3b8", "dash": "2 4", "width": 1.3},
}

KIND_STYLE = {
    "normal": {"fill": "#ffffff", "stroke": "#334155", "width": 1.4},
    "initial": {"fill": "#ecfdf5", "stroke": "#047857", "width": 1.8},
    "terminal": {"fill": "#fef2f2", "stroke": "#b91c1c", "width": 1.8},
    "absorbing": {"fill": "#eff6ff", "stroke": "#1d4ed8", "width": 1.8},
    "cluster": {"fill": "#f8fafc", "stroke": "#64748b", "width": 1.4},
}


def esc(s: object) -> str:
    return html.escape(str(s), quote=True)


def wrap(text: str, width_px: float, size: float) -> List[str]:
    chars = max(20, int(width_px / (size * 0.545)))
    return textwrap.wrap(text, chars) or [""]


def _anchor(n: Node, side: str) -> Tuple[float, float]:
    if side == "r":
        return n.x + n.w, n.cy
    if side == "l":
        return n.x, n.cy
    if side == "t":
        return n.cx, n.y
    return n.cx, n.y + n.h


def _edge_geometry(
    a: Node, b: Node, loop_index: int = 0, parallel_index: int = 0
) -> Tuple[str, float, float]:
    """Bezier path plus the (x, y) midpoint where the badge goes.

    ``loop_index`` stacks concurrent self-loops on the same node so two rules
    that both hold a state in place stay separately readable; ``parallel_index``
    does the same for two transitions between the SAME pair of nodes — which
    FRAME has several of, because one pair can be crossed by a gated write and
    by a system mutation that answers to different rules.
    """
    if a.id == b.id:  # self-loop: arc over the top
        x, y = a.cx, a.y
        reach = 34.0 + loop_index * 20.0
        span = 16.0 + loop_index * 9.0
        path = (
            f"M {x - span:.1f} {y:.1f} C {x - span - 10:.1f} {y - reach:.1f}, "
            f"{x + span + 10:.1f} {y - reach:.1f}, {x + span:.1f} {y:.1f}"
        )
        return path, x, y - reach * 0.72

    if b.rank > a.rank:  # forward
        sx, sy = _anchor(a, "r")
        tx, ty = _anchor(b, "l")
        dx = max(36.0, (tx - sx) * 0.5)
        lift = parallel_index * 22.0
        path = (
            f"M {sx:.1f} {sy:.1f} C {sx + dx:.1f} {sy - lift:.1f}, "
            f"{tx - dx:.1f} {ty - lift:.1f}, {tx:.1f} {ty:.1f}"
        )
        return path, (sx + tx) / 2, (sy + ty) / 2 - 4 - lift * 0.75

    if b.rank < a.rank:  # backward — routed under both boxes
        sx, sy = _anchor(a, "b")
        tx, ty = _anchor(b, "b")
        drop = 34.0 + abs(a.rank - b.rank) * 8.0 + parallel_index * 24.0
        path = (
            f"M {sx:.1f} {sy:.1f} C {sx:.1f} {sy + drop:.1f}, "
            f"{tx:.1f} {ty + drop:.1f}, {tx:.1f} {ty:.1f}"
        )
        return path, (sx + tx) / 2, max(sy, ty) + drop * 0.75

    # same rank — arc out to the right of both
    sx, sy = _anchor(a, "r")
    tx, ty = _anchor(b, "r")
    bulge = 46.0 + parallel_index * 26.0
    path = (
        f"M {sx:.1f} {sy:.1f} C {sx + bulge:.1f} {sy:.1f}, "
        f"{tx + bulge:.1f} {ty:.1f}, {tx:.1f} {ty:.1f}"
    )
    return path, max(sx, tx) + bulge * 0.72, (sy + ty) / 2


def build_panel(machine: Machine) -> Panel:
    nodes, drawn, gw, gh = layout_graph(machine)
    edges = [
        (i, t, drawn[i - 1][0], drawn[i - 1][1])
        for i, t in enumerate(machine.transitions, start=1)
    ]
    legend: List[Tuple[str, str]] = []
    for i, t, _, _ in edges:
        head = f"{i}. {t.src} → {t.dst}   [{t.event}]   ·{t.lane}·"
        legend.append(("head", head))
        for line in wrap(f"{t.guard}", PANEL_W - 2 * PANEL_PAD - 18, 9.5):
            legend.append(("body", line))
        legend.append(("cite", t.source))
    return Panel(
        machine_id=machine.id,
        title=machine.title,
        subject=machine.subject,
        source=machine.source,
        note=machine.note,
        nodes=nodes,
        edges=edges,
        legend_lines=legend,
        graph_w=gw,
        graph_h=gh,
    )


def measure_panel(p: Panel) -> None:
    note_lines = len(wrap(p.note, PANEL_W - 2 * PANEL_PAD, 10.0)) if p.note else 0
    legend_h = 0.0
    for kind, _ in p.legend_lines:
        legend_h += {"head": 15.0, "body": 12.0, "cite": 13.0}[kind]
    p.h = (
        TITLE_H
        + 14.0            # subject line
        + 13.0            # source line
        + note_lines * 12.5
        + 10.0
        + p.graph_h
        + 14.0            # divider
        + legend_h
        + PANEL_PAD * 2
    )


def measure_table_panel(r: Relation) -> Tuple[float, List[float]]:
    """Height of a relation panel, plus its column widths."""
    n_cols = len(r.headers)
    widths: List[float] = []
    for i in range(n_cols):
        longest = max([len(r.headers[i])] + [len(row[i]) for row in r.rows if i < len(row)])
        widths.append(min(PANEL_W * 0.42, max(52.0, longest * 6.0 + 16.0)))
    scale = (PANEL_W - 2 * PANEL_PAD) / max(sum(widths), 1.0)
    if scale < 1.0:
        widths = [w * scale for w in widths]
    note_lines = len(wrap(r.note, PANEL_W - 2 * PANEL_PAD, 10.0)) if r.note else 0
    h = (
        TITLE_H + 14.0 + 13.0 + note_lines * 12.5 + 12.0
        + 18.0 + len(r.rows) * 15.0 + PANEL_PAD * 2
    )
    return h, widths


def render_panel_svg(p: Panel) -> str:
    out: List[str] = []
    out.append(f'<g transform="translate({p.x:.1f},{p.y:.1f})">')
    out.append(
        f'<rect x="0" y="0" width="{PANEL_W:.0f}" height="{p.h:.1f}" rx="10" '
        f'fill="{PAPER}" stroke="#e2e8f0" stroke-width="1.2" filter="url(#sh)"/>'
    )
    y = PANEL_PAD + 12.0
    out.append(
        f'<text x="{PANEL_PAD:.0f}" y="{y:.1f}" font-size="14.5" font-weight="700" '
        f'fill="{INK}">{esc(p.title)}</text>'
    )
    y += 14.0
    out.append(
        f'<text x="{PANEL_PAD:.0f}" y="{y:.1f}" font-size="9.5" fill="{MUTED}" '
        f'font-family="ui-monospace, monospace">{esc(p.subject)}</text>'
    )
    y += 13.0
    out.append(f'<text x="{PANEL_PAD:.0f}" y="{y:.1f}" font-size="9" fill="{FAINT}">{esc(p.source)}</text>')

    if p.note:
        for line in wrap(p.note, PANEL_W - 2 * PANEL_PAD, 10.0):
            y += 12.5
            out.append(f'<text x="{PANEL_PAD:.0f}" y="{y:.1f}" font-size="10" fill="#475569">{esc(line)}</text>')

    y += 10.0
    graph_top = y
    # Centre the graph in the panel: the rank layout is only as wide as it needs
    # to be, and a narrow machine pinned to the left reads as a cropped drawing.
    graph_left = PANEL_PAD + max(0.0, (PANEL_W - 2 * PANEL_PAD - p.graph_w) / 2)
    out.append(f'<g transform="translate({graph_left:.1f},{graph_top:.1f})">')

    by_id = {n.id: n for n in p.nodes}

    out.append('<g stroke-linecap="round">')
    loops: Dict[str, int] = {}
    parallels: Dict[Tuple[str, str], int] = {}
    for i, t, src_node, dst_node in p.edges:
        a, b = by_id.get(src_node), by_id.get(dst_node)
        if a is None or b is None:
            continue
        style = LANE_STYLE[t.lane]
        loop_index = parallel_index = 0
        if a.id == b.id:
            loop_index = loops.get(a.id, 0)
            loops[a.id] = loop_index + 1
        else:
            key = (a.id, b.id)
            parallel_index = parallels.get(key, 0)
            parallels[key] = parallel_index + 1
        path, mx, my = _edge_geometry(a, b, loop_index, parallel_index)
        dash = f' stroke-dasharray="{style["dash"]}"' if style["dash"] else ""
        out.append(
            f'<path d="{path}" fill="none" stroke="{style["stroke"]}" '
            f'stroke-width="{style["width"]}"{dash} marker-end="url(#arrow-{t.lane})"/>'
        )
        out.append(
            f'<circle cx="{mx:.1f}" cy="{my:.1f}" r="8" fill="{PAPER}" '
            f'stroke="{style["stroke"]}" stroke-width="1.1"/>'
            f'<text x="{mx:.1f}" y="{my + 3.2:.1f}" font-size="9" font-weight="700" '
            f'text-anchor="middle" fill="{style["stroke"]}">{i}</text>'
        )
    out.append("</g>")

    for n in p.nodes:
        style = KIND_STYLE.get(n.kind, KIND_STYLE["normal"])
        if n.entry:
            out.append(
                f'<circle cx="{n.x - 22:.1f}" cy="{n.cy:.1f}" r="5" fill="{INK}"/>'
                f'<line x1="{n.x - 17:.1f}" y1="{n.cy:.1f}" x2="{n.x - 3:.1f}" y2="{n.cy:.1f}" '
                f'stroke="{INK}" stroke-width="1.5" marker-end="url(#arrow-gate)"/>'
            )
        if n.kind in ("terminal", "absorbing"):
            out.append(
                f'<rect x="{n.x - 3:.1f}" y="{n.y - 3:.1f}" width="{n.w + 6:.1f}" '
                f'height="{n.h + 6:.1f}" rx="10" fill="none" stroke="{style["stroke"]}" '
                f'stroke-width="1" opacity="0.55"/>'
            )
        out.append(
            f'<rect x="{n.x:.1f}" y="{n.y:.1f}" width="{n.w:.1f}" height="{n.h:.1f}" rx="8" '
            f'fill="{style["fill"]}" stroke="{style["stroke"]}" stroke-width="{style["width"]}"/>'
        )
        if n.kind == "cluster":
            out.append(
                f'<text x="{n.cx:.1f}" y="{n.y + 18:.1f}" font-size="10.5" font-weight="600" '
                f'text-anchor="middle" fill="{INK}" font-family="ui-monospace, monospace">'
                f'{esc(n.label)}</text>'
                f'<text x="{n.cx:.1f}" y="{n.y + 33:.1f}" font-size="9" text-anchor="middle" '
                f'fill="{MUTED}">open nodes — any → any</text>'
            )
        else:
            out.append(
                f'<text x="{n.cx:.1f}" y="{n.cy + 4.2:.1f}" font-size="11.5" font-weight="700" '
                f'text-anchor="middle" fill="{INK}" font-family="ui-monospace, monospace">'
                f'{esc(n.label)}</text>'
            )
    out.append("</g>")

    y = graph_top + p.graph_h
    out.append(
        f'<line x1="{PANEL_PAD:.0f}" y1="{y:.1f}" x2="{PANEL_W - PANEL_PAD:.0f}" y2="{y:.1f}" '
        f'stroke="#e2e8f0" stroke-width="1"/>'
    )
    y += 6.0
    for kind, text in p.legend_lines:
        if kind == "head":
            y += 15.0
            out.append(
                f'<text x="{PANEL_PAD:.0f}" y="{y:.1f}" font-size="10" font-weight="700" '
                f'fill="{INK}" font-family="ui-monospace, monospace">{esc(text)}</text>'
            )
        elif kind == "body":
            y += 12.0
            out.append(
                f'<text x="{PANEL_PAD + 16:.0f}" y="{y:.1f}" font-size="9.5" fill="#475569">'
                f'{esc(text)}</text>'
            )
        else:
            y += 13.0
            out.append(
                f'<text x="{PANEL_PAD + 16:.0f}" y="{y:.1f}" font-size="8.5" fill="{FAINT}" '
                f'font-style="italic">{esc(text)}</text>'
            )
    out.append("</g>")
    return "\n".join(out)


def render_table_svg(r: Relation, x: float, y: float, h: float, widths: List[float]) -> str:
    out: List[str] = [f'<g transform="translate({x:.1f},{y:.1f})">']
    out.append(
        f'<rect x="0" y="0" width="{PANEL_W:.0f}" height="{h:.1f}" rx="10" fill="{PAPER}" '
        f'stroke="#e2e8f0" stroke-width="1.2" filter="url(#sh)"/>'
    )
    cy = PANEL_PAD + 12.0
    out.append(
        f'<text x="{PANEL_PAD:.0f}" y="{cy:.1f}" font-size="14.5" font-weight="700" '
        f'fill="{INK}">{esc(r.title)}</text>'
    )
    cy += 14.0
    out.append(
        f'<text x="{PANEL_PAD:.0f}" y="{cy:.1f}" font-size="9.5" fill="{MUTED}">{esc(r.subject)}</text>'
    )
    cy += 13.0
    out.append(f'<text x="{PANEL_PAD:.0f}" y="{cy:.1f}" font-size="9" fill="{FAINT}">{esc(r.source)}</text>')
    if r.note:
        for line in wrap(r.note, PANEL_W - 2 * PANEL_PAD, 10.0):
            cy += 12.5
            out.append(f'<text x="{PANEL_PAD:.0f}" y="{cy:.1f}" font-size="10" fill="#475569">{esc(line)}</text>')
    cy += 16.0

    xs: List[float] = []
    cursor = PANEL_PAD
    for w in widths:
        xs.append(cursor)
        cursor += w
    for i, head in enumerate(r.headers):
        out.append(
            f'<text x="{xs[i]:.1f}" y="{cy:.1f}" font-size="9.5" font-weight="700" fill="{MUTED}">'
            f'{esc(head)}</text>'
        )
    cy += 4.0
    out.append(
        f'<line x1="{PANEL_PAD:.0f}" y1="{cy:.1f}" x2="{PANEL_W - PANEL_PAD:.0f}" y2="{cy:.1f}" '
        f'stroke="#cbd5e1" stroke-width="1"/>'
    )
    for row in r.rows:
        cy += 15.0
        for i, cell in enumerate(row[: len(xs)]):
            fill = INK
            weight = "400"
            if cell == "ILLEGAL":
                fill = "#b91c1c"
                weight = "700"
            elif cell == "transient":
                fill = "#b45309"
                weight = "700"
            elif cell == "legal":
                fill = "#047857"
            out.append(
                f'<text x="{xs[i]:.1f}" y="{cy:.1f}" font-size="9.5" fill="{fill}" '
                f'font-weight="{weight}" font-family="ui-monospace, monospace">{esc(cell)}</text>'
            )
    out.append("</g>")
    return "\n".join(out)


def render_svg(machines: List[Machine], relations: List[Relation], source_note: str) -> str:
    panels = [build_panel(m) for m in machines]
    for p in panels:
        measure_panel(p)

    table_sizes = [measure_table_panel(r) for r in relations]

    header_h = 96.0
    legend_h = 74.0
    n_cols = 2 if len(panels) + len(relations) > 3 else 1
    col_bottom = [header_h + legend_h + MARGIN] * n_cols
    col_x = [MARGIN + i * (PANEL_W + COL_GAP) for i in range(n_cols)]

    placed_tables: List[Tuple[Relation, float, float, float, List[float]]] = []
    for r, (h, widths) in zip(relations, table_sizes):
        c = min(range(n_cols), key=lambda i: col_bottom[i])
        placed_tables.append((r, col_x[c], col_bottom[c], h, widths))
        col_bottom[c] += h + COL_GAP

    for p in panels:
        c = min(range(n_cols), key=lambda i: col_bottom[i])
        p.x, p.y = col_x[c], col_bottom[c]
        col_bottom[c] += p.h + COL_GAP

    width = MARGIN * 2 + n_cols * PANEL_W + (n_cols - 1) * COL_GAP
    height = max(col_bottom) - COL_GAP + MARGIN

    out: List[str] = []
    out.append(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width:.0f}" height="{height:.0f}" '
        f'viewBox="0 0 {width:.0f} {height:.0f}" '
        f'font-family="ui-sans-serif, system-ui, -apple-system, sans-serif">'
    )
    defs = [
        '<defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%">'
        '<feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#0f172a" flood-opacity="0.12"/>'
        "</filter>"
    ]
    for lane, style in LANE_STYLE.items():
        defs.append(
            f'<marker id="arrow-{lane}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" '
            f'markerHeight="7" orient="auto-start-reverse">'
            f'<path d="M 0 0 L 10 5 L 0 10 z" fill="{style["stroke"]}"/></marker>'
        )
    defs.append("</defs>")
    out.append("".join(defs))
    out.append(f'<rect width="{width:.0f}" height="{height:.0f}" fill="{GROUND}"/>')

    out.append(
        f'<text x="{MARGIN:.0f}" y="46" font-size="26" font-weight="800" fill="{INK}">'
        f'FRAME protocol — complete state diagram</text>'
    )
    out.append(
        f'<text x="{MARGIN:.0f}" y="68" font-size="11.5" fill="{MUTED}">'
        f'{len(machines)} state machines · '
        f'{sum(len(m.transitions) for m in machines)} transitions · '
        f'{len(relations)} transition relations · every edge carries its guard, its enforcement '
        f'lane and its citation</text>'
    )
    out.append(
        f'<text x="{MARGIN:.0f}" y="85" font-size="10" fill="{FAINT}">{esc(source_note)}</text>'
    )

    lx = MARGIN
    ly = header_h + 22
    out.append(
        f'<text x="{lx:.0f}" y="{ly - 14:.0f}" font-size="10.5" font-weight="700" fill="{MUTED}">'
        f'ENFORCEMENT LANE — how each transition is actually held</text>'
    )
    for lane in LANES:
        style = LANE_STYLE[lane]
        dash = f' stroke-dasharray="{style["dash"]}"' if style["dash"] else ""
        out.append(
            f'<line x1="{lx:.0f}" y1="{ly:.0f}" x2="{lx + 30:.0f}" y2="{ly:.0f}" '
            f'stroke="{style["stroke"]}" stroke-width="{style["width"]}"{dash} '
            f'marker-end="url(#arrow-{lane})"/>'
        )
        out.append(
            f'<text x="{lx + 36:.0f}" y="{ly + 3.5:.0f}" font-size="10" font-weight="700" '
            f'fill="{style["stroke"]}">{lane}</text>'
        )
        out.append(
            f'<text x="{lx + 36 + len(lane) * 6.4 + 8:.0f}" y="{ly + 3.5:.0f}" font-size="9.5" '
            f'fill="{MUTED}">— {esc(LANE_NOTE[lane])}</text>'
        )
        ly += 15.0
        if lane == "system":
            lx = MARGIN + PANEL_W + COL_GAP if n_cols > 1 else MARGIN
            ly = header_h + 22 if n_cols > 1 else ly

    for r, tx, ty, th, widths in placed_tables:
        out.append(render_table_svg(r, tx, ty, th, widths))
    for p in panels:
        out.append(render_panel_svg(p))

    out.append(
        f'<text x="{MARGIN:.0f}" y="{height - 12:.0f}" font-size="9.5" fill="{FAINT}">'
        f'● initial state · double border = terminal / absorbing · numbered badge indexes the '
        f'transition table below each graph · generated by {TOOL_ID}</text>'
    )
    out.append("</svg>")
    return "\n".join(out)


# --------------------------------------------------------------------------- #
# Mermaid / DOT / Markdown / JSON
# --------------------------------------------------------------------------- #


def _mmd_id(sid: str) -> str:
    return re.sub(r"[^A-Za-z0-9_]", "_", sid)


def render_mermaid(machines: List[Machine], relations: List[Relation]) -> str:
    out: List[str] = ["%% FRAME protocol — complete state diagram", f"%% generated by {TOOL_ID}", ""]
    for m in machines:
        out.append(f"%% ── {m.title} ── {m.source}")
        out.append("stateDiagram-v2")
        out.append(f"    direction LR")
        out.append(f"    state \"{m.title}\" as _{_mmd_id(m.id)} {{")
        for s in m.states:
            label = " · ".join(s.members) if s.kind == "cluster" else s.id
            out.append(f"        {_mmd_id(s.id)} : {label}")
            if s.kind == "initial":
                out.append(f"        [*] --> {_mmd_id(s.id)}")
        for t in m.transitions:
            note = f"{t.event} ({t.lane})"
            out.append(f"        {_mmd_id(t.src)} --> {_mmd_id(t.dst)} : {note}")
        for s in m.states:
            if s.kind in ("terminal",):
                out.append(f"        {_mmd_id(s.id)} --> [*]")
        out.append("    }")
        out.append("")
    for r in relations:
        out.append(f"%% ── {r.title} ── {r.source}")
        out.append("%% | " + " | ".join(r.headers) + " |")
        for row in r.rows:
            out.append("%% | " + " | ".join(row) + " |")
        out.append("")
    return "\n".join(out)


def render_dot(machines: List[Machine]) -> str:
    out: List[str] = [
        "// FRAME protocol — complete state diagram",
        f"// generated by {TOOL_ID}",
        "digraph frame {",
        '  graph [rankdir=LR, fontname="Helvetica", compound=true, splines=true];',
        '  node  [shape=box, style="rounded,filled", fillcolor="#ffffff", fontname="Helvetica", fontsize=11];',
        '  edge  [fontname="Helvetica", fontsize=9];',
    ]
    for m in machines:
        out.append(f'  subgraph "cluster_{m.id}" {{')
        out.append(f'    label="{m.title}\\n{m.source}"; fontsize=12; color="#cbd5e1";')
        for s in m.states:
            label = "\\n".join([s.id, s.name]) if s.name else s.id
            if s.kind == "cluster":
                label = "\\n".join([" · ".join(s.members), "open nodes — any → any"])
            fill = {
                "initial": "#ecfdf5",
                "terminal": "#fef2f2",
                "absorbing": "#eff6ff",
                "cluster": "#f8fafc",
            }.get(s.kind, "#ffffff")
            peripheries = 2 if s.kind in ("terminal", "absorbing") else 1
            out.append(
                f'    "{m.id}:{s.id}" [label="{label}", fillcolor="{fill}", peripheries={peripheries}];'
            )
        for t in m.transitions:
            style = {"derived": "dashed", "documented": "dotted"}.get(t.lane, "solid")
            color = LANE_STYLE[t.lane]["stroke"]
            out.append(
                f'    "{m.id}:{t.src}" -> "{m.id}:{t.dst}" '
                f'[label="{t.event}", style={style}, color="{color}"];'
            )
        out.append("  }")
    out.append("}")
    return "\n".join(out)


def render_markdown(machines: List[Machine], relations: List[Relation], today: str, source_note: str) -> str:
    out: List[str] = [
        "---",
        "disclaimer:",
        "  notice: >-",
        "    No information within this document should be taken for granted.",
        "    Any statement or premise not backed by a real logical definition",
        "    or verifiable reference may be invalid, erroneous, or a hallucination.",
        f'  generated_by: "{TOOL_ID}"',
        f'  date: "{today}"',
        "---",
        "",
        "# FRAME protocol — complete state diagram",
        "",
        "## Disclaimer",
        "",
        "This work is subject to the methodological caveats and commitments described in "
        "[@DISCLAIMER.md](../../DISCLAIMER.md).",
        "> No statement or premise not backed by a real logical definition or verifiable "
        "reference should be taken for granted.",
        "",
        f"{source_note}",
        "",
        "## Enforcement lanes",
        "",
        "| Lane | Meaning |",
        "|---|---|",
    ]
    for lane in LANES:
        out.append(f"| `{lane}` | {LANE_NOTE[lane]} |")
    out.append("")
    out.append(
        "The `documented` lane is the honest one: those transitions are specified and nothing "
        "in the system holds them."
    )
    out.append("")

    for r in relations:
        out.append(f"## {r.title}")
        out.append("")
        out.append(f"*{r.subject}* — `{r.source}`")
        out.append("")
        if r.note:
            out.append(r.note)
            out.append("")
        out.append("| " + " | ".join(r.headers) + " |")
        out.append("|" + "---|" * len(r.headers))
        for row in r.rows:
            out.append("| " + " | ".join(f"`{c}`" if c else "" for c in row) + " |")
        out.append("")

    for m in machines:
        out.append(f"## {m.title}")
        out.append("")
        out.append(f"*{m.subject}* — `{m.source}`")
        out.append("")
        if m.note:
            out.append(m.note)
            out.append("")
        out.append("### States")
        out.append("")
        out.append("| State | Kind | Meaning |")
        out.append("|---|---|---|")
        for s in m.states:
            label = " · ".join(s.members) if s.kind == "cluster" else s.id
            out.append(f"| `{label}` | {s.kind} | {s.name}{' — ' + s.note if s.note else ''} |")
        out.append("")
        out.append("### Transitions")
        out.append("")
        out.append("| # | From | To | Event | Lane | Guard | Source |")
        out.append("|---|---|---|---|---|---|---|")
        for i, t in enumerate(m.transitions, start=1):
            out.append(
                f"| {i} | `{t.src}` | `{t.dst}` | {t.event} | `{t.lane}` | {t.guard} | `{t.source}` |"
            )
        out.append("")
    return "\n".join(out)


def render_json(machines: List[Machine], relations: List[Relation], x: Extraction) -> str:
    payload = {
        "generatedBy": TOOL_ID,
        "lanes": {lane: LANE_NOTE[lane] for lane in LANES},
        "extracted": {
            "enums": x.enums,
            "pgEnums": x.pg_enums,
            "claimQualityTransitions": x.claim_quality_transitions,
            "trialToFrontierRules": [
                {"field": f, "codes": c, "frontier": r} for f, c, r in x.trial_rules
            ],
            "frontierDecisiveness": x.frontier_decisiveness,
        },
        "machines": [
            {
                **{k: v for k, v in asdict(m).items() if k not in ("states", "transitions")},
                "states": [asdict(s) for s in m.states],
                "transitions": [asdict(t) for t in m.transitions],
                "expandedTransitions": [
                    {"from": a, "to": b, "event": e, "lane": lane}
                    for a, b, e, lane in m.expanded_transitions()
                ],
            }
            for m in machines
        ],
        "relations": [asdict(r) for r in relations],
    }
    return json.dumps(payload, indent=2, ensure_ascii=False)


# --------------------------------------------------------------------------- #
# CLI
# --------------------------------------------------------------------------- #


def main(argv: Optional[List[str]] = None) -> int:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Generate the complete FRAME protocol state diagram from the TypeScript sources."
    )
    parser.add_argument("--repo-root", type=Path, default=repo_root, help="Repository root.")
    parser.add_argument(
        "--format",
        choices=["svg", "mermaid", "dot", "md", "json", "all"],
        default="svg",
        help="Output format (default: svg).",
    )
    parser.add_argument("--out", type=Path, default=None, help="Output path (default: docs/reference/frame-state-machine.<ext>).")
    parser.add_argument(
        "--machine",
        action="append",
        default=None,
        help="Render only this machine id (repeatable). Use --list to see the ids.",
    )
    parser.add_argument("--list", action="store_true", help="List machine ids and exit.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Parity guard: verify the declared model against the TypeScript sources, write nothing.",
    )
    parser.add_argument("--date", default="", help="Date stamp for the Markdown frontmatter (YYYY-MM-DD).")
    args = parser.parse_args(argv)

    x = extract_all(args.repo_root)
    machines = build_machines(x)
    relations = build_relations(x)

    if args.list:
        for m in machines:
            print(f"{m.id:20s} {len(m.states)} states, {len(m.transitions)} transitions — {m.title}")
        for r in relations:
            print(f"{r.id:20s} relation, {len(r.rows)} rows — {r.title}")
        return 0

    failures, notes = check_parity(machines, x)
    for n in notes:
        print(f"note: {n}", file=sys.stderr)
    if failures:
        print("PARITY FAILURE — the diagram would not match the source:", file=sys.stderr)
        for f in failures:
            print(f"  - {f}", file=sys.stderr)
        if args.check:
            return 1
        print(
            "refusing to emit a diagram that contradicts the code; fix the model or pass --list",
            file=sys.stderr,
        )
        return 1
    if args.check:
        print(
            f"parity ok — {len(machines)} machines, "
            f"{sum(len(m.transitions) for m in machines)} transitions, "
            f"{len(x.enums)} enums checked against the source"
        )
        return 0

    if args.machine:
        wanted = set(args.machine)
        unknown = wanted - {m.id for m in machines} - {r.id for r in relations}
        if unknown:
            sys.exit(f"error: unknown machine id(s): {', '.join(sorted(unknown))} (try --list)")
        machines = [m for m in machines if m.id in wanted]
        relations = [r for r in relations if r.id in wanted]

    lane_counts = {lane: 0 for lane in LANES}
    for m in machines:
        for t in m.transitions:
            lane_counts[t.lane] += 1
    source_note = (
        f"state sets and the claim / frontier transition relations extracted from "
        f"src/domain/frame-core.ts and src/generated/db/schema.ts · lanes: "
        + ", ".join(f"{lane} {lane_counts[lane]}" for lane in LANES if lane_counts[lane])
    )

    formats = ["svg", "mermaid", "dot", "md", "json"] if args.format == "all" else [args.format]
    ext = {"svg": "svg", "mermaid": "mmd", "dot": "dot", "md": "md", "json": "json"}

    for fmt in formats:
        if fmt == "svg":
            content = render_svg(machines, relations, source_note)
        elif fmt == "mermaid":
            content = render_mermaid(machines, relations)
        elif fmt == "dot":
            content = render_dot(machines)
        elif fmt == "md":
            content = render_markdown(machines, relations, args.date or "unstamped", source_note)
        else:
            content = render_json(machines, relations, x)

        if args.out and len(formats) == 1:
            out_path = args.out
        else:
            out_path = args.repo_root / "docs" / "reference" / f"frame-state-machine.{ext[fmt]}"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(content, encoding="utf-8")
        print(
            f"wrote {out_path} — {len(machines)} machines, "
            f"{sum(len(m.transitions) for m in machines)} transitions, "
            f"{len(relations)} relations"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
