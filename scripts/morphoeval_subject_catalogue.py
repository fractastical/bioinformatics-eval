"""Build a subject catalogue from the frozen graph, without choosing latest scores."""
import csv
import io
import json
from collections import defaultdict
from pathlib import Path


def build_catalogue(graph_dir: Path, revision: str):
    rows = json.loads((graph_dir / "overall-assessments.json").read_text())
    tree = json.loads((graph_dir / "tree.json").read_text())
    assert tree["sha"] == revision
    paths = {entry["path"] for entry in tree["tree"]}
    groups = defaultdict(list)
    for row in rows:
        groups[row["claim"]].append(row)
    assert len(groups) == 118 and len(rows) == 327
    text = [
        "# Evaluation subjects and linked reports",
        "",
        "The catalogue below lists all 118 distinct evaluated claims in the frozen "
        "graph, rather than using campaign counts as a substitute for evaluation "
        "results. Subjects are implementations or analysis claims, not necessarily "
        "individual papers. Display names expand the graph's claim identifiers; "
        "the accompanying CSV preserves the full source labels.",
        "",
        "Each score below is a clickable link to the corresponding assessment "
        "report at the pinned repository revision. Multiple scores preserve "
        "revisions and assessor disagreements: they are not independent replicates "
        "or a ranking of current implementations. Scores are shown in audit-directory "
        "order, not verified supersession order; no score is designated the latest "
        "or preferred result. Values are recorded overall ratings on a 0–100 scale, "
        "not newly calculated or independently validated results.",
        "",
        "The companion **MorphoEval-subject-assessments.csv** provides a row for "
        "each of the 327 assessments, including full claim label, assessor, audit "
        "directory, report URL, score, source graph and checkpoint context. The "
        "existing dimension-level tables provide all seven component ratings. "
        "An asterisk marks the two legacy assessments whose claim association "
        "was inferred rather than explicitly linked in the graph. All linked "
        "REPORT.md paths were checked against the frozen repository tree; report "
        "contents have not all been independently re-reviewed.",
        "",
        "| Subject | Recorded overall scores (each links to its report) |",
        "|:--|:--|",
    ]
    detailed = []
    for number, (claim, assessments) in enumerate(sorted(groups.items(), key=lambda item: item[0].rsplit("/", 1)[-1]), 1):
        name = claim.rsplit("/", 1)[-1].removeprefix("morphoeval-").replace("-", " ")
        name = name[0].upper() + name[1:]
        links = []
        for row in sorted(assessments, key=lambda r: (r["audit_directory"], r["assessor"], r["assessment"])):
            path = f"morphoeval/kg/{row['audit_directory']}/REPORT.md"
            assert path in paths, path
            url = f"https://github.com/fractastical/morpholib/blob/{revision}/{path}"
            inferred = row["claim_link_basis"] != "explicit hasAssessment"
            score = f"{row['score_0_100']:.1f}" + ("*" if inferred else "")
            links.append(f"[{score}]({url})")
            detailed.append({"subject_number": number, "subject": name,
                             **row, "report_url": url})
        text.append(f"| {number}. {name} | {', '.join(links)} |")
    text.extend(["", "\\newpage", ""])
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=list(detailed[0]))
    writer.writeheader()
    writer.writerows(detailed)
    return "\n".join(text), buffer.getvalue()
