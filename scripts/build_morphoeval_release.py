"""Build a reconciled, review-only MorphoEval paper from a pinned checkout.

No simulations, remote nanopublication resolution, or external publication.
"""
import collections
import datetime
import hashlib
import importlib.util
import json
import pathlib
import subprocess
import zipfile

import yaml

WORKSPACE = pathlib.Path(__file__).resolve().parents[1]
ROOT = WORKSPACE / "generated-artifacts/morpholib"
OUT = WORKSPACE / "generated-artifacts/morphoeval-release"
OUT.mkdir(parents=True, exist_ok=True)
# A regenerated paper needs a fresh review; never carry a stale passing gate.
for old_review in ("opus-review.json", "opus-review-inputs.json"):
    (OUT / old_review).unlink(missing_ok=True)
SHA = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
spec = importlib.util.spec_from_file_location("upstream_report", ROOT / "morphoeval/report/build_report.py")
upstream = importlib.util.module_from_spec(spec)
spec.loader.exec_module(upstream)
audits = upstream.load_audits()
rubric = yaml.safe_load(upstream.RUBRIC.read_text())
dims = rubric["dimensions"]
weights = {d["id"]: d["weight"] for d in dims}
assert sum(weights.values()) == 100
for audit in audits:
    assert str(audit["audit"]["rubric_version"]) == "0.1.0"
    for sim in audit["simulations"]:
        if sim.get("status") != "evaluated":
            continue
        assert set(sim["scores"]) == set(weights), sim["id"]
        for key, item in sim["scores"].items():
            assert isinstance(item["value"], (float, int)) and 0 <= item["value"] <= 100
            if item.get("not_applicable"):
                assert item["value"] == 50, (sim["id"], key)

active, superseded, primary, secondary, history = upstream.collect(audits, rubric)
covered = {r["script"] for r in secondary} & {r["script"] for r in active}
roles = collections.Counter(a["audit"].get("role", "primary") for a in audits)
assessors = collections.Counter(r["assessor"] for r in history)
prod = set()
manifest_count = 0
for path in (ROOT / "morphoeval/kg").glob("*/published.json"):
    manifest_count += 1
    for entry in json.loads(path.read_text()).values():
        for version in [entry] + entry.get("history", []):
            if version.get("published") == "prod" and version.get("nanopub"):
                prod.add(version["nanopub"])

matches = []
for second in secondary:
    exact = [p for p in primary if p["script"] == second["script"]
             and str(p["commit"]) == str(second["commit"])]
    # Never choose an arbitrary primary when the same checkpoint has multiple records.
    if len(exact) == 1:
        p = exact[0]
        matches.append(dict(script=p["script"], primary=p["audit"], secondary=second["audit"],
                            checkpoint=str(p["commit"]), delta=round(second["overall"]-p["overall"], 2)))

snapshot = dict(release_commit=SHA, rubric="0.1.0", audits=len(audits),
                primary_passes=len(primary), second_assessor_passes=len(secondary),
                active_scripts=len(active), superseded_scripts=len(superseded),
                standalone_second_assessor_coverage=len(covered),
                recorded_production_uris=len(prod), assessor_labels=dict(assessors),
                latest_primary=active, historical_passes=history,
                exact_checkpoint_pairs=matches)
(OUT / "corpus-snapshot.json").write_text(json.dumps(snapshot, indent=2, default=str))

def table(headers, rows):
    return "\n".join(["| " + " | ".join(headers) + " |",
                      "| " + " | ".join("---" for _ in headers) + " |"] +
                     ["| " + " | ".join(str(x).replace("|", "/") for x in row) + " |" for row in rows])

labels = {r["script"]: i+1 for i, r in enumerate(active)}
catalog = table(["ID", "Implementation", "Primary audit"], [
    [labels[r["script"]], f'`{r["script"]}`', r["audit"]] for r in active])
