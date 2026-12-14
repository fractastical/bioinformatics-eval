"""Package the reviewed expanded audit; no Zenodo writes or upstream execution."""
from pathlib import Path
import hashlib
import json
import subprocess
import urllib.request
import zipfile
from morphoeval_subject_catalogue import build_catalogue

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "generated-artifacts/morphoeval-expanded"
OUT = ROOT / "generated-artifacts/bioformeval-preprint"
NAME = "BioFormEval"
VERSION = "0.9"
TODAY = "2026-12-02"
PRIOR_DOI = "10.5281/zenodo.23680705"
OUT.mkdir(parents=True, exist_ok=True)
sha = (SRC / "revision.txt").read_text().strip()
hashes = json.loads((SRC / "input-hashes.json").read_text())
digest = lambda b: hashlib.sha256(b).hexdigest()
for path, expected in hashes.items():
    assert digest((SRC / path).read_bytes()) == expected, f"Changed input: {path}"
inventory = json.loads((SRC / "expanded-inventory.json").read_text())
assert inventory["revision"] == sha
assert inventory["counts"]["campaign_entries"] == 3100

report = (SRC / "MorphoEval-Expanded-Evidence-Draft.md").read_text()
report = report.replace('date: "2026-10-22"', f'date: "{TODAY}"')
methods_revision = "11a5328e3b223608984fe13f7679647803f688fd"
methods = (ROOT / "scripts/morphoeval_framework_methods.md").read_text()
examples = (ROOT / "scripts/morphoeval_examples_and_image_fitness.md").read_text()
lean_section = (ROOT / "scripts/morphoeval_lean_proofs.md").read_text()
graph_dir = ROOT / "generated-artifacts/morphoeval-graph-query"
graph_summary = json.loads((graph_dir / "summary.json").read_text())
assert graph_summary["revision"] == methods_revision
assert graph_summary["overall_rows"] == 327 and graph_summary["assessment_rows"] == 2616
assert not graph_summary["parse_failures"]
catalogue, catalogue_csv = build_catalogue(graph_dir, methods_revision)
(OUT / "BioFormEval-subject-assessments.csv").write_text(catalogue_csv)
graph_results = (graph_dir / "README.md").read_text().split("---", 2)[2].strip()
graph_results = "# Results: recorded knowledge-graph evaluations\n\n" + graph_results
report = report.replace(
    "MorphoEval: Evidence Traceability in an Expanded Morphology Software Corpus",
    "MorphoEval: Nanopublication-Backed Evaluation of Morphology Implementations")
report = report.replace(
    "Methods and corpus-audit manuscript — working draft, not submitted",
    "Framework, rubric and supporting corpus audit — version 0.9, preprint")
report = report.replace("# Abstract\n", """# Abstract

MorphoEval evaluates morphology simulation and analysis implementations through
seven weighted criteria, grouped into model-implementation fidelity (30%),
biological validation (40%) and reproducibility (30%). Checkpointed assessments,
code evidence and output measurements are represented as signed, versioned
nanopublications. Immutable prior assessments are preserved when revisions
supersede them. Scores are uncalibrated ratings, not probabilities.
We describe this framework from its repository documentation and current
generator, then examine evidence traceability in a separately frozen corpus.
The workflow description is not a claim of universal execution or independent
verification across the corpus.

Queries over the framework snapshot identify 327 recorded evaluation passes
across 118 distinct implementation claims, comprising 2,616 ratings across the
seven dimensions and overall score. These totals include historical assessments
and two explicitly flagged legacy associations. Publication manifests list 270
production nanopublication identifiers; live latest-version verification is
partial because the public query service rate-limited requests.
""")
report = report.replace("# 1. Scope and research question", methods + "\n" + catalogue + "\n" + graph_results + "\n\n" + examples + "\n\n" + lean_section + "\n\n# Supporting corpus audit\n\n# 1. Scope and research question")
report = report.replace(
    "For a publication, these recorded graph assessments should supply the results\nsection.",
    "These recorded graph assessments supply this manuscript's results section.")
report = report.replace(
    "The accompanying scripts, SPARQL query, source hashes and machine-readable",
    "The accompanying graph-results directory contains scripts, the SPARQL query, source hashes and machine-readable")
report = report.replace(
    "A deterministic analysis script and input hashes accompany\nthis draft.",
    "A deterministic analysis script, input hashes and a source retrieval tool accompany\nthis preprint candidate.")
