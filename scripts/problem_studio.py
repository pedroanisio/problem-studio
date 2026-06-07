#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
problem_studio.py — generate / improve idea-lineage mathematician instances
=============================================================================

Drives Claude (Anthropic SDK) through **MCP tools** (a filesystem MCP server,
optional) plus the Anthropic server-side **web_search** tool to author a new
``static/refs/<name>.ttl`` idea-lineage instance — or improve an existing one —
and then runs a **verify -> fix loop** until the artifact passes the corpus
guard *and* the schema-grounded RDF audit.

ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of error.
Absence of output verification is a design defect, not a runtime bug.
All LLM output must be treated as untrusted and validated explicitly.

The verify->fix loop below is the load-bearing part: the model's TTL is never
trusted on sight. Each candidate is parsed with rdflib and checked for
cross-reference resolution, owl:imports completeness, BCP-VOCAB CL-6, the
idea-lineage section-17 event cardinalities, root-class disjointness, and
breakthrough/connection completeness. Failures are fed back to the model.

USAGE
-----
    export ANTHROPIC_API_KEY=sk-ant-...

    # author a brand-new instance (researches facts via web_search):
    python scripts/problem_studio.py generate "Sophie Germain"

    # improve an existing instance toward a goal:
    python scripts/problem_studio.py improve apery.ttl \
        --goal "diversify the SBO operators and complete any missing section-17 props"

    # inspect the plan/prompt/tools without calling the API or writing anything:
    python scripts/problem_studio.py generate "Sophie Germain" --dry-run

Flags: --model, --max-iters, --mcp {filesystem,none}, --no-web, --think N,
       --out FILE, --dry-run.

DEPENDENCIES
------------
    pip install "anthropic>=0.40" rdflib            # required for live runs
    pip install "mcp>=1.0"                           # optional: --mcp filesystem
    # the filesystem MCP server is fetched on demand via `npx`:
    #   npx -y @modelcontextprotocol/server-filesystem <refs-dir>

This is a CLI tool (English/PT default EN per CLAUDE.md). It writes only inside
static/refs/ and never deletes files.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import shlex
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

# ---------------------------------------------------------------------------
# Paths / constants
# ---------------------------------------------------------------------------
REPO = Path(__file__).resolve().parents[1]
REFS = REPO / "static" / "refs"
GENERATED = REFS / "generated"          # bucket for script-authored instances
ONTOLOGY = REFS / "idea-lineage-v2.ttl"
BCP = REFS / "breakthrough-cognition.ttl"
GUARD_CMD = ["npm", "run", "check:idea-lineage"]
DEFAULT_MODEL = "claude-opus-4-8"
WEB_SEARCH_TOOL = {"type": "web_search_20250305", "name": "web_search", "max_uses": 12}

IL = "https://w3id.org/idea-lineage#"
BCNS = "https://w3id.org/breakthrough-cognition#"
EX_NS_RE = re.compile(r'@prefix ex:\s*<([^>]+)#>')

# section-17 event class -> required object properties (>= 1 each)
S17 = {
    "InvariantDiscoveryEvent": ["discoversInvariant"],
    "OntologyExpansionEvent": ["expandsOntologyWith"],
    "MetaLevelEscapeEvent": ["escapesMetaLevelOf"],
    "FrameInversionEvent": ["invertsAssumption"],
    "DimensionalLiftEvent": ["liftsInto"],
    "RepresentationShift": ["oldRepresentation", "newRepresentation"],
}
# nine pairwise-disjoint top-level classes (idea-lineage v2 section 19)
DISJOINT_ROOTS = ["Agent", "IntellectualObject", "CognitiveEvent", "Connection",
                  "GraphMap", "BreakthroughRole", "Evidence", "ExplanatoryStatus",
                  "ConnectionType"]
STD_PREFIXES = {"il", "kt", "bc", "owl", "rdf", "rdfs", "xsd", "skos", "dct", "ex", "schema", "a"}


