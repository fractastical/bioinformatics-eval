"""Read pinned repository RDF with SPARQL; publication manifests are separate."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
import csv
import hashlib
import json
import time
import requests
from rdflib import Graph, Namespace, RDF

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "generated-artifacts/morphoeval-graph-query"
OUT.mkdir(parents=True, exist_ok=True)
SHA = "11a5328e3b223608984fe13f7679647803f688fd"
BASE = f"https://raw.githubusercontent.com/fractastical/morpholib/{SHA}/"

def get(url):
    for attempt in range(4):
        r = requests.get(url, timeout=60)
        if r.status_code == 429 or r.status_code >= 500:
            time.sleep(2 ** attempt)
            continue
        r.raise_for_status()
        return r
    raise RuntimeError(f"Retry exhausted: {url}")

treefile = OUT / "tree.json"
if not treefile.exists():
    treefile.write_bytes(get(f"https://api.github.com/repos/fractastical/morpholib/git/trees/{SHA}?recursive=1").content)
tree = json.loads(treefile.read_text())
assert not tree["truncated"] and tree["sha"] == SHA
paths = [x["path"] for x in tree["tree"] if x["type"] == "blob"
         and x["path"].startswith("morphoeval/kg/")
         and (x["path"].endswith(".ttl") or x["path"].endswith("/published.json"))]

def download(path):
    dest = OUT / "source" / path
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(get(BASE + path).content)
    return path, hashlib.sha256(dest.read_bytes()).hexdigest()

with ThreadPoolExecutor(max_workers=8) as pool:
    hashes = dict(pool.map(download, paths))
(OUT / "source-hashes.json").write_text(json.dumps(hashes, indent=2))
print(f"Fetched {len(paths)} RDF/manifest inputs", flush=True)

QUERY = """
PREFIX pk: <https://w3id.org/probknow/ontology/>
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT DISTINCT ?claim ?assessment ?dimension ?score ?predicate ?assessor WHERE {
 { ?assessment pk:hasScore ?score . BIND(pk:hasScore AS ?predicate) }
 UNION
 { ?assessment pk:hasProbability ?score . BIND(pk:hasProbability AS ?predicate) }
 OPTIONAL { ?claim pk:hasAssessment ?assessment . }
 OPTIONAL { ?assessment pk:assessmentType ?dimension . }
}
"""
(OUT / "assessments.sparql").write_text(QUERY)
PK = Namespace("https://w3id.org/probknow/ontology/")
RDFS = Namespace("http://www.w3.org/2000/01/rdf-schema#")
rows, graph_counts, failures = [], [], []
for path in paths:
    if not path.endswith(".ttl"):
        continue
    g = Graph()
    try:
        g.parse(OUT / "source" / path, format="turtle")
        found = []
        for base in ["https://w3id.org/probknow/ontology/", "https://w3id.org/delphi/ontology/"]:
            found.extend(g.query(QUERY.replace(str(PK), base)))
        for row in found:
            d = {str(k): str(v) for k, v in row.asdict().items()}
            ns = Namespace(d["predicate"].rsplit("/", 1)[0] + "/")
            claim = row.claim
            if claim is None:
                candidates = list(g.subjects(RDF.type, ns.Claim))
                if len(candidates) != 1:
                    raise ValueError(f"Cannot resolve unlinked assessment {row.assessment}")
                claim = candidates[0]
                d["claim"] = str(claim)
                d["claim_link_basis"] = "sole declared claim in graph; hasAssessment edge absent"
            else:
                d["claim_link_basis"] = "explicit hasAssessment"
            if "dimension" not in d:
                hypotheses = list(g.objects(row.assessment, ns.evaluatesHypothesis))
                allowed = ["model-fidelity", "specimen-match", "parameter-expressivity",
                           "morphometric-validation", "source-traceability", "code-traceability",
                           "repro-package", "overall"]
                matches = [dim for dim in allowed if any(str(h).endswith("-" + dim) for h in hypotheses)]
                if (not matches and str(row.assessment).endswith("-overall")
                        and any(str(h).rsplit("/", 1)[-1] == str(claim).rsplit("/", 1)[-1]
                                for h in hypotheses)):
                    matches = ["overall"]
                if len(matches) != 1:
                    d["dimension"] = "unclassified"
                else:
                    d["dimension"] = "legacy/" + matches[0]
                d["dimension_source"] = "legacy evaluatesHypothesis IRI suffix"
            else:
                d["dimension_source"] = "assessmentType"
            d["graph_file"] = path
            d["audit_directory"] = path.split("/")[2]
            d["assessor"] = " | ".join(sorted({
                str(v) for predicate in [ns.assessedBy, Namespace("http://www.w3.org/ns/prov#").wasAttributedTo]
                for v in g.objects(row.assessment, predicate)}))
            d["claim_label"] = " | ".join(sorted(str(x) for x in g.objects(claim, RDFS.label)))
            d["context"] = " | ".join(sorted(str(x) for x in g.objects(claim, ns.context)))
            if d["dimension"] != "unclassified":
                d["score_0_100"] = round(float(d["score"]) * 100, 6)
            rows.append(d)
        graph_counts.append({"file": path, "triples": len(g), "query_rows": len(found)})
        if len(graph_counts) % 50 == 0:
            print(f"Queried {len(graph_counts)} graphs", flush=True)
    except Exception as e:
        failures.append({"file": path, "error": str(e)})
print(f"Parsed {len(graph_counts)} graphs, {len(rows)} assessment rows", flush=True)
publication_rows = []
for path in paths:
    if not path.endswith("published.json"):
        continue
    data = json.loads((OUT / "source" / path).read_text())
    for filename, entry in data.items():
        for i, version in enumerate([entry] + entry.get("history", [])):
            publication_rows.append({
                "manifest": path, "filename": filename, "history_index": i,
                "nanopub": version.get("nanopub"), "stage": version.get("published"),
                "date": version.get("date"),
            })

aggregate_rows = [r for r in rows if r["graph_file"].count("/") == 2]
rows = [r for r in rows if r["graph_file"].count("/") > 2]
nonrubric = [r for r in rows if r["dimension"] == "unclassified"]
(OUT / "other-assessments.json").write_text(json.dumps(nonrubric, indent=2))
rows = [r for r in rows if r["dimension"] != "unclassified"]
overall = [r for r in rows if r["dimension"].endswith("/overall")]
unique_prod = sorted({r["nanopub"] for r in publication_rows
                      if r["stage"] == "prod" and r["nanopub"]})
summary = {
    "revision": SHA, "rdf_files": len(graph_counts),
    "graph_directories": len({p.split("/")[2] for p in paths if p.endswith(".ttl") and p.count("/") > 2}),
    "assessment_rows": len(rows), "overall_rows": len(overall),
    "aggregate_graph_rows_excluded_from_totals": len(aggregate_rows),
    "nonrubric_assessment_rows_excluded": len(nonrubric),
    "distinct_claims_with_overall": len({r["claim"] for r in overall}),
    "distinct_claim_slugs_with_overall": len({r["claim"].rsplit("/", 1)[-1] for r in overall}),
    "rows_with_missing_claim_edge": sum(r["claim_link_basis"] != "explicit hasAssessment" for r in rows),
    "dimensions": dict(Counter(r["dimension"] for r in rows)),
    "score_predicates": dict(Counter(r["predicate"] for r in rows)),
    "manifest_files": sum(p.endswith("published.json") for p in paths),
    "manifest_stage_entries_including_history": dict(Counter(str(r["stage"]) for r in publication_rows)),
    "distinct_production_nanopub_uris_in_manifests": len(unique_prod),
    "parse_failures": failures,
    "scope": "SPARQL over each pinned repository Turtle graph, preserving graph context. "
             "Rows are recorded graph assessments, not independent experiments. Manifest stages "
             "do not prove local regenerated RDF equals published content. No global latest-head census.",
}
(OUT / "summary.json").write_text(json.dumps(summary, indent=2))
(OUT / "graph-inventory.json").write_text(json.dumps(graph_counts, indent=2))
(OUT / "publication-manifests.json").write_text(json.dumps(publication_rows, indent=2))
for name, data in [("assessments", rows), ("overall-assessments", overall)]:
    (OUT / f"{name}.json").write_text(json.dumps(data, indent=2))
    if data:
        columns = sorted({k for r in data for k in r})
        with (OUT / f"{name}.csv").open("w") as f:
            writer = csv.DictWriter(f, fieldnames=columns)
            writer.writeheader()
            writer.writerows(data)
print(json.dumps(summary, indent=2), flush=True)
if failures:
    raise RuntimeError("RDF parse failures: results incomplete; inspect summary.json")
