"""The background re-lock is a SWITCH, and both of its live sites obey it.

Step 8 composites the AI output over the ORIGINAL photo through structure u
shadow. It is also what makes a deck tear-out impossible to show: gpt-image-2
removes the deck cleanly and this step pastes the photograph's deck back over
it, because the deck is outside the structure mask (confirmed against the raw
`gptout-` output, 2026-09-21).

STRUCTURAL, deliberately. Driving `generate_sunroom` needs Replicate, Supabase,
the renderer and a real capture; driving `refine_render` needs a stored render.
Neither is free, and what can actually go wrong here is not arithmetic -- it is
ONE of the two call sites not being gated, which leaves the flag telling the
truth on a generate and lying on a touch-up. That is a question about the source.

Run: ./venv/Scripts/python.exe tests/test_background_relock.py
"""
import io
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))  # import app.tasks, like every other test
SRC = io.open(os.path.join(HERE, "..", "app", "tasks.py"), encoding="utf8").read()

# -- the value parses to the right pair of booleans -------------------------
# The real risk in a three-way switch is not the parsing, it is which way an
# UNRECOGNISED value falls. A typo in the Railway dashboard must degrade to
# re-locking both paths: the other direction silently ships the model's whole
# re-render of a customer's house, and nothing on screen would say so.
import importlib

CASES = [
    (None,        (True,  True),  "unset is the shipped behaviour"),
    ("all",       (True,  True),  None),
    ("generate",  (True,  False), "production: first render locked, touch-ups free"),
    ("none",      (False, False), None),
    ("true",      (True,  True),  "legacy boolean"),
    ("false",     (False, False), "legacy boolean, the value Railway already held"),
    ("GENERATE ", (True,  False), "case and whitespace"),
    ("genrate",   (True,  True),  "A TYPO MUST NOT DISABLE A PROTECTION"),
]

for val, want, why in CASES:
    os.environ.pop("BACKGROUND_RELOCK", None)
    if val is not None:
        os.environ["BACKGROUND_RELOCK"] = val
    for mod in [k for k in list(sys.modules) if k.startswith("app.")]:
        del sys.modules[mod]
    tasks = importlib.import_module("app.tasks")
    got = (tasks.RELOCK_GENERATE, tasks.RELOCK_REFINE)
    assert got == want, (
        f"BACKGROUND_RELOCK={val!r}: expected generate/refine {want}, got {got}"
        + (f" -- {why}" if why else "")
    )

os.environ.pop("BACKGROUND_RELOCK", None)

# -- EVERY composite-against-the-photo site is behind it --------------------
# The re-lock is "composite something over photo_bytes". Find each call and
# require the flag somewhere in the branch guarding it. A site that is off by
# default in production (REGIONAL_GLASS, FLUX_POLISH) is exempt BY NAME, so
# turning one of those on cannot silently reintroduce an ungated re-lock
# without this test having to be edited on purpose.
EXEMPT = ("REGIONAL_GLASS", "FLUX_POLISH")

def guarding_block(idx):
    """The chain of enclosing statements -- the real if/elif guarding the call.

    Walk UP from the call's line taking every line with strictly smaller
    indentation, which is exactly its `if`/`elif`/`try`/`def` chain and nothing
    else. A flat lookback window is what got this wrong first: the REGIONAL_GLASS
    branch is a SIBLING of the live one inside render_one(), so a window wide
    enough to reach the enclosing `def` swept the sibling's flag in and exempted
    the live site.
    """
    lines = SRC[:idx].splitlines()
    indent = len(lines[-1]) - len(lines[-1].lstrip())
    chain = []
    for ln in reversed(lines):
        if not ln.strip():
            continue
        ind = len(ln) - len(ln.lstrip())
        if ind < indent:
            chain.append(ln)
            indent = ind
            if ln.lstrip().startswith("def "):
                break
    return chr(10).join(chain)


sites = [m.start() for m in re.finditer(r"composite_(?:bytes_)?masked\(", SRC)]
assert len(sites) >= 2, f"expected at least the two re-lock sites, found {len(sites)}"

live = []
for i in sites:
    call = SRC[i : SRC.index(")", i) + 1]
    # Only the calls whose BASE is the original photo are the background
    # re-lock. The others assemble the render against itself.
    window = SRC[i : i + 240]
    if "photo_bytes" not in window:
        continue
    block = guarding_block(i)
    if any(flag in block for flag in EXEMPT):
        continue
    live.append((i, window.splitlines()[0].strip()))
    assert "RELOCK_GENERATE" in block or "RELOCK_REFINE" in block, (
        "a background re-lock runs without checking BACKGROUND_RELOCK:\n  "
        + window.splitlines()[0].strip()
    )

assert len(live) >= 2, (
    f"expected the generate and refine re-locks to both be live, found {len(live)}: "
    f"{[s for _, s in live]}"
)

# -- and the two named paths are each one of them --------------------------
# Named explicitly so DELETING a call site fails here too. A re-lock that
# quietly stops running is the same bug as one that ignores the flag.
def body(name):
    start = SRC.index(f"def {name}(")
    nxt = SRC.find("\ndef ", start + 1)
    return SRC[start : nxt if nxt != -1 else len(SRC)]

# Named per path, so swapping the two gates -- which would re-lock touch-ups
# and free the first render, the exact inverse of what production wants --
# fails here.
for fn, flag in (("refine_render", "RELOCK_REFINE"),
                 ("generate_sunroom", "RELOCK_GENERATE")):
    b = body(fn)
    assert "photo_bytes" in b and flag in b, (
        f"{fn}() no longer has a re-lock gated on {flag}"
    )

print(
    f"BACKGROUND_RELOCK: {len(CASES)} values parse correctly (a typo re-locks "
    f"BOTH), and all {len(live)} live sites are gated on their own flag"
)