# ---------------------------------------------------------------------------
# Corpus discovery + verification (the trust boundary — PALS's law)
# ---------------------------------------------------------------------------
def discover_instances():
    """filename -> {ns, nodes:set(local-names), title}. Instances = files that
    import idea-lineage and declare il:hasBreakthroughEvent."""
    import rdflib
    out = {}
    for fp in sorted(list(REFS.glob("*.ttl")) + list(GENERATED.glob("*.ttl"))):
        text = fp.read_text(encoding="utf-8")
        if "il:hasBreakthroughEvent" not in text:
            continue
        m = EX_NS_RE.search(text)
        if not m:
            continue
        ns = m.group(1)
        g = rdflib.Graph()
        g.parse(str(fp), format="turtle")
        nodes = {str(s).split("#")[-1] for s in set(g.subjects()) if str(s).startswith(ns + "#")}
        title = ""
        for o in g.objects(None, rdflib.URIRef("http://purl.org/dc/terms/title")):
            title = str(o)
            break
        out[fp.name] = {"ns": ns, "nodes": nodes, "title": title}
    return out


@lru_cache(maxsize=1)
def _schema_graph():
    import rdflib
    g = rdflib.Graph()
    for f in (ONTOLOGY, BCP):
        if f.exists():
            g.parse(str(f), format="turtle")
    return g


def _roots_of(cls):
    import rdflib
    from rdflib import RDFS
    g = _schema_graph()
    roots = {IL + r for r in DISJOINT_ROOTS}
    seen, stack, found = set(), [cls], set()
    while stack:
        c = stack.pop()
        if c in seen:
            continue
        seen.add(c)
        if str(c) in roots:
            found.add(str(c).split("#")[-1])
        stack.extend(g.objects(c, RDFS.subClassOf))
    return found


def audit_instance(path: Path):
    """Schema-grounded RDF audit of ONE instance. Returns a list of issue
    strings ([] == clean). Mirrors the manual corpus audit."""
    import rdflib
    from rdflib import RDF
    issues = []
    text = path.read_text(encoding="utf-8")
    try:
        g = rdflib.Graph()
        g.parse(str(path), format="turtle")
    except Exception as exc:  # noqa: BLE001
        return [f"PARSE-ERROR: {exc}"]

    m = EX_NS_RE.search(text)
    ns = m.group(1) if m else None
    corpus = discover_instances()
    ns_locals = {info["ns"]: info["nodes"] for info in corpus.values()}

    # (1) dangling local ex: refs
    declared = set(re.findall(r'^ex:(\w+)\b', text, re.M))
    used = set(re.findall(r'\bex:(\w+)', text))
    for d in sorted(used - declared):
        issues.append(f"DANGLING-LOCAL ex:{d} (referenced, never declared)")

    # (2) cross-instance refs resolve + (3) owl:imports completeness
    pfx = dict(re.findall(r'@prefix\s+(\w+):\s*<([^>]+)>', text))
    hm = re.search(r'\bowl:imports\b(.*?);', text, re.S)
    imported = set(re.findall(r'<([^>]+)>', hm.group(1))) if hm else set()
    code = re.sub(r'"""[\s\S]*?"""', " ", text)
    code = re.sub(r'"[^"]*"', " ", code)
    for p in sorted(set(re.findall(r'(?<![\w-])(\w+):[A-Za-z]', code)) - STD_PREFIXES):
        if p not in pfx:
            issues.append(f"UNKNOWN-PREFIX {p}:")
            continue
        piri = pfx[p].rstrip("#")
        if piri not in imported:
            issues.append(f"MISSING-IMPORT {p}: <{piri}> used but not owl:imported")
        if piri in ns_locals:
            for r in sorted(set(re.findall(r'\b' + p + r':([A-Za-z]\w*)', code)) - ns_locals[piri]):
                issues.append(f"UNRESOLVED-XREF {p}:{r} (not declared in target lineage)")

    # (4) section-17 event-property cardinality
    for cls, props in S17.items():
        for s in g.subjects(RDF.type, rdflib.URIRef(IL + cls)):
            for pr in props:
                if not list(g.objects(s, rdflib.URIRef(IL + pr))):
                    issues.append(f"S17-MISSING {str(s).split('#')[-1]} ({cls}) lacks il:{pr}")

    # (5) root-class disjointness (real subclass->root closure)
    for s in {x for x in g.subjects(RDF.type, None) if ns and str(x).startswith(ns + "#")}:
        rts = set()
        for c in g.objects(s, RDF.type):
            rts |= _roots_of(c)
        if len(rts) > 1:
            issues.append(f"DOUBLE-TYPED {str(s).split('#')[-1]} -> {sorted(rts)}")

    # (6) breakthrough completeness + CL-6
    bke = list(g.subjects(RDF.type, rdflib.URIRef(BCNS + "BreakthroughEvent")))
    if not bke:
        issues.append("NO-BREAKTHROUGH-EVENT")
    for b in bke:
        bid = str(b).split("#")[-1]
        prim = [str(x).split("#")[-1] for x in g.objects(b, rdflib.URIRef(BCNS + "hasPrimaryOperator"))]
        sec = [str(x).split("#")[-1] for x in g.objects(b, rdflib.URIRef(BCNS + "hasSecondaryOperator"))]
        gen = [str(x).split("#")[-1] for x in g.objects(b, rdflib.URIRef(BCNS + "hasGenerativeSource"))]
        if len(prim) != 1:
            issues.append(f"PRIMARY-COUNT {bid} has {len(prim)} primary operators (want 1)")
        if not gen:
            issues.append(f"NO-GEN {bid} lacks bc:hasGenerativeSource")
        for o in prim + sec:
            if o.startswith("GBO"):
                issues.append(f"CL6 {bid}: GBO {o} in an SBO slot (CL-6 violation)")
        for o in gen:
            if not o.startswith("GBO"):
                issues.append(f"CL6 {bid}: non-GBO {o} in generative slot")

    # (7) connection completeness
    for c in g.subjects(RDF.type, rdflib.URIRef(IL + "Connection")):
        for need in ("source", "target", "connectionType"):
            if not list(g.objects(c, rdflib.URIRef(IL + need))):
                issues.append(f"CONN-INCOMPLETE {str(c).split('#')[-1]} lacks il:{need}")
    return issues


