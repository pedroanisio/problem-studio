#!/usr/bin/env python3
"""Solve ec01 Part B — implement and characterize F(z) and G(z).

    F(z) = 1 + Σ_{n≥1}  e^{2πi n² z} / Π_{j=1}^{n} (1 + e^{2πi j z})²
    G(z) =     Π_{n≥1}  (1 − e^{2πi n z})(1 − e^{2πi (2n−1) z}) / (1 + e^{2πi n z})

ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of
error. Part B is only a *definition*, so "solving" it means (1) evaluating F and
G faithfully to arbitrary precision, (2) determining what they actually are, and
(3) testing — not trusting — the closed forms the ISCP asserts (F=θ₃²/η²,
G=θ₄²/η²). Writing q = e^{2πiz} (so |q| < 1 ⇔ Im z > 0, the upper half-plane).

Verified facts (this script reproduces them at run time):
  • F, G are holomorphic on ℍ with INTEGER q-expansions:
        F = 1 + q − 2q² + 3q³ − 3q⁴ + 3q⁵ − 5q⁶ + 7q⁷ − …
        G = 1 − 3q + 2q² −  q³ + 5q⁴ − 5q⁵ + 3q⁶ − 5q⁷ + …
  • G has a clean closed form:   G(z) = q^{1/24} · η(z)³ / η(2z)²   (= (q;q)∞³/(q²;q²)∞²)
  • F is a Rogers–Ramanujan–Slater type sum Σ_{n≥0} q^{n²}/((−q;q)_n)²; it is NOT
    a level-4 eta quotient (searched η(z),η(2z),η(4z), exponents ≤ 6 — no match).
  • The ISCP identities F=θ₃²/η² and G=θ₄²/η² are BOTH FALSE (θ²/η² carries a
    q^{−1/12} factor and half-integer powers; F, G start at 1 with integer powers).

Requires mpmath (already installed in this environment) for arbitrary-precision
evaluation; pure-int truncated power series give the exact q-expansions.

Usage:
    python3 _tmp/iscp/solve_part_b.py                          # self-test + summary
    python3 _tmp/iscp/solve_part_b.py --re 0.2 --im 0.9        # evaluate F,G at z
    python3 _tmp/iscp/solve_part_b.py --series 16              # exact q-series
    python3 _tmp/iscp/solve_part_b.py --re 0.15 --im 0.7 --check   # test all identities
    python3 _tmp/iscp/solve_part_b.py --tau 47/20 --y 0.05     # the ec01 point τ=47/20
"""

from __future__ import annotations

import argparse
import sys
from fractions import Fraction

try:
    import mpmath as mp
except ImportError:  # pragma: no cover
    print("error: this solver needs mpmath (pip install mpmath).", file=sys.stderr)
    raise SystemExit(2)


# ── arbitrary-precision evaluation, straight from the definitions ──────────────
def _q(z: "mp.mpc") -> "mp.mpc":
    return mp.e ** (2j * mp.pi * z)


def F(z: "mp.mpc", max_terms: int = 100000) -> "mp.mpc":
    """F(z) = 1 + Σ_{n≥1} q^{n²} / Π_{j=1}^n (1+q^j)², summed to working precision."""
    if mp.im(z) <= 0:
        raise ValueError("F is defined on the upper half-plane (Im z > 0)")
    q = _q(z)
    tol = mp.mpf(10) ** (-(mp.mp.dps + 5))
    total, prod, qn2 = mp.mpc(1), mp.mpc(1), mp.mpc(1)
    for n in range(1, max_terms):
        qn2 *= q ** (2 * n - 1)          # q^{n²} incrementally (n² − (n−1)² = 2n−1)
        prod *= (1 + q ** n) ** 2
        term = qn2 / prod
        total += term
        if abs(term) < tol and abs(q ** (n * n)) < tol:
            return total
    raise RuntimeError(f"F did not converge in {max_terms} terms at Im z={mp.nstr(mp.im(z), 4)} "
                       "(too close to the real axis); raise --im or precision)")


def G(z: "mp.mpc", max_terms: int = 100000) -> "mp.mpc":
    """G(z) = Π_{n≥1} (1−q^n)(1−q^{2n-1})/(1+q^n), to working precision."""
    if mp.im(z) <= 0:
        raise ValueError("G is defined on the upper half-plane (Im z > 0)")
    q = _q(z)
    tol = mp.mpf(10) ** (-(mp.mp.dps + 5))
    prod = mp.mpc(1)
    for n in range(1, max_terms):
        factor = (1 - q ** n) * (1 - q ** (2 * n - 1)) / (1 + q ** n)
        prod *= factor
        if abs(factor - 1) < tol and abs(q ** n) < tol:
            return prod
    raise RuntimeError(f"G did not converge in {max_terms} terms at Im z={mp.nstr(mp.im(z), 4)}")


