#!/usr/bin/env python3
"""Single-shot authoring benchmark for local Ollama models on the idea-lineage task.
Each model authors ONE TTL for the same subject (not in the corpus); we score by:
parses? -> structural audit-issue count -> triples -> wall time. No corpus pollution
(outputs go to _tmp/bench/). This measures raw authoring ability; production uses the
verify->fix loop on top of the winner."""
import sys, time, json
sys.path.insert(0, "scripts")
import problem_studio as ps           # noqa: E402
import rdflib                         # noqa: E402
from pathlib import Path             # noqa: E402

NAME = "Bernhard Riemann"            # rich, many cross-links, not in the corpus
MODELS = ["qwen2.5-coder:7b", "qwen2.5:7b", "llama3.1:8b", "codegemma:7b", "qwen2.5-coder:1.5b"]
OUT = Path("_tmp/bench"); OUT.mkdir(parents=True, exist_ok=True)
prompt = ps._ollama_author_prompt(NAME)
res = []
print(f"benchmark subject: {NAME}\nprompt size: {len(prompt)} chars\n")
for m in MODELS:
    t0 = time.time(); status = "?"; issues = []; ntr = 0; nbytes = 0
    try:
        raw = ps.ollama_chat(m, ps.OLLAMA_AUTHOR_SYSTEM, prompt, num_ctx=32768, timeout=700)
        ttl = ps._extract_turtle(raw); nbytes = len(ttl)
        fp = OUT / (m.replace(":", "_") + ".ttl"); fp.write_text(ttl, encoding="utf-8")
        try:
            g = rdflib.Graph(); g.parse(str(fp), format="turtle"); ntr = len(g); status = "parses"
            issues = ps.audit_instance(fp)
        except Exception as e:        # noqa: BLE001
            status = "PARSE-FAIL"; issues = [str(e).splitlines()[0][:70]]
    except Exception as e:            # noqa: BLE001
        status = "ERROR"; issues = [str(e).splitlines()[0][:70]]
    sec = round(time.time() - t0, 1)
    n_iss = len(issues)
    res.append({"model": m, "status": status, "audit_issues": n_iss, "triples": ntr,
                "bytes": nbytes, "sec": sec, "sample_issues": issues[:6]})
    print(f"{m:22s} {status:11s} issues={n_iss:<4d} triples={ntr:<5d} bytes={nbytes:<6d} {sec}s", flush=True)

(OUT / "results.json").write_text(json.dumps(res, indent=2, ensure_ascii=False), encoding="utf-8")
ok = sorted((r for r in res if r["status"] == "parses"), key=lambda r: (r["audit_issues"], -r["triples"]))
print("\n=== RANKING (parses first, then fewest structural audit issues) ===")
for r in ok:
    print(f"  {r['model']:22s} {r['audit_issues']} audit issues, {r['triples']} triples, {r['sec']}s")
if not ok:
    print("  (no model produced parseable Turtle — recommend pulling a larger coder model)")
print("DONE")
