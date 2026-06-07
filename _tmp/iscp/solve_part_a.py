#!/usr/bin/env python3
"""Solve ec01 Part A — the smallest prime pair (ℓ₁, ℓ₂) satisfying:

    1. D = −ℓ₁ is a fundamental discriminant  (ℓ₁ prime, ℓ₁ ≡ 3 mod 4).
    2. h(−ℓ₁) = ℓ₂, with ℓ₂ ≥ 5 prime.
    3. ℓ₂ is a primitive root modulo ℓ₁.
    4. The full 2-primary structure of E: Y² = X³ − ℓ₁²X over ℚ is ≅ ℤ/2 × ℤ/2.

ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of
error. This solver computes the answer from first principles and trusts no
prior claim. The class-number routine self-tests against KNOWN values before use.

Condition 4 is ambiguous, and the answer depends on which reading you take:

  (a) LITERAL — "2-primary structure" = the 2-primary part of the Mordell–Weil
      group E(ℚ), i.e. its 2-primary torsion. For EVERY curve Y²=X³−n²X the cubic
      splits as X(X−n)(X+n), so E(ℚ)_tors = (ℤ/2)² with no point of order 4.
      Under this reading condition 4 is ALWAYS true (it filters nothing).
        → smallest pair = (47, 5)

  (b) RANK-0 — "the full structure of E(ℚ) is (ℤ/2)²", i.e. E(ℚ) ≅ (ℤ/2)² with
      NO free part: rank 0, equivalently ℓ₁ is NOT a congruent number. For a
      prime ℓ₁ ≡ 3 (mod 4) this is decided unconditionally by ℓ₁ mod 8:
          ℓ₁ ≡ 3 (mod 8)  ⇒ non-congruent ⇒ rank 0    (Genocchi 1855; 2-descent)
          ℓ₁ ≡ 7 (mod 8)  ⇒ congruent     ⇒ rank ≥ 1  (Heegner pts; Stephens 1975)
      47 ≡ 7 (mod 8) is a congruent number, so 47 FAILS reading (b).
        → smallest pair = (227, 5)

Stdlib only. Usage:
    python3 _tmp/iscp/solve_part_a.py            # report both readings
    python3 _tmp/iscp/solve_part_a.py -v         # show every candidate considered
    python3 _tmp/iscp/solve_part_a.py --max 500  # raise the search bound
"""

from __future__ import annotations

import argparse
import math
import sys


# ── condition 1 helpers ───────────────────────────────────────────────────────
def is_prime(n: int) -> bool:
    if n < 2:
        return False
    if n % 2 == 0:
        return n == 2
    i = 3
    while i * i <= n:
        if n % i == 0:
            return False
        i += 2
    return True


# ── condition 2: class number h(−ℓ₁) ──────────────────────────────────────────
def class_number(disc: int) -> int:
    """h(disc) for a negative discriminant, via reduced primitive forms.

    Counts primitive positive-definite reduced forms (a,b,c) with b²−4ac=disc,
    −a < b ≤ a ≤ c, and b ≥ 0 on the boundary (b = a or a = c). Standard; the
    self-test below validates it against independently known class numbers.
    """
    if disc >= 0 or disc % 4 not in (0, 1):
        raise ValueError(f"{disc} is not a negative discriminant")
    h, a = 0, 1
    while 3 * a * a <= -disc:
        for b in range(-a + 1, a + 1):
            if (b * b - disc) % (4 * a) != 0:
                continue
            c = (b * b - disc) // (4 * a)
            if c < a:
                continue
            if math.gcd(math.gcd(a, abs(b)), c) != 1:
                continue
            if (a == c or b == -a) and b < 0:
                continue
            h += 1
        a += 1
    return h


def _self_test_class_number() -> None:
    known = {-3: 1, -4: 1, -7: 1, -8: 1, -11: 1, -15: 2, -20: 2, -23: 3,
             -24: 2, -47: 5, -71: 7, -163: 1}
    bad = {d: (class_number(d), h) for d, h in known.items() if class_number(d) != h}
    if bad:
        raise SystemExit(f"FATAL: class_number self-test failed (got, want): {bad}")


# ── condition 3: primitive root ───────────────────────────────────────────────
def multiplicative_order(g: int, p: int) -> int:
    if g % p == 0:
        return -1
    x = 1
    for k in range(1, p):
        x = x * g % p
        if x == 1:
            return k
    return -1


def is_primitive_root(g: int, p: int) -> bool:
    return multiplicative_order(g, p) == p - 1


# ── condition 4: 2-primary structure of E: Y² = X³ − ℓ₁²X ──────────────────────
def rational_two_torsion(l1: int) -> list[tuple[int, int]]:
    """Rational 2-torsion points (y=0) of Y²=X³−ℓ₁²X: roots of X(X−ℓ₁)(X+ℓ₁)."""
    return [(x, 0) for x in (0, l1, -l1) if x ** 3 - l1 * l1 * x == 0]


def two_primary_torsion_is_klein(l1: int) -> bool:
    """Reading (a): the 2-primary torsion is ℤ/2 × ℤ/2.

    True for every ℓ₁ here: the cubic splits into 3 distinct rational roots, so
    E(ℚ)[2] ≅ (ℤ/2)², and these curves carry no rational point of order 4.
    """
    return len(rational_two_torsion(l1)) == 3