def run_guard():
    try:
        p = subprocess.run(GUARD_CMD, cwd=str(REPO), capture_output=True, text=True, timeout=180)
        out = (p.stdout + p.stderr).strip()
        return p.returncode == 0, out
    except Exception as exc:  # noqa: BLE001
        return False, f"guard could not run: {exc}"


def parse_corpus():
    import rdflib
    g = rdflib.Graph()
    n = 0
    for fp in sorted(list(REFS.glob("*.ttl")) + list(GENERATED.glob("*.ttl"))):
        g.parse(str(fp), format="turtle")
        n += 1
    return n, len(g)


def verify(path: Path):
    """Full gate for one instance: guard (whole corpus) + per-file RDF audit +
    full-corpus parse. Returns (ok, report)."""
    issues = []
    ok_guard, guard_out = run_guard()
    tail = "\n".join(guard_out.splitlines()[-3:])
    if not ok_guard:
        issues.append("GUARD FAILED:\n" + tail)
    issues += [f"  - {i}" for i in audit_instance(path)]
    try:
        nf, nt = parse_corpus()
        corpus_line = f"corpus parses: {nf} files, {nt} triples"
    except Exception as exc:  # noqa: BLE001
        issues.append(f"CORPUS-PARSE-ERROR: {exc}")
        corpus_line = "corpus parse FAILED"
    if not issues:
        return True, f"ALL CLEAN — guard green; audit clean; {corpus_line}"
    return False, "VERIFICATION FAILED:\n" + "\n".join(issues) + f"\n({corpus_line})"


# ---------------------------------------------------------------------------
# Local tools exposed to the model (file I/O scoped to static/refs + verifier)
# ---------------------------------------------------------------------------
def _name(filename: str) -> str:
    name = Path(filename).name  # strip any path components (no traversal)
    return name if name.endswith(".ttl") else name + ".ttl"


