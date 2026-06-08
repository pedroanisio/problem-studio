#!/usr/bin/env python3
"""Pluggable solver backends.

A model is anything with:
    generate(system: str, prompt: str, *, max_tokens: int, seed: int, ctx: dict|None)
      -> {"text": str, "input_tokens": int, "output_tokens": int}

Two backends:
  MockModel       deterministic; for PIPELINE VALIDATION ONLY. It fabricates a
                  configurable arm effect so the runner/analysis can be exercised
                  end-to-end without an API key. Its outputs are SYNTHETIC and must
                  never be read as findings.
  AnthropicModel  real solver via the Anthropic Messages API (optional: needs
                  `pip install anthropic` and ANTHROPIC_API_KEY). The model under
                  test is a CLI parameter.
"""
from __future__ import annotations

import hashlib
import os


# --------------------------------------------------------------------------- #
# gold → a correct / incorrect candidate string (mock only)                    #
# --------------------------------------------------------------------------- #
def _gold_answer(gold: dict) -> str:
    t = gold.get("type", "sympy_eq")
    v = gold.get("value")
    if t == "boolean":
        return "True" if v else "False"
    if t == "set":
        return ", ".join(str(x) for x in v)
    return str(v)


def _wrong_answer(gold: dict) -> str:
    t = gold.get("type", "sympy_eq")
    v = gold.get("value")
    if t == "boolean":
        return "False" if v else "True"
    if t == "numeric":
        return str(float(v) + 1.0)
    if t == "set":
        return "0"
    return f"({v}) + 1"


class MockModel:
    """SYNTHETIC backend for plumbing tests. NOT a scientific result.

    solved-probability = base + per-arm delta(effect). With effect=0 the arms are
    identical (honest null), which still exercises the full pipeline.
    """

    name = "mock"

    def __init__(self, base: float = 0.45, effect: float = 0.0):
        self.base = base
        # the treatment (A1) gets the full effect; controls get a fraction
        self.delta = {"A0_solo": 0.0, "A1_idea_lineage": effect,
                      "A2_stripped": 0.4 * effect, "A3_generic": 0.2 * effect}

    def _u(self, *parts) -> float:
        h = hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()
        return int(h[:8], 16) / 0xFFFFFFFF

    def generate(self, system, prompt, *, max_tokens=2048, seed=0, ctx=None):
        ctx = ctx or {}
        problem, arm = ctx.get("problem", {}), ctx.get("arm", "A0_solo")
        gold = problem.get("gold", {"type": "sympy_eq", "value": "0"})
        p = min(0.98, self.base + self.delta.get(arm, 0.0))
        solved = self._u(problem.get("id"), arm, seed) < p
        # a correct candidate may differ from the gold SPEC (e.g. minpoly), so prefer
        # the problem's answer_example when present
        correct = problem.get("answer_example") or _gold_answer(gold)
        ans = correct if solved else _wrong_answer(gold)
        text = (f"[MOCK arm={arm} seed={seed}] reasoning… "
                f"Final answer: \\boxed{{{ans}}}")
        return {"text": text, "input_tokens": len(prompt) // 4,
                "output_tokens": len(text) // 4}


class AnthropicModel:
    """Real solver via the Anthropic Messages API. Optional dependency."""

    def __init__(self, model: str = "claude-sonnet-4-6"):
        try:
            import anthropic
        except ImportError as exc:  # noqa: BLE001
            raise SystemExit("AnthropicModel needs `pip install anthropic` and "
                             "ANTHROPIC_API_KEY.") from exc
        if not os.environ.get("ANTHROPIC_API_KEY"):
            raise SystemExit("Set ANTHROPIC_API_KEY to use AnthropicModel.")
        self._client = anthropic.Anthropic()
        self.name = self.model = model

    def generate(self, system, prompt, *, max_tokens=4096, seed=0, ctx=None):
        # The Messages API has no seed; we vary the prompt prefix by seed so repeated
        # runs are distinct samples, and record usage for the efficiency covariate.
        msg = self._client.messages.create(
            model=self.model, max_tokens=max_tokens, system=system,
            messages=[{"role": "user",
                       "content": f"(attempt #{seed})\n{prompt}"}],
        )
        text = "".join(b.text for b in msg.content if getattr(b, "type", "") == "text")
        u = msg.usage
        return {"text": text, "input_tokens": u.input_tokens, "output_tokens": u.output_tokens}


def make_model(spec: str):
    """spec: 'mock', 'mock:0.15' (effect), or 'anthropic:claude-sonnet-4-6'."""
    kind, _, rest = spec.partition(":")
    if kind == "mock":
        return MockModel(effect=float(rest) if rest else 0.0)
    if kind == "anthropic":
        return AnthropicModel(model=rest or "claude-sonnet-4-6")
    raise SystemExit(f"unknown model spec: {spec!r}")