naming = f"""# Naming note

This framework was released as MorphoEval up to version 0.8
(DOI {PRIOR_DOI}). From version 0.9 it is named **BioFormEval**, to avoid
confusion with unrelated linguistic morphology evaluation tools of similar
names. The method, rubric and recorded results are unchanged. Permanent
identifiers keep the original lowercase `morphoeval` form: knowledge-graph and
nanopublication IRIs, rubric identifiers such as `morphoeval/0.1.0`, and
repository paths such as `morphoeval/kg/`.

"""
report = report.replace("MorphoEval", NAME)
report = report.replace("# 1. Scope and research question", "# 1. Scope and research question", 1)
report = report.replace("\n# Abstract\n", "\n# Abstract\n", 1)
idx = report.index("\n# ", report.index("# Abstract") + 5)
report = report[:idx] + "\n\n" + naming + report[idx:]
(OUT / "BioFormEval-Evidence-Audit.md").write_text(report)
subprocess.run(["pandoc", str(OUT / "BioFormEval-Evidence-Audit.md"),
                "--pdf-engine=tectonic", "-o", str(OUT / "BioFormEval-Evidence-Audit.pdf")],
               check=True)
license_text = urllib.request.urlopen(
    f"https://raw.githubusercontent.com/fractastical/morpholib/{sha}/LICENSE",
    timeout=60).read()
assert b"MIT License" in license_text and b"CC BY 4.0" in license_text
notes = f"""MorphoEval evidence-audit preprint, version 0.9
Frozen source: https://github.com/fractastical/morpholib/tree/{sha}

This deposit describes the MorphoEval framework and includes a supporting
inventory and diagnostic source audit, not full-corpus scientific validation.
The manuscript includes 327 graph-recorded evaluation passes across 118 claims.
Full rating tables and public-head query responses are in graph-results/.
The PDF lists all 118 subjects with score-linked reports. The companion
BioFormEval-subject-assessments.csv preserves all 327 assessment/report mappings.
Methods documentation revision: {methods_revision}.
The inventory uses the older frozen snapshot above, not the methods revision.
No upstream simulations, Lean builds or external fish-data analyses were rerun.
The PDF contains the full scope and limitations. No Zenodo record is created by
this packaging script.

Report and original derived audit outputs: CC BY 4.0.
https://creativecommons.org/licenses/by/4.0/
Copyright (c) 2026 Joel Dietz.
Software tooling: MIT; see UPSTREAM-LICENSE.txt for the MIT permission and notice.
Included campaign JSON manifests and Git tree metadata retain repository notices.
Third-party datasets, specimen imagery and sampled upstream dataset records are
NOT bundled. Use retrieve_inputs.py to retrieve the exact hash-verified inputs
from the pinned public source if appropriate under their original licenses.
This is a selected source-and-evidence archive, not the complete repository.
License classification records declared scope, not a warranty of third-party rights.

Reproduction:
Extract this archive at a new working-directory root. Install Python with numpy,
pandoc and tectonic. Run python retrieve_inputs.py, then
python scripts/audit_morphoeval_expansion.py.
The original analysis script reproduces the supporting audit working draft.
The packaged PDF additionally incorporates scripts/morphoeval_framework_methods.md
using scripts/package_morphoeval_preprint.py. The framework-source directory
preserves the methods documentation and generator at their separate revision.
The previous content-review and resolution files apply to that source draft;
they do not review the added framework, graph-results, examples, image-fitness or
Lean sections and are not a new publication
gate for this edition. Final integrated content review is still required.

Zenodo:
Deposit as a new version of the existing record (released as MorphoEval v0.8).
Use zenodo-metadata.json and upload the PDF and source-and-evidence ZIP.
Review the final uploaded contents and metadata before irreversible publication.
Do not assign a DOI or claim publication until Zenodo confirms it.
"""
integrated_review = OUT / "integrated-review.json"
if integrated_review.exists():
    reviewed = json.loads(integrated_review.read_text())
    assert reviewed["manuscriptSha256"] == digest(report.encode()), "Integrated review is stale"
    notes = notes.replace(
        "gate for this edition. Final integrated content review is still required.",
        "gate for this edition. The separate integrated-review.json covers this "
        "manuscript and records its verdict and remaining suggestions.")
