"""
IANDE-faithful palette for the Idea-Lineage Dossier demo.

All values are taken verbatim from the IANDE Brand Guidelines v1.2:
  Core Palette        : Deep Graphite #1A1A1A, Off-White #F5F5F5, Teal #00796B
  Lab "Light Signal"  : #00796B -> #E0F2F1
  Lab "Deep Signal"   : #1A1A1A -> #00796B

Governance rules honoured here (and the consequences):
  - THE PALETTE IS CLOSED. "If it is not Graphite, White, or Teal, it does not
    exist." => No multi-hue categorical set. The 9 operators and 11 node-kinds
    can no longer be separated by colour; they rely on label, position, and
    ordering instead. Greys used below are tints of graphite, not new hues.
  - TEAL IS A SEMANTIC SIGNAL, never decoration ("If everything is highlighted,
    nothing is highlighted"). Teal marks the single most salient thing: the
    dominant operator, the highest-rank evidence, active involvement.
  - GRADIENTS ARE LAB-ONLY, always anchored by teal. A data dossier is an
    innovation / Lab artifact, so the teal-anchored graphite->teal->tint ramp is
    the sanctioned way to encode ORDERED quantities (era, count, strength rank).
  - ACCESSIBILITY FIRST (WCAG AA): teal is never body text; it is used for fills,
    large numerals, and highlights only. Graphite-on-off-white carries all copy.
"""
import matplotlib as mpl
from matplotlib.colors import LinearSegmentedColormap

# ---- Core (closed palette) ----
GRAPHITE = "#1A1A1A"   # primary text / dark grounds / banner
OFF_WHITE = "#F5F5F5"  # primary canvas
TEAL = "#00796B"       # semantic signal ONLY
TEAL_TINT = "#E0F2F1"  # Lab light-signal terminus
WHITE = "#FFFFFF"

# ---- Graphite tints (NOT new hues — lightness steps of graphite toward canvas) ----
INK = GRAPHITE
GREY_DK = "#4A4D52"    # secondary text / strong ink bars
GREY = "#8A8E96"       # tertiary / muted bars
GREY_LT = "#C3C6CC"    # faint bars / scaffolding
HAIRLINE = "#DADCE0"   # rules, gridlines, borders
PANEL = "#FFFFFF"      # cards sit one step brighter than the off-white canvas

# ---- The ONE ordered ramp: teal-anchored, Lab-sanctioned (graphite -> teal -> tint) ----
SEQ = LinearSegmentedColormap.from_list(
    "iande_signal", [(0.0, GRAPHITE), (0.55, TEAL), (1.0, TEAL_TINT)]
)
def seq(t):
    r, g, b, _ = SEQ(max(0.0, min(1.0, t)))
    return "#%02X%02X%02X" % (int(r * 255), int(g * 255), int(b * 255))

def ramp(v01, lo=0.10, hi=0.55):
    """Map a normalised value to the graphite->teal band (avoids the pale end
    so small/low values stay legible on the off-white canvas)."""
    return seq(lo + (hi - lo) * max(0.0, min(1.0, v01)))

SEQ_STOPS = [seq(t) for t in (0.0, 0.18, 0.36, 0.55, 0.78, 1.0)]

# ---- Operator roles under the closed palette ----
# No per-operator hue. Encoding is by ROLE, the IANDE way:
#   primary    -> TEAL  (the active / signature move)
#   secondary  -> GREY_DK ink
#   generative -> hollow (graphite outline, white fill): "a GBO is never primary"
OP_PRIMARY = TEAL
OP_SECONDARY = GREY_DK
OP_GENERATIVE_EDGE = GRAPHITE   # outline only; fill = WHITE

OPERATOR_NAME = {
    "SBO-1": "Frame Inversion", "SBO-2": "Ontology Expansion",
    "SBO-3": "Dimensional Lift", "SBO-4": "Representation Shift",
    "SBO-5": "Invariant Discovery", "SBO-6": "Constraint Relaxation",
    "SBO-7": "Meta-Level Escape", "GBO-1": "Structural Analogy Transfer",
    "GBO-2": "Aesthetic Compression Detection",
}