summary = table(["ID", "Padded", "Applicable", "Impl.", "Bio.", "Repro.", "N/A weight"], [
    [labels[r["script"]], f'{r["overall"]:.1f}', f'{r["overall_app"]:.1f}',
     f'{r["impl_app"]:.1f}', f'{r["bio_app"]:.1f}', f'{r["repro"]:.1f}',
     sum(weights[k] for k in r["na"])] for r in active])
detail = table(["ID", "MF", "SM", "PE", "MV", "ST", "CT", "RP"], [
    [labels[r["script"]]] + [
        str(r["scores"][d["id"]]) + ("*" if d["id"] in r["na"] else "") for d in dims] for r in active])
pairtable = table(["Implementation ID", "Primary checkpoint", "Secondary minus primary"], [
    [labels.get(r["script"], "historical"), r["checkpoint"], f'{r["delta"]:+.2f}'] for r in matches])
historytable = table(["Audit", "Role", "Script ID", "Padded"], [
    [r["audit"], "second" if r["role"] == "second_assessor" else "primary",
     labels.get(r["script"], "superseded"), f'{r["overall"]:.1f}'] for r in history])
rubrictable = table(["Code", "Criterion", "Weight"], [
    [code, d["name"], d["weight"]] for code, d in zip(["MF","SM","PE","MV","ST","CT","RP"], dims)])
