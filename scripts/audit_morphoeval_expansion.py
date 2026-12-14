"""Offline inventory and evidence-qualified manuscript from a pinned GitHub tree.

Inputs are downloaded source data, never executed upstream programs.
"""
from pathlib import Path
import collections
import datetime
import hashlib
import json
import subprocess
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "generated-artifacts/morphoeval-expanded"
tree = json.loads((OUT / "tree.json").read_text())
assert not tree["truncated"], "Incomplete tree cannot support corpus counts"
sha = (OUT / "revision.txt").read_text().strip()
paths = {r["path"] for r in tree["tree"] if r["type"] == "blob"}
groups = []
details = []
for filename in ["campaign_100_loops_summary.json", "campaign_1000_expansion_summary.json",
                 "campaign_2100_scale_paleo_summary.json", "campaign_3100_drosophila_summary.json"]:
    rows = json.loads((OUT / filename).read_text())
    assert isinstance(rows, list)
    totals = collections.Counter()
    for r in rows:
        script = r["script"]
        script_state = "exact" if script in paths else (
            "models-prefix" if "models/" + script in paths else "unresolved")
        lean = r.get("lean_file") or r.get("lean_rel")
        result = dict(campaign=filename, sim_id=r["sim_id"], script=script,
                      script_state=script_state, report=r.get("report_rel"),
                      report_exists=r.get("report_rel") in paths,
                      lean=lean, lean_exists=lean in paths)
        details.append(result)
        totals[script_state] += 1
        totals["reports"] += result["report_exists"]
        totals["lean"] += result["lean_exists"]
    groups.append(dict(file=filename, entries=len(rows), **totals))
counts = dict(files=len(paths),
              audit_yaml=sum(p.startswith("morphoeval/audits/") and p.endswith(".yaml")
                             and not p.endswith(".measurements.yaml") for p in paths),
              dataset_directories=len({p.split("/")[1] for p in paths if p.startswith("datasets/")}),
              campaign_entries=len(details), unique_campaign_ids=len({r["sim_id"] for r in details}))
result = dict(revision=sha, counts=counts, campaigns=groups, references=details,
              scope="All tree paths and four campaign summaries; selected source inspection, not all-audit validation")
(OUT / "expanded-inventory.json").write_text(json.dumps(result, indent=2))
reference_path = next(p for p in (OUT / "samples/datasets").rglob("*reference.json")
                      if json.loads(p.read_text()).get("slot") == 2101)
