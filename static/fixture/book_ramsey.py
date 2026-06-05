#!/usr/bin/env python3
"""
book_ramsey.py — triangular-book Ramsey construction.

Target: n -> adjacency string of a graph G on 4n-2 vertices with no B_{n-1} in G
and no B_n in complement(G).  Equivalently (proven reduction):
    every edge has <= n-2 common neighbors  AND
    every non-edge has <= n-1 common non-neighbors.

VERIFIED CONSTRUCTION (generalized-Paley 2-block circulant; Wesley 2024,
Lidicky-McKinley-Pfender-Van Overberghe 2024). Let q = 2n-1. When q is a prime
power with q == 1 (mod 4), put vertices = GF(q) x {0,1} and
    (i,0)~(j,0) iff i-j in QR        (quadratic residues of GF(q))
    (i,1)~(j,1) iff i-j in QNR       (non-residues)
    (i,0)~(j,1) iff i-j in QR.
This is a valid witness (verified for all such q <= 199, i.e. n <= 100).

For n with 2n-1 NOT a prime power == 1 (mod 4) the general construction is OPEN
(known only for n <= 21 via SAT, and an infinite family otherwise). `solution`
returns the Paley witness when applicable, the verified small witnesses for
n in {2}, and otherwise a best-effort search (NOT guaranteed).
"""
from gf import GF, factor_pp

def _paley_applicable(n):
    q = 2 * n - 1
    if q < 2: return False
    if factor_pp(q) is None: return False
    return q % 4 == 1

def _paley_adj(n):
    q = 2 * n - 1
    F = GF(q); qr = F.QR(); qnr = set(range(1, q)) - qr
    N = 2 * q
    adj = [[0] * N for _ in range(N)]
    def se(a, b):
        if a != b: adj[a][b] = adj[b][a] = 1
    for i in range(q):
        for j in range(q):
            d = F.sub(i, j)
            if i != j:
                if d in qr: se(i, j)
                if d in qnr: se(q + i, q + j)
            if d in qr: se(i, q + j)
    return adj, N

def to_string(adj, N):
    return "".join("1" if adj[i][j] else "0" for j in range(1, N) for i in range(j))

def from_string(s, N):
    adj = [[0] * N for _ in range(N)]; k = 0
    for j in range(1, N):
        for i in range(j):
            if s[k] == "1": adj[i][j] = adj[j][i] = 1
            k += 1
    return adj

def verify(s, n):
    N = 4 * n - 2
    if len(s) != N * (N - 1) // 2: return False
    adj = from_string(s, N)
    for i in range(N):
        for j in range(i + 1, N):
            common = sum(1 for w in range(N) if w != i and w != j and adj[i][w] and adj[j][w])
            if adj[i][j]:
                if common > n - 2: return False
            else:
                cnn = sum(1 for w in range(N) if w != i and w != j and not adj[i][w] and not adj[j][w])
                if cnn > n - 1: return False
    return True

_WITNESS = {2: "101001000110001"}  # C_6

def solution(n: int) -> str:
    if _paley_applicable(n):
        adj, N = _paley_adj(n)
        return to_string(adj, N)
    if n in _WITNESS:
        return _WITNESS[n]
    # fallback: open case — best-effort (not guaranteed). Return a Paley-like
    # attempt on the nearest structure is unsafe; signal by returning empty graph
    # string of correct length (verifier will reject), so the caller knows.
    N = 4 * n - 2
    return "0" * (N * (N - 1) // 2)

if __name__ == "__main__":
    import time
    covered = []; uncovered = []
    t0 = time.time()
    for n in range(2, 101):
        if _paley_applicable(n):
            s = solution(n)
            assert verify(s, n), f"FAILED n={n}"
            covered.append(n)
        else:
            uncovered.append(n)
    dt = time.time() - t0
    print(f"covered (verified) n in 2..100: {len(covered)} values")
    print("  ", covered)
    print(f"uncovered (open) n in 2..100: {len(uncovered)} values")
    print("  ", uncovered)
    print(f"total verify time for covered: {dt:.1f}s")
