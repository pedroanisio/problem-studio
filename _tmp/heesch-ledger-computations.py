#!/usr/bin/env python3
"""Exact finite computations used to audit and enrich the Heesch polyform ledger.

The script intentionally does *not* compute a Heesch number.  It checks finite
combinatorial claims that constrain the research programme:

* published 10/11-hex histogram arithmetic;
* the number of 3-colour six-side markings modulo D6;
* exact cell capacity of the heesch-sat polyiamond coordinate box under
  span_x + span_y <= 29;
* regular polyiamond-hexagon and straight hexapillar spans;
* admissible single-cell boundary edits of the only H=5 hexapillar macrobase
  that fits the stated span bound;
* conservative pose-universe size for monolithic shape-variable SAT;
* elementary perimeter upper bounds;
* a small abstract boundary-code filter.

All geometry uses the coordinate conventions in isohedral/heesch-sat's
IamondGrid implementation.  Results are JSON-serialisable and deterministic.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter, deque
from dataclasses import dataclass
from itertools import product
from pathlib import Path
from typing import Iterable, Iterator, Sequence

Point = tuple[int, int]
Word = tuple[int, ...]

# Current heesch-sat IamondGrid orientation matrices, represented as
# x' = a*x + b*y + c; y' = d*x + e*y + f.
IAMOND_ORIENTATIONS: tuple[tuple[int, int, int, int, int, int], ...] = (
    (1, 0, 0, 0, 1, 0),
    (-1, -1, 0, 1, 0, 0),
    (0, 1, 0, -1, -1, 0),
    (1, 0, 0, -1, -1, 0),
    (0, 1, 0, 1, 0, 0),
    (-1, -1, 0, 0, 1, 0),
    (0, -1, 1, -1, 0, 1),
    (-1, 0, 1, 1, 1, 1),
    (1, 1, 1, 0, -1, 1),
    (1, 1, 1, -1, 0, 1),
    (-1, 0, 1, 0, -1, 1),
    (0, -1, 1, 1, 1, 1),
)


def legal_iamond(point: Point) -> bool:
    """Return whether point is a legal heesch-sat polyiamond cell coordinate."""
    x, y = point
    rx, ry = x % 3, y % 3
    return (rx == 0 and ry == 0) or (rx == 1 and ry == 1)


def edge_neighbours_iamond(point: Point) -> tuple[Point, Point, Point]:
    """Return the three cells sharing a full edge with a polyiamond cell."""
    x, y = point
    vectors = ((1, 1), (-2, 1), (1, -2)) if x % 3 == 0 else (
        (-1, -1),
        (2, -1),
        (-1, 2),
    )
    return tuple((x + dx, y + dy) for dx, dy in vectors)  # type: ignore[return-value]


def apply_orientation(point: Point, matrix: tuple[int, int, int, int, int, int]) -> Point:
    x, y = point
    a, b, c, d, e, f = matrix
    return (a * x + b * y + c, d * x + e * y + f)


def normalize(shape: Iterable[Point]) -> frozenset[Point]:
    pts = list(shape)
    if not pts:
        return frozenset()
    min_x = min(x for x, _ in pts)
    min_y = min(y for _, y in pts)
    return frozenset((x - min_x, y - min_y) for x, y in pts)


def oriented(shape: Iterable[Point], matrix: tuple[int, int, int, int, int, int]) -> frozenset[Point]:
    return normalize(apply_orientation(p, matrix) for p in shape)


def spans(shape: Iterable[Point]) -> tuple[int, int, int]:
    pts = list(shape)
    if not pts:
        return (0, 0, 0)
    dx = max(x for x, _ in pts) - min(x for x, _ in pts)
    dy = max(y for _, y in pts) - min(y for _, y in pts)
    return (dx, dy, dx + dy)


def minimum_oriented_spans(shape: Iterable[Point]) -> tuple[int, int, int]:
    vals = [spans(oriented(shape, m)) for m in IAMOND_ORIENTATIONS]
    return min(vals, key=lambda t: (t[2], max(t[0], t[1]), t[0], t[1]))


def is_edge_connected(shape: set[Point] | frozenset[Point]) -> bool:
    if not shape:
        return False
    start = next(iter(shape))
    seen = {start}
    queue: deque[Point] = deque([start])
    while queue:
        cur = queue.popleft()
        for nxt in edge_neighbours_iamond(cur):
            if nxt in shape and nxt not in seen:
                seen.add(nxt)
                queue.append(nxt)
    return len(seen) == len(shape)


def is_hole_free_iamond(shape: set[Point] | frozenset[Point]) -> bool:
    """Test complement connectivity in a safely expanded legal-cell window."""
    if not shape:
        return False
    xs = [x for x, _ in shape]
    ys = [y for _, y in shape]
    margin = 6
    min_x, max_x = min(xs) - margin, max(xs) + margin
    min_y, max_y = min(ys) - margin, max(ys) + margin
    universe = {
        (x, y)
        for x in range(min_x, max_x + 1)
        for y in range(min_y, max_y + 1)
        if legal_iamond((x, y)) and (x, y) not in shape
    }
    if not universe:
        return True
    exterior_start = min(universe)
    seen = {exterior_start}
    queue: deque[Point] = deque([exterior_start])
    while queue:
        cur = queue.popleft()
        for nxt in edge_neighbours_iamond(cur):
            if nxt in universe and nxt not in seen:
                seen.add(nxt)
                queue.append(nxt)
    # Any unseen complement component is enclosed by the shape.
    return len(seen) == len(universe)


def regular_iamond_hexagon(side: int, centre: Point = (-1, 2)) -> frozenset[Point]:
    """Build a regular hexagon made from 6*side^2 legal triangular cells."""
    if side < 1:
        raise ValueError("side must be >= 1")
    cx, cy = centre
    radius = 3 * side - 1
    pts: set[Point] = set()
    for x in range(cx - radius, cx + radius + 1):
        for y in range(cy - radius, cy + radius + 1):
            if not legal_iamond((x, y)):
                continue
            if max(abs(x - cx), abs(y - cy), abs((x + y) - (cx + cy))) <= radius:
                pts.add((x, y))
    expected = 6 * side * side
    if len(pts) != expected:
        raise AssertionError(f"regular hex side={side}: got {len(pts)}, expected {expected}")
    if not is_edge_connected(pts) or not is_hole_free_iamond(pts):
        raise AssertionError("regular hexagon failed topology self-check")
    return frozenset(pts)


def straight_hexapillar(count: int, side: int) -> frozenset[Point]:
    """Fuse count regular polyiamond hexagons in a straight edge-sharing row."""
    if count < 1:
        raise ValueError("count must be >= 1")
    # Centres of adjacent side-m hexagons differ by this vector.
    step = (6 * side, -3 * side)
    shape: set[Point] = set()
    for index in range(count):
        centre = (-1 + index * step[0], 2 + index * step[1])
        shape.update(regular_iamond_hexagon(side, centre))
    expected = 6 * side * side * count
    if len(shape) != expected:
        raise AssertionError(f"pillar n={count}, m={side}: got {len(shape)}, expected {expected}")
    if not is_edge_connected(shape) or not is_hole_free_iamond(shape):
        raise AssertionError("hexapillar failed topology self-check")
    return frozenset(shape)


def outside_edge_sites(shape: frozenset[Point]) -> frozenset[Point]:
    return frozenset(
        neighbour
        for cell in shape
        for neighbour in edge_neighbours_iamond(cell)
        if neighbour not in shape
    )


def removable_boundary_cells(shape: frozenset[Point]) -> frozenset[Point]:
    return frozenset(
        cell
        for cell in shape
        if any(neighbour not in shape for neighbour in edge_neighbours_iamond(cell))
    )


def box_capacity_iamond(span_limit: int = 29) -> dict[str, object]:
    records: list[dict[str, int]] = []
    best = -1
    for dx in range(span_limit + 1):
        for dy in range(span_limit + 1 - dx):
            for phase_x in range(3):
                for phase_y in range(3):
                    count = 0
                    for x in range(phase_x, phase_x + dx + 1):
                        for y in range(phase_y, phase_y + dy + 1):
                            if legal_iamond((x, y)):
                                count += 1
                    if count > best:
                        best = count
                        records = [
                            {
                                "span_x": dx,
                                "span_y": dy,
                                "phase_x": phase_x,
                                "phase_y": phase_y,
                                "legal_cells": count,
                            }
                        ]
                    elif count == best:
                        records.append(
                            {
                                "span_x": dx,
                                "span_y": dy,
                                "phase_x": phase_x,
                                "phase_y": phase_y,
                                "legal_cells": count,
                            }
                        )
    # Deduplicate equivalent entries produced by phases whose endpoints shift
    # but whose residue counts are identical. Keep exact maximisers.
    records.sort(key=lambda r: (r["span_x"], r["span_y"], r["phase_x"], r["phase_y"]))
    witness_record = records[0]
    wx, wy = witness_record["phase_x"], witness_record["phase_y"]
    dx, dy = witness_record["span_x"], witness_record["span_y"]
    witness = frozenset(
        (x, y)
        for x in range(wx, wx + dx + 1)
        for y in range(wy, wy + dy + 1)
        if legal_iamond((x, y))
    )
    if len(witness) != best:
        raise AssertionError("capacity witness has wrong cardinality")
    return {
        "span_limit": span_limit,
        "maximum_legal_cells": best,
        "maximisers": records,
        "witness": {
            "cells": sorted(witness),
            "cell_count": len(witness),
            "spans": spans(witness),
            "edge_connected": is_edge_connected(witness),
            "hole_free": is_hole_free_iamond(witness),
            "heesch_sat_shape_line": "I " + " ".join(f"{x} {y}" for x, y in sorted(witness)),
            "warning": "Capacity certificate only; this is not claimed to be a non-tiler or a Heesch candidate.",
        },
    }



def dense_grid_box_capacity(span_limit: int = 29) -> dict[str, object]:
    """Exact maximum number of integer coordinate slots for O/H boxes."""
    best = -1
    maximisers: list[dict[str, int]] = []
    for dx in range(span_limit + 1):
        for dy in range(span_limit + 1 - dx):
            slots = (dx + 1) * (dy + 1)
            row = {"span_x": dx, "span_y": dy, "coordinate_slots": slots}
            if slots > best:
                best = slots
                maximisers = [row]
            elif slots == best:
                maximisers.append(row)
    return {
        "span_limit": span_limit,
        "maximum_coordinate_slots": best,
        "maximisers": maximisers,
        "effective_occupied_cell_cap_with_problem_limit": min(best, 200),
    }

def d6_marking_orbits(alphabet_size: int = 3, length: int = 6) -> dict[str, object]:
    if length != 6:
        raise ValueError("This audit is intentionally specialised to six sides")

    def images(word: Word) -> set[Word]:
        rotations = {word[k:] + word[:k] for k in range(length)}
        reflected = tuple(reversed(word))
        rotations.update(reflected[k:] + reflected[:k] for k in range(length))
        return rotations

    unseen = set(product(range(alphabet_size), repeat=length))
    orbit_sizes: Counter[int] = Counter()
    representatives: list[Word] = []
    while unseen:
        rep = min(unseen)
        orbit = images(rep)
        orbit_sizes[len(orbit)] += 1
        representatives.append(rep)
        unseen.difference_update(orbit)
    return {
        "alphabet_size": alphabet_size,
        "length": length,
        "raw_markings": alphabet_size**length,
        "dihedral_orbits": len(representatives),
        "orbit_size_distribution": {str(k): orbit_sizes[k] for k in sorted(orbit_sizes)},
        "burnside_check": {
            "rotation_fixed_counts": [729, 3, 9, 27, 9, 3],
            "reflection_fixed_counts": [81, 27, 81, 27, 81, 27],
            "sum_fixed": 1104,
            "group_order": 12,
            "quotient": 92,
        },
    }


def audit_histograms() -> dict[str, object]:
    ledger_hc10 = [8248, 10234, 265, 13]
    published_hc10 = [8248, 10234, 265, 13]
    published_hh10 = [4332, 13766, 632, 29, 1]

    total_free_11 = 141_229
    ledger_hc11 = [67_677, 47_992, 809, 17, 1]
    ledger_isohedral_11 = 24_308
    ledger_claimed_completed_11 = 140_804
    ledger_claimed_hard_11 = 526
    published_hc11 = [67_644, 47_940, 817, 37, 1]
    published_nontilers_11 = 116_439

    listed_completed = sum(ledger_hc11) + ledger_isohedral_11
    actual_unresolved = total_free_11 - listed_completed
    delta = [a - b for a, b in zip(ledger_hc11, published_hc11)]

    return {
        "ten_hex": {
            "ledger_hc": ledger_hc10,
            "published_hc": published_hc10,
            "hc_exact_match": ledger_hc10 == published_hc10,
            "published_hh": published_hh10,
            "hh_equals_hc_for_every_shape": False,
            "published_hh_minus_hc_vector_lengths_differ": len(published_hh10) != len(published_hc10),
        },
        "eleven_hex": {
            "total_free_hole_free": total_free_11,
            "ledger_hc": ledger_hc11,
            "ledger_isohedral": ledger_isohedral_11,
            "ledger_listed_completed": listed_completed,
            "ledger_claimed_completed": ledger_claimed_completed_11,
            "listed_completed_matches_claim": listed_completed == ledger_claimed_completed_11,
            "ledger_claimed_hard": ledger_claimed_hard_11,
            "actual_unresolved_from_listed_categories": actual_unresolved,
            "hard_count_arithmetic_error": ledger_claimed_hard_11 - actual_unresolved,
            "published_hc": published_hc11,
            "published_nontilers": published_nontilers_11,
            "ledger_finite_classifications": sum(ledger_hc11),
            "finite_classification_excess_vs_published": sum(ledger_hc11) - published_nontilers_11,
            "hc_bin_delta_ledger_minus_published": delta,
            "independent_reproduction_claim_supported": False,
        },
    }


def pose_universe(span_limit: int = 29, neighbour_offset: int = 2, max_level: int = 7) -> dict[str, object]:
    # Conservative axis bound: a contacting placement can shift by at most
    # tile coordinate span plus the largest edge-neighbour coordinate offset.
    d = span_limit + neighbour_offset
    levels: list[dict[str, int]] = []
    for level in range(1, max_level + 1):
        side = 2 * d * level + 1
        poses = 12 * side * side
        levels.append(
            {
                "level": level,
                "coordinate_radius": d * level,
                "translations_per_orientation": side * side,
                "orientations": 12,
                "pose_upper_bound": poses,
            }
        )
    total = 1 + sum(row["pose_upper_bound"] for row in levels)
    return {
        "span_limit": span_limit,
        "neighbour_offset": neighbour_offset,
        "translation_axis_bound_D": d,
        "levels": levels,
        "sum_through_level_including_centre": total,
        "shape_pose_couplings_if_60_cells": total * 60,
        "shape_pose_couplings_if_200_cells": total * 200,
        "interpretation": "Conservative rectangular upper bound, not the number of placements that a contact-aware encoding must actually instantiate.",
    }


def perimeter_bounds() -> dict[str, object]:
    return {
        "identity": "P = q*n - 2*e, and connectedness gives e >= n-1, hence P <= (q-2)*n + 2",
        "polyomino": {"q": 4, "n_cap": 200, "perimeter_cap": 402},
        "polyhex": {"q": 6, "n_cap": 200, "perimeter_cap": 802},
        "polyiamond": {"q": 3, "n_cap_from_span": 60, "perimeter_cap": 62},
        "caveat": "Mann/Epstein imbalance d is a conserved marked-edge charge. It is not defined for arbitrary unmarked geometry, so P/d is not an objective until a geometric keying scheme induces such a charge.",
    }


def boundary_code_filter(min_length: int = 3, max_length: int = 8) -> dict[str, object]:
    """Count net-charge +1 ternary words with no repeated directed bigram."""
    counts: dict[str, int] = {}
    valid_by_length: dict[int, list[tuple[Word, frozenset[tuple[int, int]]]]] = {}
    for length in range(min_length, max_length + 1):
        valid: list[tuple[Word, frozenset[tuple[int, int]]]] = []
        for word in product((-1, 0, 1), repeat=length):
            if sum(word) != 1:
                continue
            bigrams = frozenset((word[i], word[i + 1]) for i in range(length - 1))
            if len(bigrams) == length - 1:
                valid.append((word, bigrams))
        counts[str(length)] = len(valid)
        valid_by_length[length] = valid

    target = valid_by_length[4]
    best: list[Word] = []

    def search(start: int, chosen: list[Word], used: frozenset[tuple[int, int]]) -> None:
        nonlocal best
        if len(chosen) > len(best):
            best = chosen.copy()
        for index in range(start, len(target)):
            word, bigrams = target[index]
            if used.isdisjoint(bigrams):
                search(index + 1, chosen + [word], used | bigrams)

    search(0, [], frozenset())
    return {
        "alphabet": [-1, 0, 1],
        "net_charge": 1,
        "filter": "all contiguous directed bigrams inside a word are distinct",
        "candidate_counts_by_length": counts,
        "length_4_max_pairwise_disjoint_bigram_pack": len(best),
        "example_pack": [list(word) for word in best],
        "warning": "Abstract 1-D screening heuristic only; it neither proves 2-D geometric keying nor any Heesch number.",
    }


def hexagon_and_pillar_results() -> dict[str, object]:
    hexagons: list[dict[str, object]] = []
    for side in range(1, 5):
        shape = regular_iamond_hexagon(side)
        hexagons.append(
            {
                "side": side,
                "cells": len(shape),
                "minimum_oriented_spans": minimum_oriented_spans(shape),
                "formula_cells": 6 * side * side,
                "formula_span_sum": 12 * side - 4,
            }
        )

    pillars: list[dict[str, object]] = []
    for side in (1, 2):
        for count in range(1, 6 if side == 1 else 5):
            shape = straight_hexapillar(count, side)
            min_spans = minimum_oriented_spans(shape)
            pillars.append(
                {
                    "hexagons": count,
                    "refinement_side": side,
                    "cells": len(shape),
                    "minimum_oriented_spans": min_spans,
                    "formula_span_sum": 6 * side * (count + 1) - 4,
                    "admissible_span_le_29": min_spans[2] <= 29,
                }
            )

    base = straight_hexapillar(4, 1)
    # Pick the orientation that yields the lexicographically best span tuple.
    variants = [(spans(oriented(base, m)), oriented(base, m)) for m in IAMOND_ORIENTATIONS]
    best_spans, best_shape = min(variants, key=lambda item: (item[0][2], max(item[0][0], item[0][1]), item[0][0], item[0][1]))
    adds = outside_edge_sites(best_shape)
    removes = removable_boundary_cells(best_shape)

    valid_adds = []
    for site in sorted(adds):
        edited = frozenset(set(best_shape) | {site})
        if is_edge_connected(edited) and is_hole_free_iamond(edited) and spans(edited)[2] <= 29:
            valid_adds.append(site)
    valid_removes = []
    for site in sorted(removes):
        edited = frozenset(set(best_shape) - {site})
        if is_edge_connected(edited) and is_hole_free_iamond(edited) and spans(edited)[2] <= 29:
            valid_removes.append(site)

    return {
        "regular_hexagons": hexagons,
        "straight_hexapillars": pillars,
        "derived_formulas": {
            "regular_hex_cells": "6*m^2",
            "regular_hex_min_span_sum": "12*m - 4",
            "straight_n_hexapillar_cells": "6*m^2*n",
            "straight_n_hexapillar_min_span_sum": "6*m*(n+1) - 4",
        },
        "only_mann_h5_family_macrobase_fitting_span": {
            "hexagons": 4,
            "refinement_side": 1,
            "cells": len(best_shape),
            "best_spans": best_spans,
            "outside_edge_sites": len(adds),
            "removable_boundary_cells": len(removes),
            "single_add_edits_preserving_connected_hole_free_span": len(valid_adds),
            "single_remove_edits_preserving_connected_hole_free_span": len(valid_removes),
            "valid_add_sites": valid_adds,
            "valid_remove_sites": valid_removes,
            "base_shape_line": "I " + " ".join(f"{x} {y}" for x, y in sorted(best_shape)),
            "warning": "This is a macrobase for a proposed keying search, not a verified H=5 unmarked tile.",
        },
    }


def run_all() -> dict[str, object]:
    capacity = box_capacity_iamond(29)
    if capacity["maximum_legal_cells"] != 60:
        raise AssertionError("unexpected polyiamond capacity")
    if not capacity["witness"]["edge_connected"] or not capacity["witness"]["hole_free"]:  # type: ignore[index]
        raise AssertionError("capacity witness topology failed")

    orbit = d6_marking_orbits()
    if orbit["dihedral_orbits"] != 92:
        raise AssertionError("unexpected D6 orbit count")

    hp = hexagon_and_pillar_results()
    base = hp["only_mann_h5_family_macrobase_fitting_span"]  # type: ignore[index]
    if base["outside_edge_sites"] != 18 or base["removable_boundary_cells"] != 18:  # type: ignore[index]
        raise AssertionError("unexpected four-hexapillar boundary-site count")

    return {
        "schema": "heesch-ledger-computation-results/1",
        "scope_note": "Exact finite audits and geometry bounds; no Heesch-number candidate was classified by this script.",
        "histogram_audit": audit_histograms(),
        "dense_O_H_box_capacity": dense_grid_box_capacity(29),
        "six_side_marking_orbits": orbit,
        "polyiamond_box_capacity": capacity,
        "polyiamond_hexagons_and_hexapillars": hp,
        "perimeter_bounds": perimeter_bounds(),
        "sat_pose_universe": pose_universe(),
        "abstract_boundary_code_filter": boundary_code_filter(),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Write JSON results to this path; otherwise print to stdout.",
    )
    args = parser.parse_args()
    result = run_all()
    text = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
    if args.output is None:
        print(text, end="")
    else:
        args.output.write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