def _read_ref(filename: str) -> Path:
    """Resolve an existing instance: generated bucket first, else static/refs."""
    n = _name(filename)
    return (GENERATED / n) if (GENERATED / n).exists() else (REFS / n)


def _write_ref(filename: str) -> Path:
    """Where to write: in place if it already exists; new files -> generated bucket."""
    n = _name(filename)
    if (GENERATED / n).exists():
        return GENERATED / n
    if (REFS / n).exists():
        return REFS / n
    GENERATED.mkdir(parents=True, exist_ok=True)
    return GENERATED / n


def tool_read_corpus_file(inp):
    fp = _read_ref(inp["filename"])
    if not fp.exists():
        return f"ERROR: {fp.name} does not exist."
    text = fp.read_text(encoding="utf-8")
    return text if len(text) < 60000 else text[:60000] + "\n... [truncated]"


def tool_list_instances(_inp):
    inst = discover_instances()
    return "\n".join(f"{f}\t{i['ns']}#\t{i['title']}" for f, i in sorted(inst.items()))


def tool_list_corpus_nodes(inp):
    inst = discover_instances()
    fp = _read_ref(inp["filename"])
    info = inst.get(fp.name)
    if not info:
        return f"ERROR: {fp.name} is not a known instance. Use list_instances first."
    return f"{fp.name} ({info['ns']}#) declares {len(info['nodes'])} nodes:\n" + \
        ", ".join(sorted(info["nodes"]))


def tool_write_ttl(inp):
    fp = _write_ref(inp["filename"])
    fp.write_text(inp["content"], encoding="utf-8")
    rel = fp.relative_to(REFS)
    return f"WROTE static/refs/{rel} ({len(inp['content'])} bytes). Now call run_verifier."


def tool_run_verifier(inp):
    fp = _read_ref(inp["filename"])
    if not fp.exists():
        return f"ERROR: {fp.name} not written yet."
    ok, report = verify(fp)
    return ("PASS — " if ok else "FAIL —\n") + report


LOCAL_TOOLS = {
    "read_corpus_file": (tool_read_corpus_file,
                         "Read a .ttl file from static/refs (the ontology, an exemplar, or a lineage to cross-link).",
                         {"type": "object", "properties": {"filename": {"type": "string"}}, "required": ["filename"]}),
    "list_instances": (tool_list_instances,
                       "List every existing mathematician instance (filename, namespace, title). Use to avoid duplicates and find cross-link lineages.",
                       {"type": "object", "properties": {}}),
    "list_corpus_nodes": (tool_list_corpus_nodes,
                          "List the ex: node local-names declared by an instance, so cross-edges (x##) target REAL nodes.",
                          {"type": "object", "properties": {"filename": {"type": "string"}}, "required": ["filename"]}),
    "write_ttl": (tool_write_ttl,
                  "Write the full instance Turtle (overwrites). New instances land in the static/refs/generated/ bucket; existing files are updated in place. Use this for the final artifact so the verifier can find it.",
                  {"type": "object", "properties": {"filename": {"type": "string"}, "content": {"type": "string"}},
                   "required": ["filename", "content"]}),
    "run_verifier": (tool_run_verifier,
                     "Run the corpus guard + RDF audit on an instance. Returns PASS or a FAIL report. You MUST end with a PASS.",
                     {"type": "object", "properties": {"filename": {"type": "string"}}, "required": ["filename"]}),
}


def local_tool_schemas():
    return [{"name": n, "description": d, "input_schema": s} for n, (_f, d, s) in LOCAL_TOOLS.items()]


def load_dotenv():
    """Populate os.environ from <repo>/.env (does not override existing vars)."""
    f = REPO / ".env"
    if not f.exists():
        return
    for line in f.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def mcp_specs(mode):
    """Return [(command, args, label)] for the requested --mcp mode.
    env        -> every *_MCP_COMMAND in the environment (your .env servers)
    filesystem -> the official filesystem server scoped to static/refs (via npx)
    none       -> []"""
    if mode == "filesystem":
        return [("npx", ["-y", "@modelcontextprotocol/server-filesystem", str(REFS)], "filesystem")]
    if mode == "env":
        specs = []
        for k, v in sorted(os.environ.items()):
            if k.endswith("_MCP_COMMAND") and v.strip():
                parts = shlex.split(v)
                if parts:
                    specs.append((parts[0], parts[1:], k[:-len("_MCP_COMMAND")].lower()))
        return specs
    return []


