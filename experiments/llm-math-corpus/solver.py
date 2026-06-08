#!/usr/bin/env python3
"""The arm-wired solve step: navigate (per arm) → inject context (budget-capped) →
generate → CAS-verify. One call = one trial.

Context injection (not agentic tool-calling) is deliberate: the navigation is
deterministic and reproducible, and it removes tool-use variance as a confound.
All arms share the same context-character budget, so A1's extra structure cannot
win merely by spending more tokens (and we record the injected size anyway).
"""
from __future__ import annotations

from dataclasses import dataclass

import navigator as nav
from checker import check, extract_answer

ARM_MODE = {
    "A0_solo": "none",
    "A1_idea_lineage": "full",
    "A2_stripped": "stripped",
    "A3_generic": "generic",
}

SYSTEM = (
    "You are a rigorous mathematician. Solve the problem completely. Show concise "
    "reasoning, then state the final answer on its own line as \\boxed{...}. If you "
    "cannot solve it, say so honestly rather than guessing — an unverifiable claim "
    "is worse than an admission."
)


@dataclass
class Budget:
    max_tokens: int = 4096
    max_context_chars: int = 6000   # identical across arms (parity)
    k_cards: int = 5


def _query(problem: dict) -> str:
    return problem.get("technique") or problem.get("statement", "")[:120]


def solve(corpus, problem: dict, arm: str, model, *, seed: int = 0,
          budget: Budget | None = None) -> dict:
    budget = budget or Budget()
    mode = ARM_MODE[arm]
    bundle = nav.navigate(corpus, _query(problem), mode, k=budget.k_cards)
    context = nav.render(bundle) if mode != "none" else ""
    if len(context) > budget.max_context_chars:           # parity cap across arms
        context = context[: budget.max_context_chars] + "\n…(truncated)…"

    parts = [f"PROBLEM:\n{problem['statement']}"]
    if context:
        parts.append("REFERENCE CONTEXT (analogous prior work — use as strategic "
                     "prior, it is NOT the answer):\n" + context)
    parts.append("Now solve. End with \\boxed{...}.")
    prompt = "\n\n".join(parts)

    out = model.generate(SYSTEM, prompt, max_tokens=budget.max_tokens, seed=seed,
                         ctx={"problem": problem, "arm": arm, "seed": seed})
    verified, detail = check(problem.get("gold", {}), out["text"])
    return {
        "problem_id": problem["id"],
        "arm": arm,
        "mode": mode,
        "seed": seed,
        "model": getattr(model, "name", getattr(model, "model", "?")),
        "technique": problem.get("technique"),
        "stratum": problem.get("stratum"),
        "coverage": problem.get("coverage"),
        "post_cutoff": problem.get("post_cutoff"),
        "perturbed": problem.get("perturbed"),
        "n_cards": len(bundle.get("cards", [])),
        "context_chars": len(context),
        "input_tokens": out.get("input_tokens"),
        "output_tokens": out.get("output_tokens"),
        "answer": extract_answer(out["text"]),
        "verified": bool(verified),
        "verdict_detail": detail,
        # store the raw solution so grading is auditable / re-gradeable
        "solution_text": out["text"],
    }
