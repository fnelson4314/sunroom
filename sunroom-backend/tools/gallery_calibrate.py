"""Calibration for the example-photo labels. Free, local, no network.

    ./venv/Scripts/python.exe tools/gallery_calibrate.py page
        -> writes C:/Users/fnels/sunroom-gallery/calibrate.html. Open it, fix any
           wrong tag (the agent's answer is pre-selected), tick "Checked" on each
           photo, then press Download results.
    ./venv/Scripts/python.exe tools/gallery_calibrate.py score <results.json>
        -> per-tag accuracy of the agent against the corrected answers.

The page shows the agent's answers, so it measures "how often the reviewer had
to change one". That is softer than a blind test (a reviewer tends to accept a
default), and is the accepted trade for a review that takes 20 minutes, not 60.
"""
import json
import sys
from pathlib import Path

GAL = Path("C:/Users/fnels/sunroom-gallery")
RUBRIC = json.loads((Path(__file__).parent / "gallery_rubric.json").read_text(encoding="utf-8"))
TAGS = RUBRIC["tags"]


def apply_folder(r: dict, hint) -> dict:
    """The folder a photo was FILED in beats what can be seen in it.

    Measured on the calibration sample: blind, the agents called only 6 of 15
    UE-folder photos under_existing, because a finished room under a gable porch
    roof looks exactly like a gable build. What they saw is still real, it is
    the EXISTING roof's shape, so it moves to existing_roof_shape rather than
    being thrown away.
    """
    r = dict(r)
    if hint in ("studio", "gable", "roof_only", "under_existing"):
        if hint == "under_existing":
            seen = r.get("roof_style")
            r["existing_roof_shape"] = seen if seen in ("studio", "gable") else r.get("existing_roof_shape", "unknown")
        else:
            r["existing_roof_shape"] = "none"
        r["roof_style"] = hint
        if hint == "roof_only":
            r["room_type"] = "none"
    elif hint == "screen":
        r["room_type"] = "screen"
    elif hint == "interior":
        r["view"] = "interior"
    if r.get("roof_style") not in ("under_existing", "unknown"):
        r["existing_roof_shape"] = "none"
    r.setdefault("existing_roof_shape", "unknown")
    return r


def hints() -> dict:
    out = {}
    for line in (GAL / "manifest.jsonl").read_text(encoding="utf-8").splitlines():
        m = json.loads(line)
        out.setdefault(m["id"], m["hint"])
    return out


def agent_labels() -> dict:
    out = _raw_agent_labels()
    h = hints()
    return {i: apply_folder(r, h.get(i)) for i, r in out.items()}


def _raw_agent_labels() -> dict:
    out = {}
    for f in sorted((GAL / "labels").glob("calib_*.jsonl")):
        for line in f.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                out[r["id"]] = r
    # Single-tag relabels (a definition changed after the first pass) win.
    patch = GAL / "labels" / "second_story.jsonl"
    if patch.exists():
        for line in patch.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                out.setdefault(r["id"], {}).update(r)
    return out