# ---------------------------------------------------------------------------
# Prompts
# ---------------------------------------------------------------------------
SYSTEM_PROMPT = """\
You are Problem Studio, an authoring agent for the idea-lineage corpus
(static/refs/*.ttl). Each instance models one mathematician's major
breakthroughs against three imported OWL ontologies: idea-lineage (il:),
ktree (kt:), breakthrough-cognition (bc:).

NON-NEGOTIABLE RULES (this corpus enforces PALS's Law — your output is untrusted
until it passes run_verifier):

1. NEVER hallucinate. Every date, theorem, attribution, institution, prize, and
   birthplace must be real. Use the web_search tool to verify; if you cannot
   verify a fact, OMIT it rather than guess. "I cannot verify" is acceptable;
   a fabricated citation is a critical failure.
2. STRUCTURE (study the exemplar you are given, match it exactly):
   - Ontology header: owl:Ontology with owl:imports of the 3 standard ontologies
     PLUS 2-3 real sibling lineages you cross-link to; dct:title; a rdfs:comment
     SCOPE NOTE / DISCLAIMER stating this is an interpretive model.
   - GraphMap with il:hasNode (every ex: node), il:hasConnection (c## internal +
     x## cross-instance), il:hasBreakthroughEvent (usually 3).
   - Agents, Domains, Problems/Observations/Obstacles, RepresentationStates
     (only if a RepresentationShift exists), MathematicalObjects, CognitivePattern
     individuals, CognitiveEvents, BreakthroughEvents, BreakthroughRoles,
     TextSources+Evidence, then cross + internal Connections.
3. BREAKTHROUGHS: model ~3. Each bc:BreakthroughEvent is dual-typed
   `a bc:BreakthroughEvent , il:CognitiveEvent`, with il:name, il:performedBy,
   il:hasInput/hasOutput, il:hasCognitivePattern, il:hasExplanatoryStatus, AND
   bc:author/year/workTitle/domain, exactly ONE bc:hasPrimaryOperator, optional
   bc:hasSecondaryOperator(s), and bc:hasGenerativeSource. DIVERSIFY the primary
   operators across the 3 (do not repeat one operator as primary 3x).
4. CL-6: a GBO (GBO_1 analogy transfer / GBO_2 aesthetic compression) is NEVER a
   primary or secondary operator — it only appears as bc:hasGenerativeSource.
   Every breakthrough MUST have a generative source.
5. SECTION-17 cardinality: for each typed CognitiveEvent subclass include its
   property: InvariantDiscoveryEvent->discoversInvariant; OntologyExpansionEvent->
   expandsOntologyWith; MetaLevelEscapeEvent->escapesMetaLevelOf; FrameInversionEvent->
   invertsAssumption; DimensionalLiftEvent->liftsInto; RepresentationShift->
   oldRepresentation + newRepresentation. SBO<->event map: SBO_1=FrameInversion,
   SBO_2=OntologyExpansion, SBO_3=DimensionalLift, SBO_4=RepresentationShift,
   SBO_5=InvariantDiscovery, SBO_7=MetaLevelEscape.
6. CROSS-LINKS: owl:import the lineages you reference; every x## edge must target
   a REAL node — call list_corpus_nodes on the target lineage to confirm before
   using prefix:Node. If a person recurs across lineages, dedup with owl:sameAs.
7. BIO ENRICHMENT (schema.org, on the protagonist Person only): schema:nationality,
   schema:affiliation, schema:birthPlace, schema:deathDate "YYYY"^^xsd:gYear (only
   if deceased), schema:knowsAbout (primary field), schema:award (only if genuinely
   held). Omit any you cannot web-verify. Declare `@prefix schema: <https://schema.org/> .`.
8. il: terms must exist in the idea-lineage ontology (read it). Connection types
   must be the 22 il:ConnectionType individuals. No dangling ex: refs.

WORKFLOW: (a) web_search the mathematician for facts; (b) read_corpus_file the
ontology + the exemplar; (c) list_instances + list_corpus_nodes to pick real
cross-link targets; (d) write_ttl the full instance; (e) run_verifier and FIX
every reported issue, re-writing and re-verifying until it returns PASS. Do not
stop until run_verifier says PASS.
"""


