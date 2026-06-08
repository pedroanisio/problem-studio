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
import unicodedata
import urllib.request as _urlreq
from functools import lru_cache
from pathlib import Path

# ---------------------------------------------------------------------------
# Paths / constants
# ---------------------------------------------------------------------------
REPO = Path(__file__).resolve().parents[1]
REFS = REPO / "static" / "refs"
# Layout-aware: the corpus was reorganized into instances/ + schemas/ + generated/.
# Fall back to the flat layout (everything in static/refs) if those dirs are absent.
INSTANCES = REFS / "instances" if (REFS / "instances").is_dir() else REFS   # hand-authored corpus
SCHEMAS   = REFS / "schemas"   if (REFS / "schemas").is_dir()   else REFS   # ontologies / mapping files
GENERATED = REFS / "generated"          # bucket for script-authored instances
ONTOLOGY  = SCHEMAS / "idea-lineage-v2.ttl"
BCP       = SCHEMAS / "breakthrough-cognition.ttl"
EXEMPLAR  = INSTANCES / "hahn.ttl"
GUARD_CMD = ["npm", "run", "check:idea-lineage"]
DEFAULT_MODEL = "claude-sonnet-4-6"   # cost/capability sweet spot; Opus only via --model when needed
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
    for fp in sorted(list(INSTANCES.glob("*.ttl")) + list(GENERATED.glob("*.ttl"))):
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
    for fp in sorted(list(INSTANCES.glob("*.ttl")) + list(GENERATED.glob("*.ttl")) + list(SCHEMAS.glob("*.ttl"))):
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
    """Resolve an existing file across the (possibly reorganized) corpus dirs."""
    n = _name(filename)
    for d in (GENERATED, INSTANCES, SCHEMAS, REFS):
        if (d / n).exists():
            return d / n
    return GENERATED / n


def _write_ref(filename: str) -> Path:
    """Where to write: in place if it already exists; new files -> generated bucket."""
    n = _name(filename)
    for d in (GENERATED, INSTANCES):
        if (d / n).exists():
            return d / n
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
8. il: terms must exist in the idea-lineage ontology. Connection types must be
   the 22 il:ConnectionType individuals. No dangling ex: refs.

The idea-lineage ontology AND a gold exemplar (hahn.ttl) are provided verbatim in
your context below — study them directly. Do NOT call read_corpus_file for
`idea-lineage-v2.ttl` or `hahn.ttl`; you already have them.