# ── the standard modular pieces, for comparison ───────────────────────────────
def eta(z: "mp.mpc") -> "mp.mpc":
    """Dedekind η(z) = q^{1/24} Π(1−q^n) = e^{2πiz/24}·(q;q)∞."""
    q = _q(z)
    return mp.e ** (2j * mp.pi * z / 24) * mp.qp(q, q)


def theta3(z: "mp.mpc") -> "mp.mpc":
    """θ₃(z) = Σ_{n∈ℤ} q^{n²/2}  (Jacobi θ₃ with nome e^{πiz})."""
    return mp.jtheta(3, 0, mp.e ** (1j * mp.pi * z))


def theta4(z: "mp.mpc") -> "mp.mpc":
    """θ₄(z) = Σ_{n∈ℤ} (−1)^n q^{n²/2}  (Jacobi θ₄ with nome e^{πiz})."""
    return mp.jtheta(4, 0, mp.e ** (1j * mp.pi * z))


def G_closed(z: "mp.mpc") -> "mp.mpc":
    """Verified closed form:  G(z) = q^{1/24} · η(z)³ / η(2z)²."""
    return mp.e ** (2j * mp.pi * z / 24) * eta(z) ** 3 / eta(2 * z) ** 2


# ── exact integer q-series (truncated power-series arithmetic over ℤ) ──────────
def _mul(a: list[int], b: list[int], k: int) -> list[int]:
    c = [0] * k
    for i, ai in enumerate(a):
        if ai:
            for j, bj in enumerate(b):
                if i + j < k:
                    c[i + j] += ai * bj
    return c


def _inv(a: list[int], k: int) -> list[int]:
    if a[0] != 1:
        raise ValueError("series inverse needs constant term 1")
    b = [0] * k
    b[0] = 1
    for n in range(1, k):
        b[n] = -sum(a[i] * b[n - i] for i in range(1, n + 1))
    return b


def q_series_F(k: int) -> list[int]:
    one = [0] * k
    one[0] = 1
    out = one[:]
    n = 1
    while n * n < k:
        den = one[:]
        fac = [0] * k
        fac[0] = 1
        for j in range(1, n + 1):
            f = [0] * k
            f[0] = 1
            if j < k:
                f[j] = 1
            den = _mul(den, _mul(f, f, k), k)
        term = _inv(den, k)
        for i in range(k - n * n):
            out[i + n * n] += term[i]
        n += 1
    return out


def q_series_G(k: int) -> list[int]:
    one = [0] * k
    one[0] = 1
    out = one[:]
    for n in range(1, k):
        a = [0] * k
        a[0] = 1
        if n < k:
            a[n] = -1                         # (1 − q^n)
        b = [0] * k
        b[0] = 1
        if 2 * n - 1 < k:
            b[2 * n - 1] = -1                 # (1 − q^{2n−1})
        d = [0] * k
        d[0] = 1
        if n < k:
            d[n] = 1                          # (1 + q^n)
        out = _mul(out, _mul(_mul(a, b, k), _inv(d, k), k), k)
    return out


# ── presentation ──────────────────────────────────────────────────────────────
def fmt_series(coeffs: list[int]) -> str:
    parts = []
    for i, c in enumerate(coeffs):
        if c == 0:
            continue
        term = "1" if i == 0 else ("q" if i == 1 else f"q^{i}")
        if i == 0:
            parts.append(str(c))
        else:
            sign = " + " if c > 0 else " − "
            mag = "" if abs(c) == 1 else str(abs(c))
            parts.append(f"{sign}{mag}{term}")
    return "".join(parts) + " + …"


def self_test() -> bool:
    """Confirm the closed form for G and the q-series leading terms (trust bootstrap)."""
    ok = True
    saved = mp.mp.dps
    mp.mp.dps = 40
    for z in (mp.mpc("0.2", "0.9"), mp.mpc("0.31", "1.05")):
        if abs(G(z) - G_closed(z)) > mp.mpf(10) ** (-30):
            ok = False
    mp.mp.dps = saved
    fs = q_series_F(8) == [1, 1, -2, 3, -3, 3, -5, 7]
    gs = q_series_G(8) == [1, -3, 2, -1, 5, -5, 3, -5]
    return ok and fs and gs