today = datetime.date.today().isoformat()
text = f"""---
title: "MorphoEval: A Pilot Case Study in Auditing Morphology Reproductions"
subtitle: "Reconciled submission draft — not yet submitted"
author: "Joel Dietz"
date: "{today}"
abstract: |
  Morphology software can produce plausible images while implementing a source model incorrectly or lacking empirical validation. MorphoEval records criterion-referenced assessments of such software using seven weighted dimensions and evidence-linked audit records. This pilot reports {len(active)} active evaluated implementations and one superseded implementation from {len(audits)} audit files, comprising {len(primary)} primary and {len(secondary)} second-assessor passes. Implementation fidelity, biological/empirical validation and reproducibility are reported separately. Scores are uncalibrated judgments, not probabilities of scientific truth. Results are recalculated from a frozen repository snapshot; no simulations were rerun for this paper build. The study documents an auditable assessment workflow and its limitations rather than establishing general evaluator validity.
---

# Scope and research question

Can structured, versioned assessments make discrepancies between biological-form software, its source models and empirical evidence easier to inspect? MorphoEval addresses this question as a pilot case study within a single author's repository, not as a representative benchmark of the field.

The paper concerns **our implementations**, not a numerical verdict on whether the source theories are true. A faithful implementation may reproduce an inadequate biological model. Conversely, an illustrative analogue can be useful without faithfully implementing the source equations. A data decoder replays an encoding rather than explaining the mechanism that generated the data.

The frozen source is `fractastical/morpholib`, revision `{SHA[:20]}` / `{SHA[20:]}` (concatenate these two segments for the full commit identifier). The release snapshot is distinct from the earlier code checkpoints stored in individual audits. No original scores or immutable nanopublications were changed during preparation.

# Corpus and selection

The repository records {len(active)} active evaluated implementations, one superseded implementation, {len(audits)} audit files and {len(history)} evaluated script-level passes. These quantities are not interchangeable. An audit may contain multiple scripts, and one script may have several revisions or assessors. The corpus is convenience-selected and author-maintained, with heterogeneous roles: model reproductions, formal-data decoders and empirical-claim analyses.

Current primary results use the most recent primary audit for each script, ordered by audit date and identifier as in the repository's report builder. Secondary assessments do not overwrite primary results. The table below enumerates the evaluated corpus; it makes no claim that every repository script has been assessed.

{catalog}

# Rubric and score semantics

The unchanged rubric is version **0.1.0**. Each criterion is scored from 0 to 100. These are uncalibrated, criterion-referenced ratings: a score of 80 is not an 80% probability of fidelity or truth.

{rubrictable}

Model-implementation fidelity combines MF and PE (weight 30). Biological/empirical validation combines SM and MV (weight 40). Reproducibility combines ST, CT and RP (weight 30). Their separation matters: visual similarity to an author's illustration is not held-out specimen validation, and source-code traceability is not evidence that a mechanism is biologically correct.

The historical overall is the weighted mean with inapplicable criteria assigned 50. We also report a weighted mean over applicable criteria alone. With inapplicable weight fraction $a$, the relationship is

$$S_{{padded}}=(1-a)S_{{applicable}}+50a.$$

Thus padding with 50 is **not mathematically neutral**: it pulls ratings toward 50. Applicable-only means remove that numerical effect but still compare different evidence coverage. An asterisk in the dimension table marks an inapplicable criterion. No ranking is a calibrated measure of biological validity.

# Evidence and assessment workflow

The repository stores audit YAML records identifying the script, code checkpoint, assessor label, per-dimension ratings and evidence. Associated measurement files and generated RDF graphs provide additional provenance. Historical claims of execution, specimen matching and model behavior belong to those audit records; the present build did not independently rerun them.

For this release, checks verified the seven score keys, numeric ranges, rubric version, weight total and baseline-50 values for inapplicable criteria. Tables and aggregates were regenerated from the records. Recorded assessor identifiers were retained as provenance labels, not independently authenticated vendor attestations. The source archive preserves the audit evidence for further scrutiny.

There are {len(covered)} active implementations with at least one standalone second-assessor record somewhere in their history. This does **not** imply independent assessment of every latest code checkpoint. Builder involvement, blinding and access to prior opinions are reported in audit metadata; those conditions were not independently reconstructed for this release.

# Results

## Current primary scores

Rows follow the repository's padded-score ordering. Impl. and Bio. are applicable-only sub-axis means. Repro. is the three-criterion weighted mean. Readers should inspect coverage and the separate axes rather than interpret overall rank as scientific truth.

{summary}

## Per-dimension results

{detail}

The observed variation is descriptive of this curated repository. It is not an estimate of performance on a random sample of scientific software. A higher primary score can reflect remediation, new evidence, a changed checkpoint or assessor judgment; those causes are not isolated by the ranking.

# Second-assessor comparisons

Of {len(secondary)} second-assessor passes, {len(matches)} have exactly one primary pass with the same script and identical recorded checkpoint identifier. The following differences are arithmetic comparisons of padded ratings, not proof of test-retest reliability or assessor correctness. Full commit identity, identical accessible evidence and successful blinding require additional verification. Records without an unambiguous exact checkpoint match are not included in this table.

{pairtable}

This conservative comparison deliberately does not repeat a corpus-wide correlation between latest primary scores and older secondary assessments. Comparing different software revisions would mix assessment disagreement with changes to the implementation. Cross-model agreement alone would not establish correctness in any event.

# Nanopublications and provenance

The pinned repository contains {manifest_count} local publication manifests recording {len(prod)} distinct URIs labelled as production publications, including historical versions. These are **manifest-derived counts**, not a live network census. This release does not independently verify current remote availability, signatures or the number of active supersession heads.

The current generator still serializes rescaled rubric ratings through probability-named predicates such as `pk:hasProbability` and `pk:weightOfEvidence`. The accompanying narrative explicitly calls them uncalibrated scores, but the machine-readable names remain a semantic risk. The proposed `pk:hasScore` migration is not represented here as completed. Historic published graphs must be preserved; a migration should publish explicit superseding assessments, with governed-template validation.

Cryptographic signatures can establish attribution and integrity of a statement; they cannot establish its scientific correctness. A checkpoint or file hash likewise identifies an artifact, not the validity of its claims.

# Limitations and release readiness

This is a self-selected, author-associated pilot corpus, with no independent human gold standard or demonstrated probability calibration. The audit records mix modeling tasks, fitted outputs, empirical comparisons and illustrative reconstructions. Not all checkpoints have matched secondary assessments. We did not rerun simulations, retrieve external datasets, reproduce morphometric measurements, authenticate model identities, resolve every citation or recheck all historical code-line evidence.

The paper therefore supports a reproducible *record of assessment* rather than a certificate that the implementations or source biological hypotheses are correct. The probability-named RDF serialization remains an explicit limitation. A comprehensive scientific validation study would require frozen matched evidence packets, independent human checks, repeated assessments and held-out specimens where appropriate.

This document is a **submission draft**. The original long-form repository manuscript is preserved in the source snapshot for comparison but contains descriptions that predate newer audits; its hard-coded totals and blanket independence claims are not used as current results here.

# Availability, licensing and conflicts

Repository: <https://github.com/fractastical/morpholib/tree/{SHA}>. Audit inputs are under `morphoeval/audits/`; rubric definitions are in `morphoeval/rubric.yaml`; generated graphs are under `morphoeval/kg/`. A machine-readable corpus snapshot, this manuscript, a selected source/evidence archive, release builder and SHA-256 manifest accompany the PDF. The archive is not the complete repository: it omits third-party specimen imagery, raw dataset payloads and rendered animations. Rebuilding from the pinned Git checkout is documented separately.

The repository's top-level software license is MIT. Dataset, image and publication records may carry their own licenses; the software license does not automatically relicense third-party material. Individual audit records declare their publication license. Redistribution rights must be checked before irreversible archival publication.

The author maintains the software and evaluation records being studied. This affiliation and the corpus-selection process limit independence. The paper reports no new independent experimental execution.

# References and source documents

1. MorphoEval rubric, version 0.1.0. `morphoeval/rubric.yaml`, at the pinned repository revision.
2. MorphoEval primary and second-assessor audit records. `morphoeval/audits/`, at the pinned revision. These records contain source-paper citations and evidence locators.
3. MorphoEval graph generator and governed-template documentation. `morphoeval/build_morphoeval_kg.py` and `morphoeval/README.md`, at the pinned revision.
4. MorphoEval report source and historical narrative. `morphoeval/report/`, at the pinned revision.
5. BioEval, related evaluation framework: <https://doi.org/10.5281/zenodo.20567719>.
6. NeuroEval, related evaluation framework: <https://doi.org/10.5281/zenodo.20622878>.

# Appendix: audit-pass inventory

“Second” means the record is tagged `second_assessor`, not that independence has been externally verified. Padded scores use the historical aggregation convention.

{historytable}
"""
(OUT / "MorphoEval-Reproducibility-Report.md").write_text(text)
(OUT / "release-header.tex").write_text(
    "\\usepackage{longtable,booktabs,array,etoolbox}\n"
    "\\setlength{\\emergencystretch}{4em}\n"
    "\\AtBeginEnvironment{longtable}{\\footnotesize}\n")
