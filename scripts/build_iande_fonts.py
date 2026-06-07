#!/usr/bin/env python3
"""Build the IANDE type-system font directory (scripts/fonts/) for the dossier.

The IANDE typography (scripts/typography_iande.py) is set in IBM Plex Sans + IBM
Plex Mono. The fonts ship system-wide only as OpenType/CFF (.otf, in texlive),
which reportlab cannot embed — it needs TrueType (glyf) outlines. This script
converts the required Plex weights from .otf to .ttf (cubic → quadratic via
fontTools' cu2qu) and writes them under scripts/fonts/ with the exact filenames
typography_iande.py expects.

Idempotent: skips weights already built. Run once:

    python3 scripts/build_iande_fonts.py
"""
from __future__ import annotations

import sys
from pathlib import Path

from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable

HERE = Path(__file__).resolve().parent
FONT_DIR = HERE / "fonts"
PLEX_SRC = Path("/usr/share/texlive/texmf-dist/fonts/opentype/ibm/plex")

# weight files we need (typography_iande.py filenames -> source .otf stem)
WEIGHTS = [
    "IBMPlexSans-Light", "IBMPlexSans-Regular", "IBMPlexSans-Medium",
    "IBMPlexSans-SemiBold", "IBMPlexSans-Bold",
    "IBMPlexMono-Regular", "IBMPlexMono-Medium",
]
MAX_ERR = 1.0  # quadratic approximation error, in font units (1/1000 em ≈ imperceptible)


def otf_to_ttf(font: TTFont, max_err: float = MAX_ERR) -> None:
    """Convert an in-memory CFF OpenType font to TrueType (glyf) outlines."""
    if font.sfntVersion != "OTTO":
        return  # already TrueType
    glyph_order = font.getGlyphOrder()
    glyph_set = font.getGlyphSet()

    glyphs = {}
    for name in glyph_order:
        tt_pen = TTGlyphPen(glyph_set)
        cu2qu_pen = Cu2QuPen(tt_pen, max_err, reverse_direction=True)
        glyph_set[name].draw(cu2qu_pen)
        glyphs[name] = tt_pen.glyph()

    glyf = newTable("glyf")
    glyf.glyphOrder = glyph_order
    glyf.glyphs = glyphs
    font["glyf"] = glyf
    font["loca"] = newTable("loca")  # populated on compile from glyf

    # maxp must become a TrueType (v1.0) table; numGlyphs is set on compile
    maxp = newTable("maxp")
    maxp.tableVersion = 0x00010000
    maxp.numGlyphs = len(glyph_order)
    for attr in ("maxZones", "maxTwilightPoints", "maxStorage", "maxFunctionDefs",
                 "maxInstructionDefs", "maxStackElements", "maxSizeOfInstructions",
                 "maxComponentElements", "maxComponentDepth"):
        setattr(maxp, attr, 0)
    maxp.maxZones = 1
    # actual point/contour/component maxima
    maxp.maxPoints = maxp.maxContours = 0
    maxp.maxCompositePoints = maxp.maxCompositeContours = 0
    for g in glyphs.values():
        g.recalcBounds(glyf)
        nverts, ncontours = _glyph_extent(g, glyf)
        if g.isComposite():
            maxp.maxComponentElements = max(maxp.maxComponentElements, len(g.components))
            maxp.maxCompositePoints = max(maxp.maxCompositePoints, nverts)
            maxp.maxCompositeContours = max(maxp.maxCompositeContours, ncontours)
            maxp.maxComponentDepth = max(maxp.maxComponentDepth, 1)
        else:
            maxp.maxPoints = max(maxp.maxPoints, nverts)
            maxp.maxContours = max(maxp.maxContours, ncontours)
    font["maxp"] = maxp

    # leave the post table at its existing format (CFF fonts use 3.0 = no glyph
    # names, which is valid for TrueType and all reportlab/matplotlib need)

    for cff in ("CFF ", "VORG"):
        if cff in font:
            del font[cff]
    font.sfntVersion = "\x00\x01\x00\x00"


def _glyph_extent(glyph, glyf) -> tuple[int, int]:
    """(point count, contour count) for a simple glyph; (0,0) for composites/empty."""
    if glyph.isComposite() or not hasattr(glyph, "coordinates"):
        return 0, 0
    return len(glyph.coordinates), len(glyph.endPtsOfContours)


def build() -> int:
    if not PLEX_SRC.is_dir():
        print(f"error: Plex source not found at {PLEX_SRC}", file=sys.stderr)
        return 2
    FONT_DIR.mkdir(parents=True, exist_ok=True)
    built = skipped = 0
    for stem in WEIGHTS:
        dst = FONT_DIR / f"{stem}.ttf"
        src = PLEX_SRC / f"{stem}.otf"
        if dst.exists():
            print(f"  · skip  {dst.name} (exists)", file=sys.stderr)
            skipped += 1
            continue
        if not src.exists():
            print(f"  ! miss  {src.name} not found — skipping", file=sys.stderr)
            continue
        font = TTFont(str(src))
        otf_to_ttf(font)
        font.save(str(dst))
        print(f"  ✓ built {dst.name}", file=sys.stderr)
        built += 1
    print(f"[fonts] {built} built, {skipped} skipped → {FONT_DIR}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(build())