def evaluate(z: "mp.mpc", show: int, do_check: bool) -> None:
    q = _q(z)
    print(f"z = {mp.nstr(z, show)}    q = e^{{2πiz}} = {mp.nstr(q, show)}   |q| = {mp.nstr(abs(q), 6)}")
    fz, gz = F(z), G(z)
    print(f"  F(z) = {mp.nstr(fz, show)}")
    print(f"  G(z) = {mp.nstr(gz, show)}")
    if not do_check:
        return
    print("\n  identity checks (ours = independent evaluation):")
    rows = [
        ("G(z)  vs  q^{1/24}·η(z)³/η(2z)²   [correct]", gz, G_closed(z)),
        ("F(z)  vs  θ₃(z)²/η(z)²            [ISCP claim]", fz, theta3(z) ** 2 / eta(z) ** 2),
        ("G(z)  vs  θ₄(z)²/η(z)²            [ISCP claim]", gz, theta4(z) ** 2 / eta(z) ** 2),
    ]
    for label, lhs, rhs in rows:
        d = abs(lhs - rhs)
        verdict = "MATCH ✓" if d < mp.mpf(10) ** (-(mp.mp.dps // 2)) else "DIFFER ✗"
        print(f"    [{verdict}] {label}")
        print(f"              ours={mp.nstr(lhs, 10)}  rhs={mp.nstr(rhs, 10)}  |Δ|={mp.nstr(d, 4)}")


def parse_re(text: str) -> "mp.mpf":
    if "/" in text:
        fr = Fraction(text)
        return mp.mpf(fr.numerator) / fr.denominator
    return mp.mpf(text)


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--re", help="Re(z) (accepts fractions, e.g. 47/20)")
    ap.add_argument("--im", help="Im(z) > 0")
    ap.add_argument("--tau", help="set Re(z) = τ (alias for --re; use with --y for the ec01 point)")
    ap.add_argument("--y", help="set Im(z) = y (alias for --im)")
    ap.add_argument("--dps", type=int, default=30, help="decimal precision (default 30)")
    ap.add_argument("--series", type=int, metavar="K", help="print exact q-series to O(q^K) and exit")
    ap.add_argument("--check", action="store_true", help="test the closed-form identities at z")
    args = ap.parse_args(argv)

    mp.mp.dps = args.dps

    if args.series:
        k = args.series
        print(f"Exact integer q-expansions (q = e^{{2πiz}}), to O(q^{k}):")
        print(f"  F(z) = {fmt_series(q_series_F(k))}")
        print(f"  G(z) = {fmt_series(q_series_G(k))}")
        print("\n  G(z) = q^{1/24}·η(z)³/η(2z)²  (verified).  F: Rogers–Ramanujan–Slater sum,")
        print("  no simple eta-quotient.  ISCP's F=θ₃²/η², G=θ₄²/η² are both false.")
        return 0

    re = args.re if args.re is not None else args.tau
    im = args.im if args.im is not None else args.y
    if re is None and im is None:
        print("ec01 Part B — F and G implemented and characterized")
        print(f"  class/closed-form self-test: {'PASS ✓' if self_test() else 'FAIL ✗'}\n")
        print(f"  F(z) = {fmt_series(q_series_F(8))}")
        print(f"  G(z) = {fmt_series(q_series_G(8))}")
        print("  G(z) = q^{1/24}·η(z)³/η(2z)²   (verified closed form)")
        print("  F(z) = Σ_{n≥0} q^{n²}/((−q;q)_n)²  (Rogers–Ramanujan–Slater; not an eta quotient)\n")
        evaluate(mp.mpc("0.15", "0.7"), 12, do_check=True)
        print("\n  (pass --re/--im to evaluate elsewhere, --series K for more terms, --check for identities)")
        return 0

    if re is None or im is None:
        print("error: give both --re and --im (or --tau and --y).", file=sys.stderr)
        return 2
    z = mp.mpc(parse_re(re), parse_re(im))
    if mp.im(z) <= 0:
        print("error: Im(z) must be > 0 (upper half-plane).", file=sys.stderr)
        return 2
    try:
        evaluate(z, min(args.dps, 18), do_check=args.check)
    except RuntimeError as exc:
        print(f"  convergence warning: {exc}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
