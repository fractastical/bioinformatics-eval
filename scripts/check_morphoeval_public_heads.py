"""Read-only live head queries for all production URIs in the pinned manifests."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import json
import requests

OUT = Path(__file__).resolve().parents[1] / "generated-artifacts/morphoeval-graph-query"
entries = json.loads((OUT / "publication-manifests.json").read_text())
uris = sorted({r["nanopub"] for r in entries if r["stage"] == "prod" and r["nanopub"]})
API = ("https://query.knowledgepixels.com/api/"
       "RAiRsB2YywxjsBMkVRTREJBooXhf2ZOHoUs5lxciEl37I/get-latest-version-of-np")
def query(uri):
    try:
        r = requests.get(API, params={"np": uri}, headers={"Accept": "application/json"}, timeout=45)
        r.raise_for_status()
        data = r.json()
        return {"uri": uri, "heads": [b["latest"]["value"] for b in data["results"]["bindings"]],
                "response": data}
    except Exception as e:
        return {"uri": uri, "error": str(e)}
with ThreadPoolExecutor(max_workers=6) as pool:
    rows = list(pool.map(query, uris))
(OUT / "public-head-queries.json").write_text(json.dumps(rows, indent=2))
summary = {
    "queried_production_uris": len(rows),
    "failed": sum("error" in r for r in rows),
    "empty": sum(r.get("heads") == [] for r in rows),
    "self_is_returned_head": sum(r["uri"] in r.get("heads", []) for r in rows),
    "resolved_to_other_heads": sum(bool(r.get("heads")) and r["uri"] not in r["heads"] for r in rows),
    "distinct_returned_heads": len({h for r in rows for h in r.get("heads", [])}),
    "scope": "Live latest-version queries for repository manifest production URIs only. "
             "Not a global MorphoEval discovery query or independent cryptographic verification.",
}
(OUT / "public-head-summary.json").write_text(json.dumps(summary, indent=2))
print(json.dumps(summary, indent=2))