subprocess.run(["pandoc", str(OUT / "MorphoEval-Reproducibility-Report.md"),
                "-o", str(OUT / "MorphoEval-Reproducibility-Report.pdf"),
                "--pdf-engine=tectonic", "-V", "geometry:margin=22mm", "-V", "fontsize=10pt",
                "-V", "mainfont=DejaVu Serif", "-V", "monofont=DejaVu Sans Mono",
                "-H", str(OUT / "release-header.tex"), "--number-sections", "--toc"], check=True)
archive = OUT / f"morphoeval-review-source-{SHA[:12]}.zip"
paths = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
included = []
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
    for name in paths:
        p = ROOT / name
        # Preserve text/code audit provenance; do not redistribute third-party
        # specimen photos, raw datasets or historical large rendered animations.
        if not name or not p.is_file() or p.suffix.lower() not in {".py", ".yaml", ".json", ".md", ".tex", ".cff", ".ttl", ".trig", ".mjs", ".txt"}:
            continue
        if name.startswith(("morphoeval/", "thompson/", "sorting-morphogenesis/")) or "/" not in name and not name.startswith(".env"):
            z.write(p, f"morpholib/{name}")
            included.append(name)
    z.write(ROOT / "LICENSE", "morpholib/LICENSE")
    for name in ["MorphoEval-Reproducibility-Report.md", "corpus-snapshot.json", "release-header.tex"]:
        z.write(OUT / name, "submission/" + name)
    z.write(__file__, "submission/build_morphoeval_release.py")