reference = json.loads(reference_path.read_text())
emp = reference["empirical_series"]
x = np.asarray(emp["x_control"], dtype=float)
y = np.asarray(emp["y_empirical"], dtype=float)
assert x.shape == y.shape == (12,)
prediction = reference["parameters"]["alpha_scale"] * x ** 1.25 + reference["parameters"]["beta_offset"]
correlation = float(np.corrcoef(y, prediction)[0, 1])
rmse = float(np.sqrt(np.mean((y - prediction) ** 2)))
(OUT / "numerical-check.json").write_text(json.dumps({
    "source": str(reference_path.relative_to(OUT)),
    "formula": "alpha_scale * x_control ** 1.25 + beta_offset",
    "n": len(x), "computed_r": correlation, "computed_rmse": rmse,
    "reported_r": emp["pearson_r"], "reported_rmse": emp["rmse"],
    "scope": "Independent arithmetic on stored values; no upstream program execution",
}, indent=2))
table = "\n".join(f"| {i+1} | {g['entries']} | {g.get('exact',0)} | {g.get('models-prefix',0)} | {g.get('unresolved',0)} | {g['reports']} | {g['lean']} |" for i,g in enumerate(groups))
report = f"""---
title: "MorphoEval: Evidence Traceability in an Expanded Morphology Software Corpus"
subtitle: "Methods and corpus-audit manuscript — working draft, not submitted"
author: "Joel Dietz"
date: "{datetime.date.today().isoformat()}"
geometry: margin=24mm
fontsize: 10pt
mainfont: DejaVu Serif
monofont: DejaVu Sans Mono
---

# Abstract

Large automatically expanded scientific software collections require distinctions
between catalog entries, executable implementations, recorded assessments and
independently validated experiments. We inspect a frozen snapshot of MorphoLib,
which contains {counts['files']:,} files, {counts['audit_yaml']:,} audit YAML files
excluding measurement sidecars, and {counts['dataset_directories']:,} dataset
directories. Four campaign summaries contain {counts['campaign_entries']:,}
entries with {counts['unique_campaign_ids']:,} distinct recorded simulation
identifiers. A complete path inventory and selected source inspections identify
unresolved implementation/report references, a stored-array comparison presented
as a simulation, and formal statements narrower than their biological comments.
Separately, repository reports describe external fish-trait comparisons with
explicit limitations. These findings motivate an evidence-tiered evaluation
framework rather than a pooled claim of thousands of validated experiments.
No biological simulations or Lean builds were executed for this study.

# 1. Scope and research question

MorphoEval evaluates implementations of biological-form models and the evidence
supporting them. Its research question is whether provenance-linked evaluation
can distinguish faithful model implementation, empirical adequacy and software
reproducibility. These are different properties: passing software tests does not
establish biological validity, and correct mathematics need not formalize the
model described in a comment.

This is an author-maintained convenience corpus, not a random sample of research
software. The analysis is a repository audit, not an independent replication of
every model or an estimate of scientific accuracy across biology.

Source: [fractastical/morpholib](https://github.com/fractastical/morpholib/tree/{sha}).
The frozen revision is **{sha[:12]}**; its full identifier is in the accompanying
machine-readable inventory. Later repository edits do not change this snapshot.

# 2. Methods and evidence boundaries

The GitHub recursive tree was retrieved and its non-truncated status checked.
Only blob paths count as files. Dataset counts are distinct immediate directories
under datasets; audit counts exclude filenames ending in .measurements.yaml.
These are storage counts, not independent-study counts.

Four campaign-summary JSON arrays were parsed in full. Each entry was checked
against the frozen tree for its script, report and Lean-source paths. A missing
script was also checked under the explicit models/ prefix. No fuzzy match was
silently accepted. An unresolved path means that reference is not usable at this
snapshot; it does not prove the file never existed or that the experiment failed.
Report and Lean counts below use exact stored paths only.

Source inspection selected the first entry of each campaign deterministically.
Available implementations, reports and reference files were inspected; a missing
script was not replaced with an unrelated example. This is a small, non-random
diagnostic sample. Findings from it cannot estimate the prevalence of defects in
the full corpus. All {counts['audit_yaml']:,} audit YAML contents were **not**
individually parsed or revalidated in this pass.

The analysis did not download external biological datasets, run upstream source
code, compile Lean modules, validate nanopublication signatures, authenticate
assessor identities, or reproduce the fish-trait analyses. Their reported outcomes
remain source-reported until independently checked. The earlier seven-dimension
rubric provides conceptual context, but this inventory makes no claim that all
new records conform to one rubric version.

# 3. Corpus inventory and reference integrity

| Quantity | Count |
|:--|--:|
| Repository files | {counts['files']:,} |
| Audit YAML files, excluding measurement sidecars | {counts['audit_yaml']:,} |
| Dataset directories | {counts['dataset_directories']:,} |
| Campaign entries | {counts['campaign_entries']:,} |
| Distinct recorded campaign IDs | {counts['unique_campaign_ids']:,} |

The following campaign numbers refer respectively to the 100-loop, 1000-expansion,
2100-scale-paleo and 3100-Drosophila summary filenames. Those numeric labels are
not individual cohort sizes.

| Campaign | Entries | Script exact | Relocated | Unresolved | Reports | Lean |
|:--|--:|--:|--:|--:|--:|--:|
{table}

Relocated means the same stored script path with models/ prepended. Source-file
presence is necessary for local inspection but is not proof of execution. A
report or proof-source file likewise does not certify a successful run. Historical
campaign membership must be reconciled against the revision actually assessed
before combining score trajectories into a longitudinal result.

# 4. Diagnostic source findings

## 4.1. Stored-array comparisons are not independent model validation

In the first scale-paleo entry (slot 1101, Danio rerio), the inspected Python
implementation loads y_empirical and y_simulated arrays from a reference JSON
and computes their correlation and error. This code path does not independently
solve the biological reaction-diffusion system described by the entry.
It can validate arithmetic on stored arrays, but the arrays' derivation and
connection to observations must be established separately.

The Drosophila slot-2101 implementation instead evaluates a power law:
y = alpha * x^1.25 + beta. Its reference record lists external biological resources,
but those resource links alone do not trace the twelve numerical observations to
specific source rows, units and extraction steps. We do not infer that the data
are fabricated; their empirical provenance is not established by these files.

As a limited arithmetic cross-check, independently evaluating that power law on
the stored twelve points gives Pearson r approximately {correlation:.6f} and RMSE {rmse:.6f},
whereas the reference/report states r = 0.99953 and RMSE = 0.10945. This is a small
but concrete mismatch requiring reconciliation of the reported metric and
executable formula. It is not an execution of the complete simulation pipeline.

## 4.2. Formal claims must be read as theorem statements

The inspected slot-1101 and slot-2101 Lean modules contain biological descriptions
of dispersion, wavelength and mode doubling. Their actual statements concern
positive multiplication of integers, cancellation p + q - q = p, and positivity
of a fixed integer difference. These are narrower than the biological claims in
the comments. Even a successful Lean build would certify the written statements,
not the full dispersion relation or empirical adequacy of the biological model.
No Lean compilation was performed here.

## 4.3. Score improvements are not yet causal performance gains

Campaign summaries contain before/after scores, per-dimension ratings and fit
statistics. They should be called recorded assessments, not independently
verified improvements. To estimate remediation effects, each pair needs an
identical rubric, explicit before/after code revisions, comparable evidence and
an assessment protocol that separates assessor changes from implementation
changes. High correlation alone does not establish mechanism fidelity.

# 5. External-data branch: Thompson fish-trait prediction

The Thompson portfolio documents two scored sources and numerous pending
datasets. Its reports distinguish a FishShapes anchor from a semi-blind FishBase
comparison. These are not two fully independent preregistered confirmatory tests.
The reports name a prediction-lock revision; chronology and runtime hash
verification are reported by the source, not independently established here.

All error ratios and coverage values in the table refer specifically to
**BDmax/SL (maximum body depth divided by standard length)** using the calibrated
full-30 method. They are not averages across traits. Source reports state that
training species were excluded; that exclusion was not independently reproduced.

| Source-reported quantity | FishShapes v1 | FishBase MORPHMET |
|:--|--:|--:|
| Matched registered target species | 5,180 | 5,503 |
| BDmax/SL observations within 50 Myr | 1,122 | 1,460 |
| Error ratio vs consensus, within 50 Myr | 0.41 | 0.41 |
| Error ratio vs nearest, within 50 Myr | 0.96 | 0.97 |
| Nominal 95% interval coverage, within 50 Myr | 93% | 91% |
| Coverage beyond 50 Myr | 75% | 83% |

These species totals may overlap and must not be summed as unique species.
The ratios refer to the full 30-dimensional prediction method, not a pure
eight-parameter Thompson-grid result. The reports also compare a Thompson-7
representation. Metric-specific denominators differ from total matched species.

The nearest-baseline gains are much smaller than the consensus-baseline gains.
For BDmax/SL within 50 Myr, FishShapes reports p = 0.061 for the nearest comparison, versus p = 0.0012 for
FishBase; these are source-reported values, not recalculated tests. Family-mean
baselines sometimes perform better in individual horizons. Coverage deteriorates
at long horizons and should not be described as uniformly calibrated.

The FishBase report explicitly identifies a CPD trait-mapping failure:
the source column represents caudal-fin height rather than the intended peduncle
depth. Those results should not count as a valid test of the intended trait.
Other groups and undownloaded datasets remain prospective, not positive results.
FishBase source material is described as CC BY-NC and FishShapes as CC0; the
repository software license does not override either.

# 6. Proposed evidence tiers

1. **Catalogued:** a named entry and candidate source.
2. **Traceable:** resolvable implementation, data provenance and assessed revision.
3. **Executed:** retained commands, environments, hashes and successful run logs.
4. **Empirically tested:** observations with units and extraction lineage,
   meaningful baselines, held-out evaluation and leakage checks.
5. **Independently replicated:** external assessors or repeat execution with
   documented independence and comparable checkpoints.

These are proposed reporting categories, not labels retrospectively assigned to
all campaign entries. Formal proof scope should be a separate axis rather than
an automatic promotion to empirical validation. Synthetic tests, supplied arrays,
symbolic identities and biological measurements can all be useful when identified
accurately.

# 7. Publication structure and unresolved validation

A MorphoEval methods paper can use this expanded inventory and diagnostic cases
to study evidence traceability at scale. It should not advertise thousands of
validated biological reproductions on the strength of file or campaign counts.
Before submission, reconcile historical references, parse the full audit corpus,
validate rubric versions, and test a stratified sample across campaigns.

The Thompson work warrants a separate empirical manuscript because it asks a
different question: how well shape or trait predictions transfer across species
and evolutionary distances. That manuscript needs reproduced external-data
results, training/test exclusion checks, verified prediction-lock chronology,
baseline comparisons and explicit negative/failed mappings. The present inventory
does not establish its larger discovery claims.

# 8. Availability, authorship and limitations

The accompanying inventory lists every campaign reference check and the pinned
repository revision. A deterministic analysis script and input hashes accompany
this draft. Source documents are accessible at the pinned public repository;
external raw data and specimen images are not redistributed here.

AI assistance was used to inspect records, write analysis code and draft text.
The human author must verify interpretations and accept responsibility before
submission. Neither AI review nor this source inspection is peer review.
The author maintains the evaluated repository, a relevant conflict of interest.
No publication, DOI registration or external submission was performed.

# Source documents

All repository references below refer to the pinned revision linked in Section 1.

1. Four campaign JSON summaries under morphoeval/runs/, enumerated by full
   filename in expanded-inventory.json.
2. Slot-1101 Danio and slot-2101 Drosophila Python implementations under models/,
   and their corresponding Lean modules under morphoeval/lean/loops/.
3. Slot-2101 reference JSON and scout manifest under datasets/.
4. docs/portfolio/PORTFOLIO_STATUS.md.
5. docs/portfolio/fishshapes_v1.md (source-reported Price et al., 2022,
   Ecology 103:e3829; Zenodo record 6642650).
6. docs/portfolio/fishbase_morphmet.md (source-reported FishBase release fb-21.06).

Exact inspected filenames and SHA-256 digests are recorded in input-hashes.json.
"""
(OUT / "MorphoEval-Expanded-Evidence-Draft.md").write_text(report)
inputs = list(OUT.glob("campaign*.json")) + [OUT / "tree.json", OUT / "revision.txt"]
inputs += [p for p in (OUT / "samples").rglob("*") if p.is_file()]
(OUT / "input-hashes.json").write_text(json.dumps({
    str(p.relative_to(OUT)): hashlib.sha256(p.read_bytes()).hexdigest()
    for p in inputs}, indent=2))
subprocess.run(["pandoc", str(OUT / "MorphoEval-Expanded-Evidence-Draft.md"),
                "--pdf-engine=tectonic", "-o", str(OUT / "MorphoEval-Expanded-Evidence-Draft.pdf")],
               check=True)
print(json.dumps({"counts": counts, "campaigns": groups}, indent=2))