notes = notes.replace("MorphoEval", NAME) + f"\nFormerly MorphoEval (v0.8: https://doi.org/{PRIOR_DOI}). Permanent graph IRIs and\nrepository paths keep the lowercase morphoeval identifier.\n"
(OUT / "README.txt").write_text(notes)
retrieve = f'''"""Fetch pinned original inputs, verifying every SHA-256; execute no upstream code."""
from pathlib import Path
import hashlib, json, urllib.request
root = Path(__file__).resolve().parent
dest = root / "generated-artifacts/morphoeval-expanded"
hashes = json.loads((dest / "input-hashes.json").read_text())
sha = "{sha}"
for local, expected in hashes.items():
    target = dest / local
    if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == expected:
        continue
    if local in ("tree.json", "revision.txt"):
        raise ValueError("Bundled metadata missing or changed: " + local)
    remote = local.removeprefix("samples/") if local.startswith("samples/") else "morphoeval/runs/" + local
    url = "https://raw.githubusercontent.com/fractastical/morpholib/" + sha + "/" + remote
    data = urllib.request.urlopen(url, timeout=60).read()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError("Source hash mismatch: " + local)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
print("All pinned inputs verified. No upstream code executed.")
'''
files = {}
for name in ["tree.json", "revision.txt", "input-hashes.json",
             "expanded-inventory.json", "numerical-check.json",
             "content-review.json", "review-resolution.json"]:
    files[f"generated-artifacts/morphoeval-expanded/{name}"] = (SRC / name).read_bytes()
for path in SRC.glob("campaign*.json"):
    files[f"generated-artifacts/morphoeval-expanded/{path.name}"] = path.read_bytes()
files["scripts/audit_morphoeval_expansion.py"] = (ROOT / "scripts/audit_morphoeval_expansion.py").read_bytes()
files["scripts/morphoeval_framework_methods.md"] = methods.encode()
files["scripts/morphoeval_examples_and_image_fitness.md"] = examples.encode()
files["scripts/morphoeval_lean_proofs.md"] = lean_section.encode()
files["scripts/morphoeval_subject_catalogue.py"] = (ROOT / "scripts/morphoeval_subject_catalogue.py").read_bytes()
files["BioFormEval-subject-assessments.csv"] = catalogue_csv.encode()
if integrated_review.exists():
    files["integrated-review.json"] = integrated_review.read_bytes()
files["scripts/package_morphoeval_preprint.py"] = Path(__file__).read_bytes()
for name in ["summary.json", "public-head-summary.json", "public-head-queries.json",
             "assessments.csv", "overall-assessments.csv", "assessments.json",
             "overall-assessments.json", "other-assessments.json",
             "publication-manifests.json", "graph-inventory.json", "source-hashes.json",
             "assessments.sparql", "README.md"]:
    files[f"graph-results/{name}"] = (graph_dir / name).read_bytes()
for name in ["query_morphoeval_graph.py", "check_morphoeval_public_heads.py"]:
    files[f"scripts/{name}"] = (ROOT / "scripts" / name).read_bytes()
for source in ["README.md", "rubric.yaml", "report/report.md", "build_morphoeval_kg.py",
               "verify_image_fitness.py", "runs/image_fitness_and_provenance.json",
               "lean/MathOfBiology.lean", "lean/Ruliobiology.lean",
               "kg/2026-10-18-venation-audit-v2/REPORT.md",
               "kg/2026-10-18-conus-audit/REPORT.md",
               "kg/2026-10-19-conus-second-assessor-audit/REPORT.md"]:
    data = urllib.request.urlopen(
        f"https://raw.githubusercontent.com/fractastical/morpholib/{methods_revision}/morphoeval/{source}",
        timeout=60).read()
    files[f"framework-source/morphoeval/{source}"] = data