PAGE = r"""<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Photo Tag Check</title><style>
:root{--bg:#f6f5f2;--card:#fff;--ink:#1b232e;--mute:#6b7280;--line:#e5e2dc;--on:#1f4e79;--chg:#b45309}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#15181c;--card:#1e2228;--ink:#e8e6e1;--mute:#9aa1ab;--line:#2c3138;--on:#5b9bd5;--chg:#f59e0b}}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
header{position:sticky;top:0;background:var(--card);border-bottom:1px solid var(--line);padding:10px 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;z-index:2}
header b{font-size:17px}.grow{flex:1}button{font:inherit;cursor:pointer}
.main{max-width:1100px;margin:0 auto;padding:16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;margin:0 0 18px;overflow:hidden}
.card.done{opacity:.6}.card img{width:100%;max-height:70vh;object-fit:contain;background:#000;display:block}
.tags{padding:12px 14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px 16px}
.t{font-size:13px}.t .k{color:var(--mute);margin-bottom:3px}.t.changed .k{color:var(--chg);font-weight:600}
.opts{display:flex;flex-wrap:wrap;gap:4px}
.opts button{border:1px solid var(--line);background:transparent;color:var(--ink);border-radius:999px;padding:3px 10px;font-size:13px}
.opts button.on{background:var(--on);border-color:var(--on);color:#fff}
.foot{display:flex;gap:10px;align-items:center;padding:10px 14px;border-top:1px solid var(--line)}
.foot label{display:flex;gap:6px;align-items:center;font-weight:600}.note{color:var(--mute);font-size:13px}
.btn{border:1px solid var(--on);background:var(--on);color:#fff;border-radius:8px;padding:7px 14px}
</style></head><body>
<header><b>Photo tag check</b><span id="prog" class="note"></span><span class="grow"></span>
<span class="note">Fix any wrong tag, then tick Checked. Saved as you go.</span>
<button class="btn" id="dl">Download results</button></header>
<div class="main" id="list"></div>
<script>
const TAGS=__TAGS__, AGENT=__AGENT__, IDS=__IDS__, KEY="gallery-calib-v1";
let S={};try{S=JSON.parse(localStorage.getItem(KEY)||"{}")}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}prog()};
function prog(){const n=IDS.filter(i=>S[i]&&S[i].checked).length;document.getElementById("prog").textContent=n+" of "+IDS.length+" checked"}
const list=document.getElementById("list");
IDS.forEach((id,n)=>{const a=AGENT[id]||{};S[id]=S[id]||{checked:false,tags:{}};
 const c=document.createElement("div");c.className="card";
 c.innerHTML='<img loading="lazy" src="full/'+id+'.jpg" alt="Photo '+(n+1)+'"><div class="tags"></div><div class="foot"><label><input type="checkbox"> Checked</label><span class="grow"></span><span class="note">'+(n+1)+' / '+IDS.length+(a.note?' · agent note: '+a.note.replace(/</g,"&lt;"):'')+'</span></div>';
 const box=c.querySelector(".tags");
 TAGS.forEach(t=>{const d=document.createElement("div");d.className="t";d.title=t.def;
  d.innerHTML='<div class="k">'+t.key.replace(/_/g," ")+'</div><div class="opts"></div>';
  const o=d.querySelector(".opts");
  const paint=()=>{const v=S[id].tags[t.key]??a[t.key];[...o.children].forEach(b=>b.classList.toggle("on",b.dataset.v===v));d.classList.toggle("changed",S[id].tags[t.key]!==undefined&&S[id].tags[t.key]!==a[t.key])};
  t.values.forEach(v=>{const b=document.createElement("button");b.dataset.v=v;b.textContent=v;
   b.onclick=()=>{if(v===a[t.key])delete S[id].tags[t.key];else S[id].tags[t.key]=v;paint();save()};o.appendChild(b)});
  paint();box.appendChild(d)});
 const cb=c.querySelector("input");cb.checked=S[id].checked;c.classList.toggle("done",cb.checked);
 cb.onchange=()=>{S[id].checked=cb.checked;c.classList.toggle("done",cb.checked);save()};
 list.appendChild(c)});
prog();
document.getElementById("dl").onclick=()=>{const blob=new Blob([JSON.stringify(S,null,1)],{type:"application/json"});
 const u=URL.createObjectURL(blob);const x=document.createElement("a");x.href=u;x.download="calibration-results.json";x.click();URL.revokeObjectURL(u)};
</script></body></html>"""


def page() -> None:
    ids = json.loads((GAL / "calib_ids.json").read_text())
    agent = agent_labels()
    missing = [i for i in ids if i not in agent]
    html = (PAGE.replace("__TAGS__", json.dumps(TAGS))
            .replace("__AGENT__", json.dumps(agent))
            .replace("__IDS__", json.dumps(ids)))
    (GAL / "calibrate.html").write_text(html, encoding="utf-8")
    print(f"wrote {GAL / 'calibrate.html'}  ({len(ids)} photos, {len(missing)} without agent labels)")


def score(path: str) -> None:
    res = json.loads(Path(path).read_text(encoding="utf-8"))
    agent = agent_labels()
    checked = [i for i, r in res.items() if r.get("checked") and i in agent]
    print(f"{len(checked)} checked photos\n")
    print(f"{'tag':18} {'right':>6} {'of':>4}  {'acc':>5}  wrong when it said a value (not unknown)")
    for t in TAGS:
        k, right, total, wrong_sure = t["key"], 0, 0, 0
        for i in checked:
            truth = res[i]["tags"].get(k, agent[i].get(k))
            said = agent[i].get(k)
            total += 1
            right += said == truth
            wrong_sure += said != truth and said != "unknown"
        print(f"{k:18} {right:6d} {total:4d}  {right / max(total, 1):5.0%}  {wrong_sure}")


def rescore(path: str, folder: str) -> None:
    """Score a SECOND labeling pass (e.g. labels2/) against the reviewed truth:
    the reviewer's correction where one was made, else the first-pass answer
    they accepted. Prints the before/after per tag."""
    res = json.loads(Path(path).read_text(encoding="utf-8"))
    v1 = agent_labels()
    h = hints()
    v2 = {}
    for f in sorted((GAL / folder).glob("*.jsonl")):
        for line in f.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                v2[r["id"]] = apply_folder(r, h.get(r["id"]))
    ids = [i for i, r in res.items() if r.get("checked") and i in v1 and i in v2]
    print(f"{len(ids)} photos\n{'tag':20} {'pass 1':>7} {'pass 2':>7}  confidently wrong 1 -> 2")
    for t in TAGS:
        k = t["key"]
        truth = {i: res[i]["tags"].get(k, v1[i].get(k)) for i in ids}
        a1 = sum(v1[i].get(k) == truth[i] for i in ids)
        a2 = sum(v2[i].get(k) == truth[i] for i in ids)
        w1 = sum(v1[i].get(k) not in (truth[i], "unknown") for i in ids)
        w2 = sum(v2[i].get(k) not in (truth[i], "unknown") for i in ids)
        print(f"{k:20} {a1 / len(ids):7.0%} {a2 / len(ids):7.0%}  {w1:3d} -> {w2}")


if __name__ == "__main__":
    {"page": lambda: page(), "score": lambda: score(sys.argv[2]),
     "rescore": lambda: rescore(sys.argv[2], sys.argv[3])}[sys.argv[1]]()