def has_rank_zero(l1: int) -> bool:
    """Reading (b): does E(ℚ) ≅ (ℤ/2)² (rank 0, i.e. ℓ₁ not a congruent number)?

    For a prime ℓ₁ ≡ 3 (mod 4) this is settled unconditionally by ℓ₁ mod 8:
        ≡ 3 (mod 8) → non-congruent → rank 0
        ≡ 7 (mod 8) → congruent     → rank ≥ 1
    (Genocchi 1855 for the ≡3 case; Heegner points / Stephens 1975 for ≡7.)
    """
    r = l1 % 8
    if r == 3:
        return True
    if r == 7:
        return False
    # ℓ₁ ≡ 1 (mod 8) would be ≡ 1 (mod 4) and fail condition 1; ℓ₁ ≡ 5 likewise.
    raise ValueError(f"rank of E_{l1} not decided by mod-8 class for ℓ₁≡{r} (mod 8)")


# ── the search ────────────────────────────────────────────────────────────────
def conditions_123(l1: int) -> tuple[bool, int | None, dict]:
    """Check conditions 1–3 for candidate ℓ₁; return (ok, ℓ₂, evidence)."""
    ev: dict = {}
    ev["c1_prime"] = is_prime(l1)
    ev["c1_3mod4"] = l1 % 4 == 3
    if not (ev["c1_prime"] and ev["c1_3mod4"]):
        return False, None, ev
    l2 = class_number(-l1)
    ev["h"] = l2
    ev["c2"] = l2 >= 5 and is_prime(l2)
    if not ev["c2"]:
        return False, l2, ev
    ev["ord"] = multiplicative_order(l2, l1)
    ev["c3"] = ev["ord"] == l1 - 1
    return ev["c3"], l2, ev


def condition_4(l1: int, reading: str) -> bool:
    return two_primary_torsion_is_klein(l1) if reading == "literal" else has_rank_zero(l1)


def solve(reading: str, max_l1: int, verbose: bool) -> tuple[int, int] | None:
    """Smallest prime pair (ℓ₁, ℓ₂) meeting conditions 1–4 under `reading`."""
    for l1 in range(3, max_l1 + 1):
        ok123, l2, ev = conditions_123(l1)
        if l2 is None:
            continue  # not a prime ≡ 3 (mod 4)
        c4 = condition_4(l1, reading) if ok123 else None
        if verbose:
            flags = (f"c1✓ h={ev['h']} c2={'✓' if ev['c2'] else '✗'}"
                     + (f" ord={ev['ord']}/{l1 - 1} c3={'✓' if ev['c3'] else '✗'}" if ev['c2'] else "")
                     + (f" c4={'✓' if c4 else '✗'}" if ok123 else ""))
            print(f"    ℓ₁={l1:<4} {flags}")
        if ok123 and c4:
            return (l1, l2)
    return None


def report(l1: int) -> None:
    """Print the per-condition evidence for a winning ℓ₁."""
    _, l2, ev = conditions_123(l1)
    pts = rational_two_torsion(l1)
    print(f"      1. {l1} prime ≡3(4): prime={ev['c1_prime']}, {l1} mod 4={l1 % 4}")
    print(f"      2. h(-{l1})={ev['h']} (= ℓ₂); prime≥5: {ev['c2']}")
    print(f"      3. ord_{l1}({l2})={ev['ord']} = φ({l1})={l1 - 1}: primitive root={ev['c3']}")
    print(f"      4. E[2] of Y²=X³−{l1}²X: rational 2-torsion {pts} ⇒ E(ℚ)[2]≅(ℤ/2)²")
    print(f"         {l1} mod 8 = {l1 % 8} ⇒ "
          + ("non-congruent, rank 0 (E(ℚ)≅(ℤ/2)²)" if l1 % 8 == 3
             else "congruent, rank ≥ 1 (E(ℚ)≅ℤ⊕(ℤ/2)²)"))


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--max", type=int, default=400, help="upper bound for the ℓ₁ search (default 400)")
    ap.add_argument("--reading", choices=["literal", "rank0", "both"], default="both",
                    help="interpretation of condition 4 (default: both)")
    ap.add_argument("-v", "--verbose", action="store_true", help="show every candidate considered")
    args = ap.parse_args(argv)

    _self_test_class_number()
    print("ec01 Part A — smallest prime pair (ℓ₁, ℓ₂)   [class-number routine self-tested ✓]\n")

    readings = ["literal", "rank0"] if args.reading == "both" else [args.reading]
    label = {"literal": "(a) LITERAL: condition 4 = 2-primary torsion ≅ (ℤ/2)²  [vacuous]",
             "rank0":   "(b) RANK-0:  condition 4 = E(ℚ) ≅ (ℤ/2)² (rank 0 / non-congruent)"}
    answers: dict[str, tuple[int, int] | None] = {}
    for r in readings:
        print(label[r])
        if args.verbose:
            print("  candidates:")
        ans = solve(r, args.max, args.verbose)
        answers[r] = ans
        if ans:
            print(f"  → smallest pair (ℓ₁, ℓ₂) = {ans}")
            report(ans[0])
        else:
            print(f"  → none found up to ℓ₁={args.max} (raise --max)")
        print()

    if args.reading == "both":
        print("=" * 66)
        print("ANSWER")
        print(f"  Literal reading of condition 4 : (ℓ₁, ℓ₂) = {answers['literal']}   ← the ISCP's answer")
        print(f"  Rank-0 reading of condition 4  : (ℓ₁, ℓ₂) = {answers['rank0']}")
        print("  The two differ because condition 4 as written is vacuous; under the only")
        print("  reading that makes it bite, 47 fails (47 ≡ 7 mod 8 is a congruent number).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