def build_context_blurb():
    inst = discover_instances()
    listing = "\n".join(f"  {f[:-4]:18s} {i['ns']}#  — {i['title']}" for f, i in sorted(inst.items()))
    return f"Existing instances ({len(inst)}) — reuse these as cross-link lineages, do NOT duplicate:\n{listing}"


def generate_user_prompt(name, out_file):
    return (
        f"Author a new idea-lineage instance for the mathematician: **{name}**.\n\n"
        f"Write it to filename: `{out_file}`.\n\n"
        "Steps: research {name} with web_search (breakthroughs, dates, collaborators, "
        "nationality, institution, birthplace, prizes); read `idea-lineage-v2.ttl` "
        "(the ontology) and `hahn.ttl` (a clean exemplar to match); use list_instances "
        "and list_corpus_nodes to choose 2-3 real sibling lineages to import and "
        "cross-link (x01-x06) with verified target nodes; then write_ttl and "
        "run_verifier, fixing until PASS.\n\n"
        + build_context_blurb()
    )


def improve_user_prompt(filename, goal):
    return (
        f"Improve the existing instance `{filename}` with this goal:\n  {goal}\n\n"
        "First read_corpus_file the instance, then read the ontology / exemplar as "
        "needed. Make the smallest change that achieves the goal while keeping every "
        "rule satisfied; verify facts with web_search; do NOT fabricate. Then write_ttl "
        "the full updated file and run_verifier until PASS.\n\n"
        + build_context_blurb()
    )


# ---------------------------------------------------------------------------
# MCP bridge (optional) — exposes a stdio MCP server's tools to the model
# ---------------------------------------------------------------------------
class MCPBridge:
    """A connected stdio MCP server whose tools are bridged into Anthropic
    tool-use. Construct via ``await MCPBridge.connect(stack, cmd, args)`` so the
    session is entered into the CALLER's AsyncExitStack — anyio requires the
    stdio cancel scope to be entered and exited in the same task, so we never
    split __aenter__/__aexit__ or wrap them in wait_for()."""

    def __init__(self, session, tools):
        self.session = session
        self.tool_names = {t.name for t in tools}
        self._schemas = [{
            "name": t.name,
            "description": (t.description or "")[:1024],
            "input_schema": t.inputSchema or {"type": "object", "properties": {}},
        } for t in tools]

    @classmethod
    async def connect(cls, stack, command, args):
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client
        params = StdioServerParameters(command=command, args=args)
        read, write = await stack.enter_async_context(stdio_client(params))
        session = await stack.enter_async_context(ClientSession(read, write))
        await session.initialize()
        listed = await session.list_tools()
        return cls(session, listed.tools)

    def schemas(self):
        return self._schemas

    async def call(self, name, args):
        res = await self.session.call_tool(name, args)
        parts = []
        for c in res.content:
            parts.append(getattr(c, "text", None) or json.dumps(getattr(c, "model_dump", lambda: {})()))
        return "\n".join(p for p in parts if p) or "(no content)"