(OUT / "source-inventory.json").write_text(json.dumps(included, indent=2))
metadata = dict(
    title="MorphoEval: A Pilot Case Study in Auditing Morphology Reproductions",
    upload_type="publication", publication_type="report", version="0.1.0",
    publication_date=today, creators=[{"name": "Dietz, Joel", "orcid": "0009-0007-4948-9192"}],
    description=f"<p>Submission draft of a criterion-referenced audit-record study at repository commit {SHA}. The corpus contains {len(active)} active evaluated implementations and one superseded implementation, with {len(primary)} primary and {len(secondary)} second-assessor passes across {len(audits)} audit files. Rubric version 0.1.0 is unchanged. Tables are regenerated from frozen records; simulations and empirical measurements were not independently rerun. Scores are uncalibrated ratings, not probabilities. Fidelity, biological validation and reproducibility are distinguished; applicable-only and baseline-50 padded scores are both reported. Publication-manifest counts are offline records, not a live network verification. Probability-named RDF predicates remain a disclosed limitation. The package includes the PDF, corpus snapshot and a selected source/evidence archive, not the full repository or external datasets.</p>",
    access_right="open", license="mit-license", language="eng",
    keywords=["morphology", "research software evaluation", "reproducibility", "nanopublications", "pilot study"],
    related_identifiers=[dict(identifier=f"https://github.com/fractastical/morpholib/tree/{SHA}",
                              relation="isSupplementTo", scheme="url", resource_type="software")])
metadata["description"] += "<p>License scope: the MIT designation applies to repository software. Included audit and nanopublication records retain their individually declared licenses, including CC BY 4.0 where stated. Third-party specimen images, raw dataset payloads and rendered animations are excluded from this selected archive. No third-party material is relicensed by the deposit metadata.</p>"
(OUT / "zenodo-metadata.json").write_text(json.dumps({"metadata": metadata}, indent=2))
(OUT / "BUILD-README.txt").write_text(f"""Review-only submission package. Nothing has been submitted or published.
Source revision: {SHA}
The selected source archive is not a complete repository export.
Rebuild in this workspace with:
  git -C generated-artifacts/morpholib checkout {SHA}
  python3 scripts/build_morphoeval_release.py
Requires Python PyYAML and the report builder's import dependencies, Pandoc,
Tectonic, and DejaVu Serif / DejaVu Sans Mono fonts. The generated PDF includes
the build date; font/TeX differences may change PDF bytes without changing scores.
The release builder is included in submission/ inside the source zip.
For a fresh workspace, clone https://github.com/fractastical/morpholib into
generated-artifacts/morpholib, checkout the pinned revision, and place the builder
at scripts/build_morphoeval_release.py. No external simulation execution is needed.
Tables validate score keys/ranges, rubric version, weights, and N/A=50.
The original upstream manuscript is archived unchanged for provenance; use the
reconciled submission manuscript for current counts and claims.
Before publication: confirm author approval, licenses for selected evidence files,
Opus review result, and Zenodo availability. Metadata is a draft, not a DOI record.
""")
manifest = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in OUT.iterdir() if p.is_file() and p.name != "SHA256SUMS.json"}
(OUT / "SHA256SUMS.json").write_text(json.dumps(manifest, indent=2))
print(json.dumps({k: snapshot[k] for k in ["release_commit", "audits", "primary_passes", "second_assessor_passes", "active_scripts", "standalone_second_assessor_coverage"]}, indent=2))
