#!/usr/bin/env python3
"""CAS-backed answer checker — the arm-blind verification backbone (PALS's Law).

The harness NEVER trusts a solver's "I solved it." A trial counts as solved only
if this checker confirms the extracted final answer against a machine-checkable
gold spec, using sympy (a real CAS), not hand-rolled numerics.

Gold spec types (the `gold` field of a problem):
  {"type": "sympy_eq",  "value": "pi**2/6"}          symbolic equality
  {"type": "numeric",   "value": 1.2020569, "tol": 1e-6}
  {"type": "boolean",   "value": true}
  {"type": "set",       "value": ["1", "-1"]}        unordered set equality
  {"type": "minpoly",   "value": "x**2 - 2", "symbol": "x"}  candidate's minimal polynomial
  {"type": "exact_str", "value": "e"}                normalised string compare (fallback)

Answer extraction prefers \\boxed{...}, then a trailing "= …", then the last line.
Parsing uses sympy.parse_expr (tokeniser, not eval) with a restricted symbol table.

Run the self-test:  python3 experiments/llm-math-corpus/checker.py --selftest
"""
from __future__ import annotations

import re

import sympy as sp
from sympy.parsing.sympy_parser import (convert_xor, implicit_multiplication_application,
                                        parse_expr, standard_transformations)

# convert_xor: treat "^" as power (LLMs write pi^2); implicit mult: "2 pi" → 2*pi
_TRANSFORMS = standard_transformations + (convert_xor, implicit_multiplication_application)
_LOCALS = {
    "pi": sp.pi, "E": sp.E, "e": sp.E, "I": sp.I, "oo": sp.oo, "inf": sp.oo,
    "infinity": sp.oo, "euler_gamma": sp.EulerGamma, "gamma": sp.gamma,
    "zeta": sp.zeta, "sqrt": sp.sqrt, "ln": sp.log, "log": sp.log,
    "exp": sp.exp, "phi": sp.GoldenRatio, "Catalan": sp.Catalan,
}
for _s in "x y z n k a b c m t s".split():
    _LOCALS[_s] = sp.Symbol(_s)


def _parse(text: str):
    return parse_expr(text, local_dict=_LOCALS, transformations=_TRANSFORMS, evaluate=True)


def extract_answer(solution_text: str) -> str | None:
    """Pull the final answer out of free-form solver output."""
    if not solution_text:
        return None
    m = list(re.finditer(r"\\boxed\{([^{}]+)\}", solution_text))
    if m:
        return m[-1].group(1).strip()
    m = list(re.finditer(r"(?im)^\s*(?:final answer|answer)\s*[:=]\s*(.+?)\s*$", solution_text))
    if m:
        return m[-1].group(1).strip().rstrip(".")
    # last standalone "= RHS"
    m = list(re.finditer(r"=\s*([^=\n]+?)\s*$", solution_text.strip().splitlines()[-1])) \
        if solution_text.strip() else []
    if m:
        return m[-1].group(1).strip().rstrip(".")
    last = solution_text.strip().splitlines()[-1].strip() if solution_text.strip() else ""
    return last or None


def _norm_str(s: str) -> str:
    return re.sub(r"\s+", "", str(s).lower())


def check(gold: dict, solution_text: str) -> tuple[bool, str]:
    """Return (verified, detail). Never raises."""
    cand = extract_answer(solution_text)
    if cand is None:
        return False, "no answer extracted"
    t = (gold or {}).get("type", "sympy_eq")
    val = gold.get("value")
    try:
        if t == "boolean":
            truthy = _norm_str(cand) in {"true", "yes", "1", "t"}
            falsy = _norm_str(cand) in {"false", "no", "0", "f"}
            if not (truthy or falsy):
                # accept a parsed boolean
                truthy = bool(_parse(cand))
            return (truthy == bool(val)), f"candidate={cand!r} gold={val}"

        if t == "exact_str":
            return (_norm_str(cand) == _norm_str(val)), f"candidate={cand!r} gold={val!r}"

        if t == "numeric":
            tol = float(gold.get("tol", 1e-6))
            c = complex(sp.N(_parse(cand)))
            ok = abs(c - complex(val)) <= tol
            return ok, f"|{c}-{val}|<= {tol} → {ok}"

        if t == "set":
            cs = {sp.simplify(_parse(x)) for x in re.split(r"[,;]", cand) if x.strip()}
            gs = {sp.simplify(_parse(x)) for x in val}
            return (cs == gs), f"candidate={cs} gold={gs}"

        if t == "minpoly":
            sym = sp.Symbol(gold.get("symbol", "x"))
            mp = sp.minimal_polynomial(_parse(cand), sym)
            want = _parse(val) if isinstance(val, str) else val
            ok = sp.simplify(mp - want) == 0 or mp.as_poly(sym).monic() == sp.Poly(want, sym).monic()
            return bool(ok), f"minpoly={mp} gold={want}"

        # default: symbolic equality
        c = _parse(cand)
        g = _parse(val) if isinstance(val, str) else sp.sympify(val)
        if sp.simplify(c - g) == 0:
            return True, f"{cand} ≡ {val}"
        try:
            if bool(sp.Eq(c, g).simplify()) is True or c.equals(g):
                return True, f"{cand} ≡ {val} (equals)"
        except Exception:  # noqa: BLE001
            pass
        # numeric fallback for stubborn constants
        try:
            if abs(complex(sp.N(c)) - complex(sp.N(g))) < 1e-9:
                return True, f"{cand} ≈ {val} (numeric)"
        except Exception:  # noqa: BLE001
            pass
        return False, f"{cand} ≠ {val}"
    except Exception as exc:  # noqa: BLE001 — a malformed answer is just wrong, not a crash
        return False, f"parse/check error on {cand!r}: {exc}"


_SELFTEST = [
    ({"type": "sympy_eq", "value": "pi**2/6"}, "Therefore the sum is \\boxed{pi**2/6}.", True),
    ({"type": "sympy_eq", "value": "pi**2/6"}, "Final answer: (1/6)*pi^2", True),
    ({"type": "sympy_eq", "value": "pi**2/6"}, "answer: pi**2/7", False),
    ({"type": "numeric", "value": 1.2020569, "tol": 1e-4}, "Answer = 1.20206", True),
    ({"type": "boolean", "value": True}, "So the statement is \\boxed{True}.", True),
    ({"type": "boolean", "value": False}, "Answer: true", False),
    ({"type": "set", "value": ["1", "-1"]}, "The solutions are = -1, 1", True),
    ({"type": "minpoly", "value": "x**2 - 2", "symbol": "x"}, "answer: sqrt(2)", True),
    ({"type": "exact_str", "value": "transcendental"}, "Answer: Transcendental", True),
]


def _selftest() -> int:
    ok = 0
    for gold, sol, want in _SELFTEST:
        got, detail = check(gold, sol)
        mark = "✓" if got == want else "✗ FAIL"
        if got == want:
            ok += 1
        print(f"  {mark}  want={want!s:5} got={got!s:5}  [{gold['type']}]  {detail}")
    print(f"[checker] {ok}/{len(_SELFTEST)} self-tests passed")
    return 0 if ok == len(_SELFTEST) else 1


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    raise SystemExit(_selftest() if a.selftest else _selftest())