# ---------------------------------------------------------------------------
# Agent loop
# ---------------------------------------------------------------------------
async def agent_loop(client, model, system, messages, tools, dispatch,
                     max_tokens=32000, thinking=None, max_steps=60, verbose=True):
    for step in range(max_steps):
        kwargs = dict(model=model, max_tokens=max_tokens, system=system,
                      messages=messages, tools=tools)
        if thinking:
            kwargs["thinking"] = {"type": "enabled", "budget_tokens": thinking}
        # stream: required by the SDK for long (large max_tokens) requests
        async with client.messages.stream(**kwargs) as stream:
            resp = await stream.get_final_message()
        messages.append({"role": "assistant", "content": resp.content})

        if verbose:
            for b in resp.content:
                if getattr(b, "type", "") == "text" and b.text.strip():
                    print("  · " + b.text.strip().splitlines()[0][:140])
                elif getattr(b, "type", "") == "tool_use":
                    print(f"  → tool: {b.name}({_short(b.input)})")
                elif getattr(b, "type", "") == "server_tool_use":
                    print(f"  → web_search({_short(b.input)})")

        if resp.stop_reason == "tool_use":
            results = []
            for b in resp.content:
                if getattr(b, "type", "") == "tool_use":
                    out = await dispatch(b.name, b.input)
                    results.append({"type": "tool_result", "tool_use_id": b.id, "content": str(out)})
            messages.append({"role": "user", "content": results})
            continue
        if resp.stop_reason == "pause_turn":
            continue  # server tool (web_search) still running; resend to continue
        return resp
    return resp


def _short(obj):
    s = json.dumps(obj)[:80] if not isinstance(obj, str) else obj[:80]
    return s.replace("\n", " ")


# ---------------------------------------------------------------------------
# Orchestration
# ---------------------------------------------------------------------------
async def run_session(user_prompt, out_file, args):
    """⚠ ARCHITECTURAL CONTRACT (PALS's LAW) — LLM OUTPUT IS UNVERIFIED BY DEFAULT.
    This function consumes Claude's TTL. It is verified by run_verifier inside the
    tool loop AND re-verified by verify() afterwards; the artifact is only accepted
    on a clean guard + RDF audit. Skipping that gate is an architectural omission."""
    from anthropic import AsyncAnthropic

    from contextlib import AsyncExitStack

    client = AsyncAnthropic()  # reads ANTHROPIC_API_KEY
    tools = local_tool_schemas()
    if not args.no_web:
        tools.append(WEB_SEARCH_TOOL)

    # All MCP servers live inside ONE AsyncExitStack in this task (anyio-safe);
    # a server that fails to start is skipped, the run continues on local tools.
    async with AsyncExitStack() as stack:
        bridges = []
        for cmd, cmd_args, label in mcp_specs(args.mcp):
            try:
                b = await MCPBridge.connect(stack, cmd, cmd_args)
                bridges.append(b)
                print(f"[mcp] {label}: {len(b.tool_names)} tools — {', '.join(sorted(b.tool_names)) or '(none)'}")
            except Exception as exc:  # noqa: BLE001
                print(f"[mcp] {label} unavailable ({str(exc).splitlines()[0][:120]}); skipping.")

        for b in bridges:
            tools = tools + b.schemas()

        async def dispatch(name, inp):
            if name in LOCAL_TOOLS:
                return LOCAL_TOOLS[name][0](inp)
            for b in bridges:
                if name in b.tool_names:
                    return await b.call(name, inp)
            return f"ERROR: unknown tool {name!r}"

        messages = [{"role": "user", "content": user_prompt}]
        result = (False, _read_ref(out_file))
        try:  # keep exceptions from propagating through the MCP exit stack (anyio-safe)
            for attempt in range(1, args.max_iters + 1):
                print(f"\n=== agent pass {attempt}/{args.max_iters} ===")
                await agent_loop(client, args.model, SYSTEM_PROMPT, messages, tools, dispatch,
                                 thinking=(args.think or None))
                fp = _read_ref(out_file)
                if not fp.exists():
                    messages.append({"role": "user",
                                     "content": f"You have not written {out_file} yet. Use write_ttl, then run_verifier."})
                    continue
                ok, report = verify(fp)
                print("\n--- verification ---\n" + report)
                if ok:
                    result = (True, fp)
                    break
                messages.append({"role": "user",
                                 "content": f"verify() still FAILS. Fix every issue, re-write {out_file} with "
                                            f"write_ttl, and run_verifier again:\n{report}"})
        except Exception as exc:  # noqa: BLE001
            print(f"[error] run aborted: {type(exc).__name__}: {str(exc).splitlines()[0][:200]}")
        return result


