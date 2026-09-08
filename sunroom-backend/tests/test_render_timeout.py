"""The /render client timeout must outwait the renderer's OWN recovery.

server.js budgets a page load plus a scene wait per attempt, and on a failure it
closes Chrome, relaunches and runs that budget a SECOND time (its browser-died
retry). If the Python client hangs up first, that retry is dead code: we abandon
the connection at the moment it was about to answer, leave an orphaned page
rendering into a dead socket, and Celery retries the WHOLE task against a
renderer still busy with the work we walked away from.

The two numbers live in different languages, so nothing else can catch them
drifting apart. STRUCTURAL, like tests/test_visible_walls.js in sunroom-3d:
this reads both files as text.
"""

import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_JS = os.path.join(ROOT, "sunroom-3d", "server.js")
TASKS_PY = os.path.join(ROOT, "app", "tasks.py")


def read(path):
    with open(path, encoding="utf8") as f:
        return f.read()


def main():
    server = read(SERVER_JS)
    tasks = read(TASKS_PY)

    # The renderer's per-attempt budget: page.goto + the scene wait.
    goto = int(re.search(r"page\.goto\([^)]*timeout:\s*(\d+)", server, re.S).group(1))
    scene = int(
        re.search(r"waitForFunction\(.*?timeout:\s*(\d+)", server, re.S).group(1)
    )
    per_attempt_s = (goto + scene) / 1000.0

    # It runs that budget twice: the relaunch-and-retry-once in the /render route.
    assert "relaunching browser and retrying" in server, (
        "server.js no longer retries a dead browser -- if that is deliberate, "
        "this test's x2 assumption is stale"
    )
    worst_s = per_attempt_s * 2

    client = int(re.search(r"^RENDER_TIMEOUT\s*=\s*(\d+)", tasks, re.M).group(1))

    assert client > worst_s, (
        f"RENDER_TIMEOUT={client}s does not outwait the renderer's own worst "
        f"case ({worst_s:.0f}s = 2 x ({goto}ms goto + {scene}ms scene)). "
        f"Raise RENDER_TIMEOUT in app/tasks.py, or lower the puppeteer "
        f"timeouts in sunroom-3d/server.js."
    )

    # One definition, three callers -- the drift this constant exists to stop.
    literals = re.findall(r"httpx\.Client\(timeout=(\d+)\)[^\n]*", tasks)
    calls = re.findall(r"httpx\.Client\(timeout=RENDER_TIMEOUT\)", tasks)
    assert len(calls) == 3, f"expected 3 /render callers on RENDER_TIMEOUT, found {len(calls)}"
    for block in re.finditer(
        r"httpx\.Client\(timeout=(\d+)\)(.{0,400})", tasks, re.S
    ):
        assert "/render" not in block.group(2).split("httpx.Client")[0], (
            f"a /render call still uses a hardcoded timeout={block.group(1)} "
            f"instead of RENDER_TIMEOUT"
        )

    print(f"OK  renderer worst case {worst_s:.0f}s < RENDER_TIMEOUT {client}s, "
          f"{len(calls)} callers, {len(literals)} unrelated literal timeouts")


if __name__ == "__main__":
    main()