files["framework-source/REVISION.txt"] = (methods_revision + "\n").encode()
files["retrieve_inputs.py"] = retrieve.encode()
files["README.txt"] = notes.encode()
files["UPSTREAM-LICENSE.txt"] = license_text
files["BioFormEval-Evidence-Audit.md"] = report.encode()
files["LICENSE-INVENTORY.json"] = json.dumps([
    {"file": path, "sha256": digest(data),
     "license": "MIT" if path.endswith((".py", ".lean")) or "campaign_" in path or path.endswith("tree.json") or path in ("framework-source/morphoeval/README.md", "framework-source/morphoeval/rubric.yaml", "framework-source/morphoeval/runs/image_fitness_and_provenance.json")
     else "CC-BY-4.0 / retained source notices",
     "basis": "Original tooling or derived audit output; upstream metadata retains root license"}
    for path, data in files.items()
], indent=2).encode()
with zipfile.ZipFile(OUT / "BioFormEval-source-and-evidence.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for path, data in files.items():
        z.writestr(path, data)
metadata = {"metadata": {
    "title": "MorphoEval: Nanopublication-Backed Evaluation of Morphology Implementations",
    "upload_type": "publication", "publication_type": "preprint",
    "creators": [{"name": "Dietz, Joel"}], "version": VERSION,
    "publication_date": TODAY,
    "access_right": "open", "license": "cc-by-4.0",
    "keywords": ["reproducibility", "morphology", "scientific software", "evidence provenance"],
    "description": (
        "<p>MorphoEval is a seven-dimension evaluation framework with model-implementation "
        "fidelity (30%), biological validation (40%) and reproducibility (30%) sub-axes. "
        "Checkpointed, evidence-linked ratings are represented as signed nanopublications "
        "with immutable supersession histories. Ratings are not probabilities. "
        f"Framework documentation and generator revision: {methods_revision}.</p>"
        "<p>Graph queries at that revision identify 327 recorded evaluation passes "
        "across 118 implementation claims, with 2,616 ratings. Two legacy passes "
        "have inferred claim associations explicitly flagged. The 270 production "
        "nanopublication identifiers in local manifests are not 270 evaluation passes. "
        "Live head resolution is partial (85 successful queries; 185 rate-limited). "
        "Full graph-result tables accompany the report.</p>"
        "<p>A subject-by-subject catalogue lists all 118 evaluated claims with "
        "each recorded overall score linked to its pinned assessment report. "
        "The companion CSV maps all 327 assessments to subjects, assessors, "
        "checkpoint contexts and reports, preserving historical disagreement "
        "without selecting an unverified latest score.</p>"
        "<p>Worked examples cover leaf-venation remediation and Conus assessor disagreement. "
        "The image-fitness section distinguishes direct visual comparisons from heuristic "
        "fallbacks, describes the scoring components and threshold, and reports the "
        "3,116-entry image index without treating its passing labels as uniformly measured "
        "biological agreement.</p>"
        "<p>Formal-verification examples explain Lean proofs of conditional vein-tree "
        "conservation, Rule 30 local invertibility and reflection-symmetric cellular rules, "
        "including their graph links and limits. Proof source was inspected; no fresh "
        "Lean compilation is claimed.</p>"
        "<p>A frozen-snapshot evidence audit of MorphoLib: 41,255 repository files, "
        "4,313 audit YAML files and 3,100 campaign entries. Complete tree and campaign "
        "reference checks are combined with a small deterministic diagnostic source sample. "
        "These counts are not independently validated experiments. All audit YAML contents "
        "were not revalidated; no biological simulations, Lean builds or external fish-data "
        "analyses were rerun. Thompson results are source-reported only.</p>"
        f"<p>Snapshot: {sha}. This is not a census of subsequent repository additions. "
        "The author maintains the evaluated repository; AI assistance is disclosed in the report.</p>"
        "<p>The report and derived findings are CC BY 4.0. Tooling retains MIT and original "
        "source notices are preserved. The selected source-and-evidence archive excludes "
        "third-party datasets and imagery; it includes a hash-verifying input retrieval tool.</p>"),
    "related_identifiers": [{"identifier": f"https://github.com/fractastical/morpholib/tree/{sha}",
                             "relation": "isSupplementTo", "scheme": "url"}],
}}
m = metadata["metadata"]
m["title"] = m["title"].replace("MorphoEval", NAME)
m["description"] = (f"<p>Formerly MorphoEval (version 0.8, DOI {PRIOR_DOI}). Renamed BioFormEval "
    "to avoid confusion with unrelated linguistic evaluation tools; method, rubric and recorded "
    "results are unchanged, and permanent graph identifiers keep the lowercase morphoeval form.</p>"
    + m["description"].replace("MorphoEval", NAME))
m["keywords"] = m["keywords"] + ["BioFormEval", "MorphoEval"]
(OUT / "zenodo-metadata.json").write_text(json.dumps(metadata, indent=2))
(OUT / "SHA256SUMS.json").write_text(json.dumps({
    p.name: digest(p.read_bytes()) for p in OUT.iterdir()
    if p.is_file() and p.name != "SHA256SUMS.json" and p.suffix != ".png"
}, indent=2))
with zipfile.ZipFile(ROOT / "generated-artifacts/BioFormEval-publication-candidate.zip",
                     "w", zipfile.ZIP_DEFLATED) as z:
    for p in OUT.iterdir():
        if p.is_file() and p.suffix != ".png":
            z.write(p, p.name)
print(OUT)