def cmd_generate(args):
    out_file = args.out or (re.sub(r'[^a-z0-9]', '', args.name.split()[-1].lower()) + ".ttl")
    if _read_ref(out_file).exists() and not args.out:
        print(f"[warn] {out_file} already exists ({_read_ref(out_file).parent.name}/); "
              f"pass --out to choose another name or use `improve`.")
    prompt = generate_user_prompt(args.name, out_file)
    if args.dry_run:
        _dry(prompt, out_file, args)
        return
    ok, fp = asyncio.run(run_session(prompt, out_file, args))
    print(f"\n{'✓ DONE' if ok else '✗ INCOMPLETE'}: {fp.name} "
          f"({'verified clean' if ok else 'did NOT pass verification — review the report above'})")
    sys.exit(0 if ok else 1)


def cmd_improve(args):
    fp = _read_ref(args.file)
    if not fp.exists():
        sys.exit(f"no such instance: {fp.name}")
    prompt = improve_user_prompt(fp.name, args.goal)
    if args.dry_run:
        _dry(prompt, fp.name, args)
        return
    ok, fp2 = asyncio.run(run_session(prompt, fp.name, args))
    print(f"\n{'✓ DONE' if ok else '✗ INCOMPLETE'}: {fp2.name}")
    sys.exit(0 if ok else 1)


def _dry(prompt, out_file, args):
    print("=== DRY RUN (no API call, no writes) ===")
    print(f"model={args.model}  out={out_file}  web={not args.no_web}  mcp={args.mcp}  "
          f"think={args.think}  max_iters={args.max_iters}")
    print("\n--- tools exposed ---")
    for t in local_tool_schemas():
        print(f"  {t['name']}: {t['description']}")
    if not args.no_web:
        print("  web_search: Anthropic server-side web search (factual grounding)")
    specs = mcp_specs(args.mcp)
    if specs:
        print(f"  + MCP servers ({args.mcp}):")
        for cmd, cargs, label in specs:
            print(f"      {label}: {cmd} {' '.join(cargs)}")
    else:
        print("  (no MCP servers attached)")
    print("\n--- user prompt ---\n" + prompt)
    print("\n--- verifier self-test on an existing instance (proves the gate runs) ---")
    sample = next(iter(sorted(REFS.glob("hahn.ttl"))), None)
    if sample:
        ok, report = verify(sample)
        print(f"verify({sample.name}) -> {'PASS' if ok else 'FAIL'}\n{report}")


def main():
    # shared flags usable either before OR after the subcommand
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--model", default=DEFAULT_MODEL)
    common.add_argument("--max-iters", type=int, default=4, help="verify->fix rounds")
    common.add_argument("--mcp", choices=["env", "filesystem", "none"], default="none",
                        help="attach MCP servers: env=all *_MCP_COMMAND from .env; "
                             "filesystem=npx server-filesystem on static/refs; none")
    common.add_argument("--no-web", action="store_true", help="disable the web_search grounding tool")
    common.add_argument("--think", type=int, default=0, help="extended-thinking budget tokens (0=off)")
    common.add_argument("--dry-run", action="store_true",
                        help="print plan/prompt/tools + run the verifier; no API call")

    ap = argparse.ArgumentParser(parents=[common],
                                 description="Generate/improve idea-lineage mathematician instances "
                                             "with the Anthropic SDK + MCP tools + a verify->fix loop.")
    sub = ap.add_subparsers(dest="cmd", required=True)

    g = sub.add_parser("generate", parents=[common], help="author a new instance for a mathematician")
    g.add_argument("name")
    g.add_argument("--out", help="output filename (default: surname.ttl)")
    g.set_defaults(func=cmd_generate)

    im = sub.add_parser("improve", parents=[common], help="improve an existing instance toward a goal")
    im.add_argument("file")
    im.add_argument("--goal", required=True)
    im.set_defaults(func=cmd_improve)

    args = ap.parse_args()
    load_dotenv()  # ANTHROPIC_API_KEY + *_MCP_COMMAND from repo .env
    args.func(args)


if __name__ == "__main__":
    main()
