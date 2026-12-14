"""Build a license-scoped upload package; never contacts or publishes to Zenodo."""
import hashlib
import json
from pathlib import Path
import shutil
import zipfile

BASE = Path(__file__).resolve().parents[1]
SOURCE = BASE / "generated-artifacts/morphoeval-release"
OUT = BASE / "generated-artifacts/morphoeval-zenodo-draft"
OUT.mkdir(parents=True, exist_ok=True)
digest = lambda data: hashlib.sha256(data).hexdigest()
manifest = json.loads((SOURCE / "SHA256SUMS.json").read_text())
for name, expected in manifest.items():
    if digest((SOURCE / name).read_bytes()) != expected:
        raise ValueError(f"Source checksum mismatch: {name}")

archive = next(SOURCE.glob("morphoeval-review-source-*.zip"))
inventory = []
with zipfile.ZipFile(archive) as src, zipfile.ZipFile(
    OUT / "MorphoEval-evaluation-evidence.zip", "w", zipfile.ZIP_DEFLATED
) as dest:
    license_text = src.read("morpholib/LICENSE").decode()
    assert "CC BY 4.0" in license_text and "MIT License" in license_text
    for name in src.namelist():
        data = src.read(name)
        rule = None
        if name == "morpholib/LICENSE":
            rule = ("MIT / CC-BY-4.0 scope notice", "Repository license and scope notes")
        elif name.startswith(("morpholib/morphoeval/audits/",
                              "morpholib/morphoeval/kg/",
                              "morpholib/morphoeval/report/")):
            rule = ("CC-BY-4.0", "Explicit coverage in morpholib/LICENSE scope notes")
        elif name.startswith("morpholib/morphoeval/vendor/"):
            if b"https://creativecommons.org/licenses/by/4.0/" in data:
                rule = ("CC-BY-4.0", "License URI in the file; original attribution retained")
        elif name.startswith("morpholib/morphoeval/") and name.count("/") == 2:
            rule = ("MIT", "Repository software license; original file unchanged")
        elif name == "submission/build_morphoeval_release.py":
            rule = ("MIT", "Release tooling authored for this submission; MIT notice in archive")
        if rule:
            dest.writestr(name, data)
        inventory.append({
            "file": name, "sha256": digest(data),
            "included": bool(rule),
            "license": rule[0] if rule else None,
            "basis": rule[1] if rule else
            "Excluded: not needed for the evaluation-evidence bundle; no redistribution conclusion",
        })
    notes = """LICENSE AND ATTRIBUTION
Source: https://github.com/fractastical/morpholib
Frozen revision: 9cbeb575488e97f105304952a04c5cca544102ad
Copyright (c) 2026 Joel Dietz; original MIT notice preserved at morpholib/LICENSE.
Audit records, generated graphs and upstream report: CC BY 4.0 per the
repository LICENSE scope notes. Vendored ontology/templates: CC BY 4.0
as declared inside each file. Their creator/provenance statements are retained.
License: https://creativecommons.org/licenses/by/4.0/
Software tools retain MIT. No included upstream files were modified.
The reconciled report and corpus summary are derived from these records;
counts and narrative were reconciled, not simulations rerun or scores changed.
The report is offered under CC BY 4.0; this does not relicense MIT tools.
This bundle excludes scientific implementation scripts, run logs, datasets,
specimen imagery and animations. Use the pinned repository for those.
This is a declared-license review, not independent verification of authorship
or a warranty that every upstream contribution has cleared third-party rights.
"""
    dest.writestr("ATTRIBUTION-AND-LICENSES.txt", notes)
    dest.writestr("LICENSE-INVENTORY.json", json.dumps(inventory, indent=2))

(OUT / "license-review.json").write_text(json.dumps({
    "basis": "File-by-file declared-license classification, not legal certification",
    "source_archive_sha256": digest(archive.read_bytes()),
    "included": sum(row["included"] for row in inventory),
    "excluded": sum(not row["included"] for row in inventory),
    "files": inventory,
}, indent=2))
(OUT / "ATTRIBUTION-AND-LICENSES.txt").write_text(notes)
for name in ("MorphoEval-Reproducibility-Report.pdf",
             "MorphoEval-Reproducibility-Report.md", "corpus-snapshot.json",
             "opus-review.json", "opus-review-inputs.json", "BUILD-README.txt"):
    shutil.copyfile(SOURCE / name, OUT / name)
metadata = json.loads((SOURCE / "zenodo-metadata.json").read_text())
m = metadata["metadata"]
m["license"] = "cc-by-4.0"
m["description"] = m["description"].split("<p>License scope:")[0]
m["description"] += (
    "<p>License scope: the report and audit evidence are CC BY 4.0. "
    "Evaluation software retains its MIT license. Original attribution and "
    "license notices are retained in the evidence archive and accompanying "
    "file-level inventory. Scientific implementation scripts, run logs, raw "
    "datasets, specimen imagery and animations are excluded from this archive. "
    "No new assessments or simulations were run for this report.</p>"
)
(OUT / "zenodo-metadata.json").write_text(json.dumps(metadata, indent=2))
(OUT / "UPLOAD-INSTRUCTIONS.txt").write_text("""DRAFT ONLY — NOT SUBMITTED OR PUBLISHED
The automated account lookup was blocked by Zenodo HTTP 403 (network restriction).
No draft was created, no files uploaded, and no existing records could be checked.
Before uploading, sign in to Zenodo and check your uploads for an existing
MorphoEval/Morpholib report. Reuse its appropriate draft/version rather than
creating a duplicate. Do not publish without owner approval.
Metadata is in zenodo-metadata.json. The PDF's date is its original build date,
not evidence of publication. The report remains a submission draft.
Upload the PDF, corpus snapshot, evaluation-evidence ZIP, license inventory and
attribution notice. The manuscript and reviews are optional supplementary files.
The PDF was not changed: its previously recorded content review still applies.
This is a selected evidence bundle, not the full scientific software repository.
The original upstream report inside the archive is preserved for provenance;
the separate reconciled PDF is the submission manuscript.
""")
for name in ("draft-metadata-review.json",):
    (OUT / name).unlink(missing_ok=True)
print(json.dumps({"included": sum(row["included"] for row in inventory),
                  "excluded": sum(not row["included"] for row in inventory),
                  "output": str(OUT)}, indent=2))
