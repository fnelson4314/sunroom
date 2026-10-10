"""A deployed API refuses to run without auth, and hides its docs.

    ./venv/Scripts/python.exe tests/test_deploy_guard.py

Each case imports app.main in a FRESH interpreter, because both rules are
decided at import time from the environment and a module only imports once.
"""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PROBE = """
from fastapi.testclient import TestClient
import app.main
c = TestClient(app.main.app)
print("STATUS", c.get("/docs").status_code, c.get("/openapi.json").status_code, c.get("/").status_code)
"""


def run(**env):
    e = {k: v for k, v in os.environ.items() if not k.startswith("RAILWAY_")}
    e.setdefault("SUPABASE_URL", "https://ci.invalid")
    e.update(env)
    return subprocess.run([sys.executable, "-c", PROBE], cwd=ROOT, env=e,
                          capture_output=True, text=True)


# Deployed with auth off: must not start at all.
r = run(RAILWAY_ENVIRONMENT_ID="x", AUTH_ENABLED="false")
assert r.returncode != 0 and "Refusing to start" in r.stderr, (
    "a deployed API started with auth off:\n" + r.stdout + r.stderr)

# Deployed with auth on: runs, docs and schema are gone, health still answers.
r = run(RAILWAY_ENVIRONMENT_ID="x", AUTH_ENABLED="true")
assert "STATUS 404 404 200" in r.stdout, r.stdout + r.stderr

# Local, auth off: unchanged -- starts, docs still there for development.
r = run(AUTH_ENABLED="false")
assert "STATUS 200 200 200" in r.stdout, r.stdout + r.stderr

print("deploy guard: deployed+no auth refuses to start, deployed hides docs, local unchanged")
