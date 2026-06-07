"""
IANDE typography system — proposed.

RATIONALE (grounded in the brand guidelines, which specify a logo and colour
system but NO type system — this fills that gap):

  The colour system is a CLOSED core (graphite/white/teal) with an expressive
  EDGE reserved for the Lab. The type system mirrors that exact structure, so
  "coherence is the strategy" holds across both axes:

    CLOSED CORE  -> IBM Plex superfamily, and nothing else.
        IBM Plex Sans  : display + text (weight + size carry hierarchy)
        IBM Plex Mono  : every figure, code, hex, and identifier (tabular)
      Plex was commissioned as a corporate face built on the relationship
      between people and machines — which maps directly onto IANDE's
      "collective cognition, human + machine." It is a neutral grotesque with
      humanist detail ("simple at distance, rich up close"), and it is SIL OFL,
      so it embeds in commercial work without licensing friction.

    EXPRESSIVE EDGE -> Space Grotesk for display headlines, LAB MATERIALS ONLY,
      exactly as gradients are Lab-only. One expressive face, anchored by the
      Plex core — the typographic parallel to "gradients must be anchored by teal."

  Fonts here are static instances sliced from the official OFL variable fonts.
"""
import os
import matplotlib.font_manager as fm
from matplotlib.font_manager import FontProperties
from fontTools.ttLib import TTFont

FONT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts")
_PATH = {
    "plex_light":  "IBMPlexSans-Light.ttf",
    "plex_reg":    "IBMPlexSans-Regular.ttf",
    "plex_med":    "IBMPlexSans-Medium.ttf",
    "plex_sb":     "IBMPlexSans-SemiBold.ttf",
    "plex_bold":   "IBMPlexSans-Bold.ttf",
    "mono_reg":    "IBMPlexMono-Regular.ttf",
    "mono_med":    "IBMPlexMono-Medium.ttf",
    "grotesk_med": "SpaceGrotesk-Medium.ttf",
    "grotesk_sb":  "SpaceGrotesk-SemiBold.ttf",
    "grotesk_bold":"SpaceGrotesk-Bold.ttf",
}
# Register whatever weights are present. Space Grotesk is the Lab-only expressive
# face; when its files are absent (e.g. a non-Lab artifact like this dossier) we
# simply skip them rather than fail — the Plex core stands on its own.
AVAILABLE: dict[str, bool] = {}
for _role, _f in _PATH.items():
    _p = os.path.join(FONT_DIR, _f)
    if os.path.exists(_p):
        fm.fontManager.addfont(_p)
        AVAILABLE[_role] = True
    else:
        AVAILABLE[_role] = False

def fp(role, size, **kw):
    """Return a sized FontProperties bound to a specific weight file (robust:
    bypasses family/weight matching, which is unreliable for instanced fonts)."""
    return FontProperties(fname=os.path.join(FONT_DIR, _PATH[role]), size=size, **kw)

# ---- Type scale (base 10pt, ~1.25 step), role -> (size, leading) ----
# Each role names the face it should be set in.
SCALE = {
    "display":  dict(size=31, role="plex_bold",  leading=1.04),   # cover (Lab: grotesk)
    "h1":       dict(size=22, role="plex_sb",     leading=1.10),   # page title
    "h2":       dict(size=15, role="plex_sb",     leading=1.20),
    "h3":       dict(size=12, role="plex_med",    leading=1.30),
    "eyebrow":  dict(size=8.5, role="plex_med",   leading=1.0),    # all-caps, tracked
    "lead":     dict(size=12, role="plex_light",  leading=1.45),
    "body":     dict(size=9.8, role="plex_reg",   leading=1.55),
    "caption":  dict(size=8,  role="plex_reg",    leading=1.4),
    "kpi":      dict(size=18, role="mono_med",    leading=1.0),    # tabular figures
    "data":     dict(size=8.3,role="mono_reg",    leading=1.2),    # codes / values
    "micro":    dict(size=7.5,role="mono_reg",    leading=1.2),    # footer
}
def role_fp(role_name, size=None):
    s = SCALE[role_name]
    return fp(s["role"], size or s["size"])

# ---- Letter-spacing for all-caps (matplotlib has no tracking; we place glyphs
#      using real advance widths read from the font, then add a fixed track). ----
class _Metrics:
    def __init__(self, path):
        tt = TTFont(path)
        self.upem = tt["head"].unitsPerEm
        cmap = tt.getBestCmap()
        hmtx = tt["hmtx"]
        glyf = tt.getGlyphSet()
        self.adv = {}
        for cp, gname in cmap.items():
            try:
                self.adv[chr(cp)] = hmtx[gname][0] / self.upem
            except Exception:
                pass
    def width(self, text, size, track):
        w = 0.0
        for ch in text:
            w += (self.adv.get(ch, 0.5) + track) * size
        return w  # in points

_MET = _Metrics(os.path.join(FONT_DIR, _PATH["plex_med"]))

def tracked_caps(fig, x, y, text, size, color, track=0.14, role="plex_med",
                 va="center", figw_in=8.27):
    """Draw tracked all-caps starting at figure-fraction (x, y). track is the
    extra advance per glyph, as a fraction of the font size. Returns end x."""
    pt2frac = 1.0 / (72.0 * figw_in)
    f = fp(role, size)
    cur = x
    for ch in text:
        fig.text(cur, y, ch, fontproperties=f, color=color, va=va, ha="left")
        cur += (_MET.adv.get(ch, 0.5) + track) * size * pt2frac
    return cur