WORKFLOW: (a) web_search the mathematician for facts; (b) list_instances +
list_corpus_nodes to pick real cross-link targets; (c) write_ttl the full
instance; (d) run_verifier and FIX every reported issue, re-writing and
re-verifying until it returns PASS. Do not stop until run_verifier says PASS.
"""


@lru_cache(maxsize=1)
def build_system():
    """System prompt + the ontology + a gold exemplar, inlined ONCE as a stable,
    cacheable prefix. Embedding them here (instead of per-instance read_corpus_file
    calls) lets this ~22K-token block be prompt-cached across ALL instances at ~0.1x
    AND removes two agent steps per instance (less output)."""
    onto = ONTOLOGY.read_text(encoding="utf-8")
    exemplar = EXEMPLAR.read_text(encoding="utf-8")
    return (SYSTEM_PROMPT
            + "\n\n================ ONTOLOGY (idea-lineage-v2.ttl) ================\n"
            + onto
            + "\n\n================ GOLD EXEMPLAR (hahn.ttl) ================\n"
            + exemplar + "\n")


def build_context_blurb():
    inst = discover_instances()
    listing = "\n".join(f"  {f[:-4]:18s} {i['ns']}#  — {i['title']}" for f, i in sorted(inst.items()))
    return f"Existing instances ({len(inst)}) — reuse these as cross-link lineages, do NOT duplicate:\n{listing}"


def generate_user_prompt(name, out_file, facts=""):
    facts_block = (f"AUTHORITATIVE FACTS from the curated genealogy fixture — use these EXACT "
                   f"values for the protagonist (do not let web research override them):\n{facts}\n\n"
                   if facts else "")
    return (
        f"Author a new idea-lineage instance for the mathematician: **{name}**.\n\n"
        f"Write it to filename: `{out_file}`.\n\n"
        + facts_block +
        "Steps: research {name} with web_search (breakthroughs, dates, collaborators, "
        "nationality, institution, birthplace, prizes); the ontology and a gold "
        "exemplar (hahn.ttl) are already in your system context — match them; use "
        "list_instances and list_corpus_nodes to choose 2-3 real sibling lineages to "
        "import and cross-link (x01-x06) with verified target nodes; then write_ttl and "
        "run_verifier, fixing until PASS.\n\n"
        + build_context_blurb()
    )


def improve_user_prompt(filename, goal):
    return (
        f"Improve the existing instance `{filename}` with this goal:\n  {goal}\n\n"
        "First read_corpus_file the instance (the ontology + exemplar are already in "
        "your system context). Make the smallest change that achieves the goal while keeping every "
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
RATES = {  # $ per 1M tokens (input, output); cache read = 0.1x in, write(5m) = 1.25x in
    "claude-opus-4-8": (5.0, 25.0), "claude-opus-4-7": (5.0, 25.0), "claude-opus-4-6": (5.0, 25.0),
    "claude-sonnet-4-6": (3.0, 15.0), "claude-haiku-4-5": (1.0, 5.0),
}


def _est_cost(model, u_in, u_out, u_cr, u_cw):
    inp, outp = RATES.get(model, (3.0, 15.0))
    return (u_in * inp + u_cw * inp * 1.25 + u_cr * inp * 0.10 + u_out * outp) / 1e6


def _set_rolling_cache(messages):
    """Prompt-cache breakpoint: strip prior message-level markers, then mark the
    last content block of the last message so the whole conversation prefix
    (incl. big ontology/exemplar tool results) is cached and re-read at ~0.1x."""
    for m in messages:
        c = m.get("content")
        if isinstance(c, list):
            for blk in c:
                if isinstance(blk, dict):
                    blk.pop("cache_control", None)
    last = messages[-1].get("content") if messages else None
    if isinstance(last, list) and last and isinstance(last[-1], dict):
        last[-1]["cache_control"] = {"type": "ephemeral"}


async def agent_loop(client, model, system, messages, tools, dispatch,
                     max_tokens=32000, thinking=None, max_steps=60, verbose=True):
    # Prompt caching: one breakpoint on system (caches tools+system across every
    # step AND every instance within the 5-min TTL) + a rolling breakpoint over
    # the conversation (caches the ontology/exemplar tool results at ~0.1x).
    system_param = ([{"type": "text", "text": system,
                      "cache_control": {"type": "ephemeral"}}]
                    if isinstance(system, str) else system)
    tot = {"in": 0, "out": 0, "cr": 0, "cw": 0}

    def _finish(resp):
        if verbose:
            print(f"  [usage] input={tot['in']} cache_write={tot['cw']} "
                  f"cache_read={tot['cr']} output={tot['out']} "
                  f"~${_est_cost(model, tot['in'], tot['out'], tot['cr'], tot['cw']):.3f}")
        return resp

    for step in range(max_steps):
        _set_rolling_cache(messages)
        kwargs = dict(model=model, max_tokens=max_tokens, system=system_param,
                      messages=messages, tools=tools)
        if thinking:
            kwargs["thinking"] = {"type": "enabled", "budget_tokens": thinking}
        # stream: required by the SDK for long (large max_tokens) requests
        async with client.messages.stream(**kwargs) as stream:
            resp = await stream.get_final_message()
        u = resp.usage
        tot["in"] += getattr(u, "input_tokens", 0) or 0
        tot["out"] += getattr(u, "output_tokens", 0) or 0
        tot["cr"] += getattr(u, "cache_read_input_tokens", 0) or 0
        tot["cw"] += getattr(u, "cache_creation_input_tokens", 0) or 0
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
        return _finish(resp)
    return _finish(resp)


def _short(obj):
    s = json.dumps(obj)[:80] if not isinstance(obj, str) else obj[:80]
    return s.replace("\n", " ")


# ---------------------------------------------------------------------------
# Ollama provider (local) — the cheap tier; Anthropic is the escalation
# ---------------------------------------------------------------------------
def ollama_host():
    return os.environ.get("OLLAMA_HOST", "http://localhost:11434").rstrip("/")


def ollama_available(host=None):
    host = host or ollama_host()
    try:
        with _urlreq.urlopen(host + "/api/tags", timeout=4) as r:
            return r.status == 200
    except Exception:  # noqa: BLE001
        return False


def ollama_chat(model, system, user, host=None, num_ctx=32768, temperature=0.2, timeout=1200):
    host = host or ollama_host()
    body = json.dumps({
        "model": model, "stream": False,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "options": {"temperature": temperature, "num_ctx": num_ctx},
    }).encode()
    req = _urlreq.Request(host + "/api/chat", data=body, headers={"Content-Type": "application/json"})
    with _urlreq.urlopen(req, timeout=timeout) as r:
        return json.load(r)["message"]["content"]


def _extract_turtle(text):
    m = re.search(r"```(?:turtle|ttl)?\s*([\s\S]*?)```", text)
    body = m.group(1) if m else text
    i = body.find("@prefix")
    return (body[i:] if i >= 0 else body).strip() + "\n"


OLLAMA_AUTHOR_SYSTEM = """You author RDF Turtle (.ttl) idea-lineage instances. Output ONLY the complete .ttl
file content — no prose, no markdown fences. Match the exemplar's structure and obey these rules:
- 3 bc:BreakthroughEvent, each `a bc:BreakthroughEvent , il:CognitiveEvent`, with il:name, il:performedBy,
  il:hasInput, il:hasOutput, il:hasCognitivePattern, il:hasExplanatoryStatus, and bc:author/year/workTitle/
  domain, exactly ONE bc:hasPrimaryOperator (DIVERSE across the 3 breakthroughs), optional secondary, and
  bc:hasGenerativeSource (a bc:GBO_* — a GBO is NEVER in an operator slot; CL-6).
- Each typed CognitiveEvent subclass carries its property: InvariantDiscoveryEvent->il:discoversInvariant;
  OntologyExpansionEvent->il:expandsOntologyWith; MetaLevelEscapeEvent->il:escapesMetaLevelOf;
  FrameInversionEvent->il:invertsAssumption; DimensionalLiftEvent->il:liftsInto;
  RepresentationShift->il:oldRepresentation + il:newRepresentation.
- owl:imports the 3 standard ontologies + the sibling lineages you cross-link; EVERY ex: node referenced
  must be declared as a subject; il:connectionType must be a real il:ConnectionType individual.
- GraphMap lists every ex: node under il:hasNode, connections under il:hasConnection, breakthroughs under
  il:hasBreakthroughEvent. Protagonist Person carries schema:nationality/affiliation/birthPlace/
  deathDate/knowsAbout/award (omit any you are unsure of).
Assert only facts you are confident are real; never invent citations."""


def _ollama_author_prompt(name, hint=""):
    onto = ONTOLOGY.read_text(encoding="utf-8")
    # compact ontology context: class/property/individual declarations only
    onto_terms = "\n".join(l for l in onto.splitlines()
                           if re.match(r'^:[A-Za-z]\w*\s', l) or " a owl:Class" in l
                           or " a owl:ObjectProperty" in l or " a :ConnectionType" in l)[:6000]
    exemplar = EXEMPLAR.read_text(encoding="utf-8")
    corpus = tool_list_instances({})
    return (f"Author the COMPLETE idea-lineage Turtle for the mathematician: {name}\n\n"
            f"{('CROSS-LINK HINT: ' + hint) if hint else ''}\n\n"
            f"=== idea-lineage ontology terms (use only these il:/connection terms) ===\n{onto_terms}\n\n"
            f"=== EXEMPLAR to match exactly (structure, sections, style) ===\n{exemplar}\n\n"
            f"=== existing instances — import & cross-link to these namespaces, do NOT duplicate ===\n{corpus}\n\n"
            f"Now output ONLY the complete .ttl for {name}.")


def run_ollama_session(name, out_file, args):
    """Local-only authoring + verify->fix with Ollama. Returns (ok, path).
    NOTE: facts are NOT web-grounded here — a structural PASS is not a factual PASS."""
    host = ollama_host()
    model = args.ollama_model
    print(f"[ollama] authoring {out_file} with {model} (local, ungrounded) ...")
    try:
        content = _extract_turtle(ollama_chat(model, OLLAMA_AUTHOR_SYSTEM, _ollama_author_prompt(name), host))
    except Exception as exc:  # noqa: BLE001
        print(f"[ollama] author call failed: {exc}")
        return False, _write_ref(out_file)
    fp = _write_ref(out_file)
    fp.write_text(content, encoding="utf-8")
    ok, report = verify(fp)
    print(f"[ollama] verify 1: {'PASS' if ok else 'FAIL'}")
    for attempt in range(2, args.max_iters + 1):
        if ok:
            break
        fix_user = ("This .ttl FAILED verification. Return the COMPLETE corrected .ttl only (no prose).\n\n"
                    f"=== verifier errors ===\n{report}\n\n=== current file ===\n{fp.read_text(encoding='utf-8')}")
        try:
            content = _extract_turtle(ollama_chat(model, OLLAMA_AUTHOR_SYSTEM, fix_user, host))
        except Exception as exc:  # noqa: BLE001
            print(f"[ollama] fix call failed: {exc}")
            break
        fp.write_text(content, encoding="utf-8")
        ok, report = verify(fp)
        print(f"[ollama] verify {attempt}: {'PASS' if ok else 'FAIL'}")
    if not ok:
        print("[ollama] could not reach a clean structural verification locally.")
    else:
        print("[ollama] ⚠ STRUCTURALLY VALID but facts are NOT web-grounded — "
              "run an Anthropic grounding pass (`--provider anthropic improve`) before trusting.")
    return ok, fp


CACHE = GENERATED / ".studio-cache.json"


def cache_load():
    try:
        return json.loads(CACHE.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def cache_record(slug, name, provider, model, ok):
    d = cache_load()
    d[slug] = {"name": name, "provider": provider, "model": model, "verified": bool(ok)}
    GENERATED.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(d, indent=2, ensure_ascii=False), encoding="utf-8")


def already_done(out_file):
    """True + path if the instance exists and verifies clean (so we can skip API spend)."""
    fp = _read_ref(out_file)
    if not fp.exists():
        return False, fp
    ok, _ = verify(fp)
    return ok, fp


def resolve_provider(args):
    """auto = local-first with Anthropic escalation; degrade to whatever is available."""
    have_oll = ollama_available()
    have_key = bool(os.environ.get("ANTHROPIC_API_KEY"))
    if args.provider == "ollama":
        return "ollama"
    if args.provider == "anthropic":
        return "anthropic"
    # auto
    if have_oll and have_key:
        return "auto"
    if have_oll:
        print("[router] no ANTHROPIC_API_KEY — running local (Ollama) only.")
        return "ollama"
    return "anthropic"


# ---------------------------------------------------------------------------
# Genealogy-driven selection: consume the fixture in chunks (--next N)
# ---------------------------------------------------------------------------
GENEALOGY = REPO / "static" / "fixture" / "mathematicians-genealogy-r2.json"  # round 2: MSC2020-classified catalog
EXTENDED = REPO / "static" / "fixture" / "extended.json"  # refined delta beyond the catalog (processed by --next)


def _norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", s.lower())


def _surname(name):
    toks = [t for t in re.split(r"\s+", (name or "").strip()) if t]
    return _norm(toks[-1]) if toks else ""


def load_genealogy():
    """Candidate pool for --next: the base catalog PLUS the refined extended delta.
    Extended nodes are appended (they are surname-disjoint from the catalog by
    construction); a surname already in the pool is skipped to stay idempotent."""
    try:
        nodes = json.loads(GENEALOGY.read_text(encoding="utf-8")).get("nodes", [])
    except Exception as exc:  # noqa: BLE001
        sys.exit(f"cannot read genealogy fixture {GENEALOGY}: {exc}")
    if EXTENDED.exists():
        try:
            seen = {_surname(n.get("name", "")) for n in nodes}
            for n in json.loads(EXTENDED.read_text(encoding="utf-8")).get("nodes", []):
                s = _surname(n.get("name", ""))
                if s and s not in seen:
                    nodes.append(n)
                    seen.add(s)
        except Exception:  # noqa: BLE001
            pass
    return nodes


# Known alias files whose slug is not the surname (lean older instances, etc.)
SLUG_ALIASES = {"eg": "galois", "jll": "lagrange", "dh": "hilbert", "pz": "scholze",
                "tt": "tao", "fpr": "ramsey", "mt": "tegmark"}


def present_keys():
    """Normalized ids for instances already in the corpus: the file slug PLUS the
    protagonist's surname (top Person referenced by il:performedBy/il:createdBy) PLUS a
    curated alias map — so alias files (eg=Galois, jll=Lagrange, dh=Hilbert, pz=Scholze,
    tt=Tao, fpr=Ramsey, mt=Tegmark) are correctly recognized as present."""
    import rdflib
    from rdflib import RDF
    from collections import Counter
    keys = set()
    for fp in list(INSTANCES.glob("*.ttl")) + list(GENERATED.glob("*.ttl")):
        keys.add(_norm(fp.stem))
        if fp.stem in SLUG_ALIASES:
            keys.add(SLUG_ALIASES[fp.stem])
        try:
            t = fp.read_text(encoding="utf-8")
            m = EX_NS_RE.search(t)
            ns = m.group(1) if m else None
            g = rdflib.Graph(); g.parse(str(fp), format="turtle")
            persons = set(g.subjects(RDF.type, rdflib.URIRef(IL + "Person")))
            cnt = Counter()
            for prop in ("performedBy", "createdBy"):
                for o in g.objects(None, rdflib.URIRef(IL + prop)):
                    if o in persons and (not ns or str(o).startswith(ns + "#")):
                        cnt[str(o)] += 1
            if cnt:
                nm = g.value(rdflib.URIRef(cnt.most_common(1)[0][0]), rdflib.URIRef(IL + "name"))
                if nm:
                    keys.add(_surname(str(nm)))
        except Exception:  # noqa: BLE001
            pass
    return keys


def select_next(n):
    """The next N genealogy nodes (file order) not yet present in the corpus.
    Returns [(name, slug)] where slug = the stable genealogy node id."""
    present = present_keys()
    picks = []
    for node in load_genealogy():
        nid, name = node.get("id", ""), node.get("name", "")
        if not nid or ({_norm(nid), _surname(name)} & present):
            continue
        picks.append((name, nid, node))
        if len(picks) >= n:
            break
    return picks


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

    tools = local_tool_schemas()
    if not args.no_web:
        tools.append(WEB_SEARCH_TOOL)

    # All MCP servers AND the Anthropic client live inside ONE AsyncExitStack in this
    # task: the client's httpx pool is then closed within this event loop, avoiding the
    # "Event loop is closed" leak when asyncio.run() is called once per name in a batch.
    async with AsyncExitStack() as stack:
        client = await stack.enter_async_context(AsyncAnthropic())  # reads ANTHROPIC_API_KEY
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
                await agent_loop(client, args.model, build_system(), messages, tools, dispatch,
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


def _generate_one(name, out_file, args, facts=""):
    """Generate ONE instance. Returns (status, path), status in {SKIP, PASS, FAIL}.
    Honors the cache (no re-spend) and the provider router. `facts` = authoritative
    fixture data (born/died/field) injected so generated facts match the source."""
    if not args.force_refine:
        done, fp = already_done(out_file)
        if done:
            print(f"[cache] {fp.name} exists & verifies clean — skip (no API spend).")
            return "SKIP", fp
        if fp.exists():
            print(f"[cache] {fp.name} exists but FAILS verification — regenerating.")
    prov = resolve_provider(args)
    prompt = generate_user_prompt(name, out_file, facts)
    print(f"[router] provider = {prov}")
    if prov == "ollama":
        ok, fp = run_ollama_session(name, out_file, args)
    elif prov == "auto":
        ok, fp = run_ollama_session(name, out_file, args)  # cheap local tier first
        if not ok:
            print("[router] local model did not pass the gate — escalating to Anthropic.")
            ok, fp = asyncio.run(run_session(prompt, out_file, args))
    else:  # anthropic
        ok, fp = asyncio.run(run_session(prompt, out_file, args))
    cache_record(_name(out_file)[:-4], name, prov, args.model, ok)
    return ("PASS" if ok else "FAIL"), fp


def cmd_generate(args):
    if args.next:
        return cmd_next(args)
    if not args.name:
        sys.exit("provide a NAME, or use --next N to pull from the genealogy fixture")
    out_file = args.out or (re.sub(r'[^a-z0-9]', '', args.name.split()[-1].lower()) + ".ttl")
    if _read_ref(out_file).exists() and not args.out and not args.force_refine:
        print(f"[warn] {out_file} already exists ({_read_ref(out_file).parent.name}/); "
              f"--out for a new name, or --force-refine to overwrite.")
    if args.dry_run:
        _dry(generate_user_prompt(args.name, out_file), out_file, args)
        return
    status, fp = _generate_one(args.name, out_file, args)
    print(f"\n{status}: {fp.name}")
    sys.exit(0 if status in ("PASS", "SKIP") else 1)


def cmd_next(args):
    """Consume the genealogy fixture in chunks: generate the next N absent nodes."""
    picks = select_next(args.next)
    if not picks:
        print("[next] nothing absent — the genealogy is fully covered by the corpus.")
        return
    print(f"[next] {len(picks)} absent genealogy node(s) to generate:")
    for nm, slug, _node in picks:
        print(f"    {slug:20s} {nm}")
    if args.dry_run:
        print("[next] dry-run — not generating (drop --dry-run to run).")
        return
    tally = {"PASS": 0, "SKIP": 0, "FAIL": 0}
    fails = []
    for i, (nm, slug, node) in enumerate(picks, 1):
        facts = ", ".join(f"{k}: {node[k]}" for k in ("born", "died", "field")
                          if node.get(k) not in (None, ""))
        print(f"\n[next {i}/{len(picks)}] {nm} -> {slug}.ttl")
        st, _fp = _generate_one(nm, slug, args, facts=facts)
        tally[st] = tally.get(st, 0) + 1
        if st == "FAIL":
            fails.append(nm)
    print(f"\n[next] PASS={tally['PASS']} SKIP={tally['SKIP']} FAIL={tally['FAIL']}")
    if fails:
        print("  failed:", ", ".join(fails))
    sys.exit(1 if fails else 0)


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
    sample = EXEMPLAR if EXEMPLAR.exists() else None
    if sample:
        ok, report = verify(sample)
        print(f"verify({sample.name}) -> {'PASS' if ok else 'FAIL'}\n{report}")


def main():
    # shared flags usable either before OR after the subcommand
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--model", default=DEFAULT_MODEL, help="Anthropic model (the high-power tier)")
    common.add_argument("--provider", choices=["auto", "anthropic", "ollama"], default="anthropic",
                        help="anthropic=Sonnet (default; the local 7-8B models time out on this task); "
                             "auto=local Ollama draft first, escalate to Anthropic on gate failure "
                             "(opt-in; only worthwhile with a capable local model + slimmed prompt); "
                             "ollama=local only (structural, NOT web-grounded)")
    common.add_argument("--ollama-model", default="qwen2.5-coder:7b",
                        help="local model for the cheap tier (must be pulled in ollama)")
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
    g.add_argument("name", nargs="?", help="mathematician name (omit when using --next)")
    g.add_argument("--out", help="output filename (default: surname.ttl)")
    g.add_argument("--next", type=int, metavar="N",
                   help="generate the next N genealogy nodes (from the fixture) not yet in the corpus")
    g.add_argument("--force-refine", action="store_true",
                   help="regenerate even if the instance already exists and verifies clean")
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
