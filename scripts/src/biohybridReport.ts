/**
 * BioHybridEval report + records builder.
 *
 * Reads scripts/biohybrideval/results/*.json (written by biohybridEval.ts),
 * validates the corpus (every subject present, current rubric, all seven
 * dimensions numeric, overall recomputes) and HARD-ERRORS otherwise. Emits:
 *   - scripts/biohybrideval/biohybrideval-assessments.{csv,json}
 *   - scripts/biohybrideval/kg/<slug>.ttl  (ProbKnow-style assessment graphs;
 *     local only, NOT published to any nanopublication network)
 *   - generated-artifacts/biohybrideval/BioHybridEval-Report.pdf
 *
 * Run: pnpm --filter @workspace/scripts run biohybrid-report
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import type { PipelineResult } from "@workspace/eval-core";
import { BIOHYBRID_CONFIG, BIOHYBRID_RUBRIC_VERSION, CONTENT_KEY, REPRO_KEYS } from "./biohybrid/config.js";
import { CORPUS, DIRECTORY_CHECKED_AT, DIRECTORY_URL, PINNED_ON, type Subject } from "./biohybrid/corpus.js";
import type { InputMeta } from "./biohybridEval.js";
import { ratingsChart, dimensionHeatmap, crossModelScatter, type ChartRow } from "./biohybrid/charts.js";
import type { ValidationFile } from "./biohybridValidate.js";
import { makeCiter } from "./biohybrid/references.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const RESULT_DIR = path.join(ROOT, "scripts/biohybrideval/results");
const REC_DIR = path.join(ROOT, "scripts/biohybrideval");
const VALIDATION_FILE = path.join(ROOT, "scripts/biohybrideval/biohybrideval-validation.json");
const PDF_OUT = path.join(ROOT, "generated-artifacts/biohybrideval/BioHybridEval-Report.pdf");
const REPORT_DATE = "2026-12-19";
const REPORT_EDITION = "0.1.3";
// Concept DOI of the published Zenodo record series (resolves to the newest version).
const CONCEPT_DOI = "10.5281/zenodo.25131011";
const SOURCE_REPO = "https://github.com/fractastical/bioinformatics-eval";
// Set by the Zenodo deposit script, which reserves the version DOI before building the report.
const VERSION_DOI = process.env.BIOHYBRID_REPORT_DOI || null;
const CODE_COMMIT = process.env.BIOHYBRID_CODE_COMMIT || null;
const NS = "https://w3id.org/biohybrideval/";
const PK = "https://w3id.org/probknow/ontology/";

interface Result extends PipelineResult {
  subject: Subject;
  input: InputMeta;
  inputSha256: string;
  model: string;
  scoredAt: string;
}

interface Row {
  r: Result;
  s: Subject;
  dims: Record<string, number>;
  overall: number;
  rep: number;
  func: number;
  group: "A" | "B";
}

// PDFKit standard fonts are WinAnsi-only: map common non-WinAnsi glyphs to ASCII.
function ascii(t: string): string {
  return t
    .replace(/[\u2248]/g, "~").replace(/[\u2212]/g, "-").replace(/[\u0394]/g, "delta ")
    .replace(/[\u2264]/g, "<=").replace(/[\u2265]/g, ">=").replace(/[\u2192]/g, "->")
    .replace(/[\u00b5\u03bc]/g, "u").replace(/[\u00b1]/g, "+/-")
    .replace(/[^\x00-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u2022\u00d7]/g, "?");
}

async function loadRows(): Promise<Row[]> {
  const rows: Row[] = [];
  const errors: string[] = [];
  for (const s of CORPUS) {
    let r: Result;
    try {
      r = JSON.parse(await readFile(path.join(RESULT_DIR, `${s.slug}.json`), "utf8")) as Result;
    } catch {
      errors.push(`${s.slug}: result missing`);
      continue;
    }
    if (r.rubricVersion !== BIOHYBRID_RUBRIC_VERSION) errors.push(`${s.slug}: rubric ${r.rubricVersion}`);
    if (r.subject.commit !== s.commit) errors.push(`${s.slug}: scored commit differs from corpus pin`);
    const dims: Record<string, number> = {};
    let overall = 0;
    for (const d of BIOHYBRID_CONFIG.dimensions) {
      const v = r.scores.dimensionScores[d.key];
      if (typeof v !== "number" || !Number.isFinite(v)) errors.push(`${s.slug}: ${d.key} not numeric`);
      dims[d.key] = v;
      overall += v * d.weight;
    }
    if (Math.round(overall) !== r.scores.overallScore) errors.push(`${s.slug}: overall ${r.scores.overallScore} != recomputed ${overall.toFixed(1)}`);
    const repW = REPRO_KEYS.reduce((a, k) => a + BIOHYBRID_CONFIG.dimensions.find((d) => d.key === k)!.weight, 0);
    const rep = REPRO_KEYS.reduce((a, k) => a + dims[k] * BIOHYBRID_CONFIG.dimensions.find((d) => d.key === k)!.weight, 0) / repW;
    const group = r.input.textSourceUsed === "pmc" || r.input.textSourceUsed === "arxiv" ? "A" : "B";
    rows.push({ r, s, dims, overall, rep, func: dims[CONTENT_KEY], group });
  }
  if (errors.length) throw new Error(`Corpus validation failed:\n${errors.join("\n")}`);
  return rows;
}

/** Scorer-validation results must be complete and match the canonical inputs; hard-error otherwise. */
async function loadValidation(rows: Row[]): Promise<ValidationFile> {
  let v: ValidationFile;
  try {
    v = JSON.parse(await readFile(VALIDATION_FILE, "utf8")) as ValidationFile;
  } catch {
    throw new Error(`Scorer validation missing: run biohybrid-validate to produce ${VALIDATION_FILE}`);
  }
  const errors: string[] = [];
  if (!v.complete) errors.push("validation run is incomplete");
  if (v.rubricVersion !== BIOHYBRID_RUBRIC_VERSION) errors.push(`validation rubric ${v.rubricVersion}`);
  if (v.subjects.length !== v.subset.length || v.subjects.length < 3) errors.push(`validation covers ${v.subjects.length}/${v.subset.length} subjects`);
  for (const sv of v.subjects) {
    const row = rows.find((r) => r.s.slug === sv.slug);
    if (!row) { errors.push(`${sv.slug}: not in corpus`); continue; }
    if (row.r.inputSha256 !== sv.inputSha256) errors.push(`${sv.slug}: validated input hash differs from canonical result`);
    for (const k of [...BIOHYBRID_CONFIG.dimensions.map((d) => d.key), "overall"]) {
      const st = sv.stats[k];
      if (!st || st.primary.n !== v.primaryRuns || st.cross.n !== v.crossRuns) errors.push(`${sv.slug}: ${k} trial counts wrong`);
    }
  }
  if (errors.length) throw new Error(`Scorer validation check failed:\n${errors.join("\n")}`);
  return v;
}

const DIM_SHORT: Record<string, string> = {
  materialDataScore: "Mat", resolvabilityScore: "Res", codeDesignScore: "Code",
  traceabilityScore: "Trace", constructSpecScore: "Spec", reproPackageScore: "Pkg", performanceRigorScore: "Func",
};

// ---------------------------------------------------------------- records
function csvCell(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const ttlStr = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;

async function writeRecords(rows: Row[]) {
  await mkdir(path.join(REC_DIR, "kg"), { recursive: true });
  const flat = rows.map(({ r, s, dims, overall, rep, func, group }) => ({
    slug: s.slug, repository: s.repo, commit: s.commit, repository_url: `https://github.com/${s.repo}/tree/${s.commit}`,
    lab: s.lab, researchers: s.researchers.join("; "), paper_title: s.paperTitle ?? "", paper_doi: s.paperDoi ?? "",
    evidence_basis: r.input.textSourceUsed, group, input_sha256: r.inputSha256, input_chars: r.input.chars,
    rubric_version: r.rubricVersion, model: r.model, scored_at: r.scoredAt,
    ...Object.fromEntries(BIOHYBRID_CONFIG.dimensions.map((d) => [d.key, dims[d.key]])),
    overall: Number(overall.toFixed(2)), reproducibility: Number(rep.toFixed(2)), function_rigor: func,
    accessions_found: r.accessions.length, accessions_resolved: r.accessions.filter((a) => a.resolved).length,
    evidence_items: r.evidenceItems.length,
    result_file: `scripts/biohybrideval/results/${s.slug}.json`, graph_file: `scripts/biohybrideval/kg/${s.slug}.ttl`,
  }));
  const cols = Object.keys(flat[0]);
  await writeFile(path.join(REC_DIR, "biohybrideval-assessments.csv"),
    [cols.join(","), ...flat.map((f) => cols.map((c) => csvCell((f as Record<string, unknown>)[c])).join(","))].join("\n") + "\n");
  await writeFile(path.join(REC_DIR, "biohybrideval-assessments.json"), JSON.stringify(flat, null, 2));

  for (const { r, s, dims, overall } of rows) {
    const claim = `${NS}claim/${s.slug}`;
    const lines = [
      `@prefix pk: <${PK}> .`, `@prefix prov: <http://www.w3.org/ns/prov#> .`,
      `@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .`, `@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .`, ``,
      `<${claim}> a pk:Claim ;`,
      `  rdfs:label ${ttlStr(`${s.repo} at ${s.commit.slice(0, 10)} is a reproducible, quantitatively validated biohybrid research artifact`)} ;`,
      `  pk:context ${ttlStr(`https://github.com/${s.repo}/tree/${s.commit}`)} ;`,
      ...(s.paperDoi ? [`  pk:context ${ttlStr(`https://doi.org/${s.paperDoi}`)} ;`] : []),
      ...BIOHYBRID_CONFIG.dimensions.map((d) => `  pk:hasAssessment <${claim}/assessment/${d.key}> ;`),
      `  pk:hasAssessment <${claim}/assessment/overall> .`, ``,
    ];
    const assess = (key: string, label: string, score: number) => [
      `<${claim}/assessment/${key}> a pk:Assessment ;`,
      `  pk:assessmentType ${ttlStr(`biohybrideval/${BIOHYBRID_RUBRIC_VERSION}/${key}`)} ;`,
      `  rdfs:label ${ttlStr(label)} ;`,
      `  pk:hasScore "${(score / 100).toFixed(4)}"^^xsd:decimal ;`,
      `  pk:assessedBy ${ttlStr(r.model)} ;`,
      `  prov:wasAttributedTo ${ttlStr(`BioHybridEval ${BIOHYBRID_RUBRIC_VERSION} pipeline (${r.model})`)} ;`,
      `  prov:used ${ttlStr(`input sha256 ${r.inputSha256}`)} ;`,
      `  prov:generatedAtTime "${r.scoredAt}"^^xsd:dateTime .`, ``,
    ];
    for (const d of BIOHYBRID_CONFIG.dimensions) lines.push(...assess(d.key, d.label, dims[d.key]));
    lines.push(...assess("overall", "Weighted overall rating (uncalibrated; not a probability)", overall));
    await writeFile(path.join(REC_DIR, "kg", `${s.slug}.ttl`), lines.join("\n"));
  }
}

// ---------------------------------------------------------------- PDF
const INK = "#111418", MUTED = "#5b6470", RULE = "#c8ced6", HEAD = "#1a2230", LINK = "#1f4e99";
const MARGIN = 60;
const SERIF = "Times-Roman", SERIF_B = "Times-Bold", SERIF_I = "Times-Italic", SANS = "Helvetica", SANS_B = "Helvetica-Bold";

type Doc = PDFKit.PDFDocument;
const W = (d: Doc) => d.page.width - MARGIN * 2;
function ensure(d: Doc, h: number) { if (d.y + h > d.page.height - MARGIN - 20) d.addPage(); }
function h1(d: Doc, t: string) { ensure(d, 50); d.moveDown(0.7); d.font(SERIF_B).fontSize(13).fillColor(HEAD).text(ascii(t), MARGIN, d.y); d.moveDown(0.3); }
function h2(d: Doc, t: string) { ensure(d, 40); d.moveDown(0.4); d.font(SERIF_B).fontSize(11).fillColor(HEAD).text(ascii(t), MARGIN, d.y, { width: W(d) }); d.moveDown(0.15); }
function p(d: Doc, t: string, opts: { italic?: boolean; size?: number; color?: string } = {}) {
  d.font(opts.italic ? SERIF_I : SERIF).fontSize(opts.size ?? 10.5).fillColor(opts.color ?? INK)
    .text(ascii(t), MARGIN, d.y, { width: W(d), align: "justify", lineGap: 2 });
  d.moveDown(0.4);
}
function bullets(d: Doc, items: string[], size = 9.8) {
  for (const it of items) {
    ensure(d, 24);
    d.font(SERIF).fontSize(size).fillColor(INK).text(ascii(`\u2022  ${it}`), MARGIN + 8, d.y, { width: W(d) - 8, lineGap: 1.5 });
    d.moveDown(0.15);
  }
  d.moveDown(0.25);
}
function link(d: Doc, label: string, url: string, size = 9) {
  d.font(SANS).fontSize(size).fillColor(LINK).text(ascii(label), MARGIN, d.y, { width: W(d), link: url, underline: false });
  d.fillColor(INK);
}

function table(d: Doc, headers: string[], rows: string[][], widths: number[], size = 8.4) {
  const total = widths.reduce((a, b) => a + b, 0);
  const scale = W(d) / total;
  const ws = widths.map((w) => w * scale);
  const leftCols = headers[0] === "#" ? 2 : 1;
  const drawRow = (cells: string[], bold: boolean): void => {
    d.font(bold ? SANS_B : SANS).fontSize(size);
    const h = Math.max(...cells.map((c, i) => d.heightOfString(ascii(c), { width: ws[i] - 6 }))) + 6;
    if (d.y + h + 4 > d.page.height - MARGIN - 20) {
      d.addPage();
      if (!bold) drawRow(headers, true);
      d.font(bold ? SANS_B : SANS).fontSize(size);
    }
    const y = d.y;
    let x = MARGIN;
    cells.forEach((c, i) => {
      d.fillColor(bold ? HEAD : INK).text(ascii(c), x + 3, y + 3, { width: ws[i] - 6, align: i < leftCols ? "left" : "center" });
      x += ws[i];
    });
    d.moveTo(MARGIN, y + h).lineTo(MARGIN + W(d), y + h).strokeColor(RULE).lineWidth(0.5).stroke();
    d.y = y + h;
  };
  drawRow(headers, true);
  for (const r of rows) drawRow(r, false);
  d.x = MARGIN;
  d.moveDown(0.6);
}

function firstSentences(t: string, n = 3): string {
  const s = (t || "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z(])/);
  return s.slice(0, n).join(" ").trim();
}
function bulletList(t: string, max: number): string[] {
  return (t || "").split(/\n+/).map((l) => l.replace(/^\s*[-*\u2022\d.)]+\s*/, "").trim()).filter((l) => l.length > 8).slice(0, max);
}
const f1 = (n: number) => n.toFixed(1);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function buildPdf(rows: Row[], v: ValidationFile): Promise<void> {
  const { cite, list: refList } = makeCiter();
  const ranked = [...rows].sort((a, b) => b.overall - a.overall);
  const A = ranked.filter((r) => r.group === "A");
  const B = ranked.filter((r) => r.group === "B");
  const doc = new PDFDocument({ size: "A4", margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN }, bufferPages: true,
    info: { Title: "BioHybridEval: Reproducibility and Function-Validation Ratings for Biohybrid Robotics Code", Author: "Joel Dietz (Project Delphi)" } });
  const out = createWriteStream(PDF_OUT);
  doc.pipe(out);

  // Title
  doc.font(SERIF_B).fontSize(18).fillColor(HEAD).text("BioHybridEval", MARGIN, 80, { width: W(doc), align: "center" });
  doc.moveDown(0.2);
  doc.font(SERIF).fontSize(13).text("Reproducibility and Function-Validation Ratings for Biohybrid Robotics Code and Publications", { width: W(doc), align: "center" });
  doc.moveDown(0.8);
  doc.font(SERIF).fontSize(11).fillColor(INK).text("Joel Dietz", { width: W(doc), align: "center" });
  doc.font(SERIF_I).fontSize(10).fillColor(INK).text("Project Delphi", { width: W(doc), align: "center" });
  doc.moveDown(0.3);
  doc.font(SERIF_I).fontSize(10).fillColor(MUTED).text(`Report edition ${REPORT_EDITION} \u2022 Rubric ${BIOHYBRID_RUBRIC_VERSION} \u2022 ${REPORT_DATE}`, { width: W(doc), align: "center" });
  doc.font(SANS).fontSize(8.5).fillColor(MUTED).text(VERSION_DOI ? `doi:${VERSION_DOI} (this version) \u2022 doi:${CONCEPT_DOI} (all versions)` : `doi:${CONCEPT_DOI} (all versions)`, { width: W(doc), align: "center" });
  // Without a reserved edition DOI, link to the verified archive for the same 20 assessments.
  const recordsUrl = `https://doi.org/${VERSION_DOI || "10.5281/zenodo.25184094"}`;
  doc.font(SANS).fontSize(9).fillColor(LINK).text(`Assessment records: ${recordsUrl}`, MARGIN, doc.y + 3, {width: W(doc), align: "center", link: recordsUrl});
  doc.moveDown(1.2);

  const n = rows.length;
  // Smallest interpretable overall difference: the larger of the test-retest bound (2.8 SD)
  // and twice the between-subject spread of the cross-model gap (order could flip under another model).
  const crossSpread = (() => {
    const d = v.subjects.map((x) => x.stats.overall.crossDelta);
    const m = mean(d);
    return d.length > 1 ? Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / (d.length - 1)) : 0;
  })();
  const minDiff = Math.max(1, Math.ceil(2.8 * v.aggregate.overall.meanTestRetestSD), Math.ceil(2 * crossSpread));
  h1(doc, "Abstract");
  p(doc, `BioHybridEval rates research code from biohybrid robotics and living-machine laboratories, together with the publication each repository accompanies, on seven weighted dimensions. Six dimensions measure transparency and reproducibility: disclosure of biological materials and data, resolvability of datasets and design files, availability of code and design files, traceability from reported results to code, specification of the construct or model, and reproducibility packaging. The seventh, weighted 25%, measures scientific-content rigor: whether the function of the biohybrid system, or of the model used to design it, is quantified and validated against controls or real measurements. The corpus is every distinct repository (${n}) listed in a public directory of biohybrid-robotics researchers, each pinned to an exact commit. ${A.length} subjects were evaluated with the open full text of their associated publication; ${B.length} had no open publication and were evaluated on repository evidence alone. Mean overall rating is ${f1(mean(rows.map((r) => r.overall)))} (range ${f1(ranked[ranked.length - 1].overall)}-${f1(ranked[0].overall)}); mean reproducibility rating ${f1(mean(rows.map((r) => r.rep)))}; mean function-rigor rating ${f1(mean(rows.map((r) => r.func)))}. Ratings are criterion-referenced judgements produced by a language-model pipeline from the supplied evidence. They are not probabilities, and no upstream code was executed. Re-scoring ${v.subjects.length} subjects showed a mean run-to-run SD of ${v.aggregate.overall.meanTestRetestSD.toFixed(1)} points in overall rating with the same model and a mean difference of ${f1(v.aggregate.overall.meanAbsCrossDelta)} points against a second vendor's model; the two models ordered subjects similarly (Pearson r = ${v.aggregate.overall.pearsonPrimaryVsCross ?? "n/a"}), and overall differences below about ${minDiff} points between subjects should not be interpreted.`);

  h1(doc, "1  Corpus");
  p(doc, `Subjects come from the Biohybrids directory ${cite("directory")} (${DIRECTORY_URL}, data checked ${DIRECTORY_CHECKED_AT}), which lists ${24} researchers and their laboratories' public GitHub repositories, compiled from the speaker list of the 2026 biohybrid-robotics conference. The directory lists 21 repository entries; one (the nano-micromotor analysis tool) appears under two researchers, giving ${n} distinct repositories. Each repository was pinned to its default-branch HEAD commit on ${PINNED_ON}. The associated publication was identified from the repository README or description and matched in Europe PMC, Crossref or arXiv ${cite("europepmc", "crossref", "arxiv")}; the basis for each link is recorded in the catalogue. One link (the skeletal-muscle actuator repository) is inferred from the repository description because its README is empty.`);
  p(doc, `Group A (${A.length} subjects): the open full text of the associated publication was available, from PubMed Central (retrieved with NCBI E-utilities ${cite("eutils")}, including NIH author manuscripts) or arXiv. Group B (${B.length} subjects): no associated publication was identified (tools, SDKs, documentation and utilities), or the publication is paywalled; for the ${rows.filter((r) => r.r.input.textSourceUsed === "repo+abstract").length} paywalled papers only the abstract was supplied. The groups are ranked separately because Group B subjects were judged on less evidence.`);

  h1(doc, "2  Method");
  p(doc, "For each subject an evaluation text was assembled: a header stating the repository, pinned commit, laboratory and publication link basis; the repository README, file tree and the first 3,000 characters of up to three leading source files, all read at the pinned commit; then the publication full text, the abstract, or nothing. The text is capped at 50,000 characters and its SHA-256 hash is recorded with every rating so the input can be verified. Publication text is not redistributed.");
  p(doc, `The text then passes through a four-stage pipeline built on claude-sonnet-4-6 ${cite("claude")}. (1) An extraction agent lists evidence items (positive, partial or missing), each with section and quoted span, and candidate identifiers. (2) Live GitHub signals are fetched for the repository from the GitHub API ${cite("github")}: license, releases, tags, dependency manifests, tests and README depth. These reflect the live default branch at scoring time, not the pinned commit. (3) Identifiers found in the text or repository (DOIs, Zenodo records, GEO/SRA/ENA, DANDI, ModelDB and similar) are resolved against their registries (DOIs through Crossref and DataCite ${cite("crossref", "datacite")}). (4) A scoring agent rates the seven dimensions using the rubric guideposts, while a critic agent independently challenges positive evidence and unresolved identifiers; challenges are appended to the gaps. The weighted overall rating is recomputed from the dimension ratings in code rather than taken from the model.`);
  p(doc, "Each subject's canonical rating comes from a single pipeline run; scorer stability was measured separately on a subset (Section 4). The extraction stage reads the first 35,000 characters of the evaluation text and the scoring stage reads the first 20,000, so material late in long papers (for example data-availability statements after the references) can be missed. Ratings therefore reflect the supplied evidence as read by the pipeline.");

  p(doc, `The six transparency dimensions apply the intent of the FAIR principles for research data ${cite("fair")} and research software ${cite("fair4rs")} to biohybrid work: materials, data and design files should be findable and resolvable, and code should be available, versioned and traceable to the results it produces. The seventh dimension is specific to this field.`);
  h2(doc, "Rubric");
  table(doc, ["Dimension", "Weight", "Scores highly when"],
    [
      ["Biological material & data disclosure", "15", "Cell/tissue source, construct counts and raw force/video/trajectory data are deposited with identifiers"],
      ["Dataset/design resolvability", "12", "Cited DOIs, accessions, CAD/mesh links and dataset downloads resolve and match"],
      ["Code, simulation & design-file availability", "12", "Licensed, archived/tagged code with pinned toolchain plus design files needed to rebuild the device"],
      ["Protocol/design-to-code traceability", "15", "Each figure and processing step maps to a script that loads declared inputs"],
      ["Construct, fabrication & model spec clarity", "14", "Scaffold, fabrication, stimulation or model/integrator parameters are fully stated"],
      ["Reproducibility package quality", "7", "Pinned environment, per-figure commands, example inputs and expected outputs"],
      ["Biohybrid function quantification & validation rigor", "25", "Force, speed, lifespan, sim-to-real error or learning are quantified with N, controls and statistics"],
    ], [150, 40, 260]);
  p(doc, "The function dimension has an applicability gate. A tool, SDK, documentation or utility repository that reports no functional result of its own is non-applicable and receives about 50, neither rewarded nor penalized. A tool that validates its own accuracy can score above 50. Videos, single demonstrations or simulations without measured comparison earn nothing on their own. Three ratings are reported for each subject: Reproducibility (dimensions 1-6 renormalized to 100), Function (dimension 7 alone) and Overall (the weighted seven-dimension mean). Function ratings near 50 should be read as 'not applicable or not quantified', not as a middling performance.", { size: 10 });

  h1(doc, "3  Results");
  const head = ["#", "Subject (repository)", "Rep", "Func", "Overall", ...BIOHYBRID_CONFIG.dimensions.slice(0, 6).map((d) => DIM_SHORT[d.key])];
  const toRow = (r: Row, i: number) => [String(i + 1), r.s.repo, f1(r.rep), String(r.func), f1(r.overall), ...REPRO_KEYS.map((k) => String(r.dims[k]))];
  h2(doc, `Group A: publication full text available (${A.length})`);
  table(doc, head, A.map(toRow), [16, 150, 30, 30, 36, 26, 26, 28, 30, 26, 26], 7.8);
  ensure(doc, 200);
  h2(doc, `Group B: repository evidence only (${B.length})`);
  table(doc, head, B.map(toRow), [16, 150, 30, 30, 36, 26, 26, 28, 30, 26, 26], 7.8);
  p(doc, "Rep = Reproducibility (dims 1-6 renormalized); Func = function quantification & validation rigor; Mat = material & data disclosure; Res = resolvability; Code = code & design-file availability; Trace = traceability; Spec = construct/model specification; Pkg = reproducibility package. All values are 0-100 ratings.", { size: 8.8, color: MUTED, italic: true });

  const chartRow = (r: Row): ChartRow => ({ label: r.s.repo, group: r.group, overall: r.overall, rep: r.rep, func: r.func, dims: BIOHYBRID_CONFIG.dimensions.map((d) => r.dims[d.key]) });
  ensure(doc, 360);
  ratingsChart(doc, MARGIN, W(doc), [
    { title: `Group A: publication full text available (${A.length})`, rows: A.map(chartRow) },
    { title: `Group B: repository evidence only (${B.length})`, rows: B.map(chartRow) },
  ], "Figure 1. Ratings by subject.", "Each row is one pinned repository, ranked within its group by overall rating (bar). The circle marks the reproducibility rating (dimensions 1-6 renormalized) and the diamond the function rating (dimension 7). Where the diamond sits in the shaded band, the repository makes no quantified functional claim of its own, so its overall rating is driven by the reproducibility dimensions.");
  ensure(doc, 330);
  dimensionHeatmap(doc, MARGIN, W(doc), [...A, ...B].map(chartRow), BIOHYBRID_CONFIG.dimensions.map((d) => DIM_SHORT[d.key]),
    "Figure 2. Dimension ratings by subject.", "Rows follow Figure 1 (Group A above the rule, Group B below; the coloured tab marks the group). Darker cells are higher ratings. Columns: Mat = material & data disclosure, Res = resolvability, Code = code & design-file availability, Trace = traceability, Spec = construct/model specification, Pkg = reproducibility package, Func = function quantification & validation rigor.");

  const dimMeans = BIOHYBRID_CONFIG.dimensions.map((d) => ({ d, a: mean(A.map((r) => r.dims[d.key])), b: mean(B.map((r) => r.dims[d.key])) }));
  h2(doc, "Dimension means by group");
  table(doc, ["Dimension", "Group A mean", "Group B mean", "All"],
    dimMeans.map(({ d, a, b }) => [d.label, f1(a), f1(b), f1(mean(rows.map((r) => r.dims[d.key])))]), [220, 70, 70, 60]);
  const weakest = [...dimMeans].sort((x, y) => mean(rows.map((r) => r.dims[x.d.key])) - mean(rows.map((r) => r.dims[y.d.key])))[0];
  const nonApp = rows.filter((r) => r.func >= 45 && r.func <= 55).length;
  p(doc, `Across all ${n} subjects the lowest-rated dimension is "${weakest.d.label}" (mean ${f1(mean(rows.map((r) => r.dims[weakest.d.key])))}). Group A means overall ${f1(mean(A.map((r) => r.overall)))} versus ${f1(mean(B.map((r) => r.overall)))} for Group B; the difference partly reflects the larger body of evidence available for Group A and should not be read as a quality comparison between laboratories. ${nonApp} subjects received a function rating between 45 and 55, the band used for non-applicable or unquantified functional claims.`);

  h1(doc, "4  Scorer validation");
  const VA = v.subjects.filter((x) => x.group === "A").length, VB = v.subjects.length - VA;
  const ag = v.aggregate;
  p(doc, `To estimate how much of each rating reflects the evidence rather than run-to-run variation in the scorer, ${v.subjects.length} subjects were re-scored: within Group A (${VA}) and Group B (${VB}) separately, the lowest-, median- and highest-rated subject by canonical overall rating. Each was re-scored ${v.primaryRuns} times by the production scorer (${v.primaryModel}) to measure test-retest variation, and ${v.crossRuns} times by a model from a second vendor (${v.crossModel} ${cite("gpt")}) to measure cross-model agreement. Every trial used an identical scoring prompt rebuilt from the canonical records: the cached evaluation text (its SHA-256 checked against the hash recorded with the canonical rating), the canonical extracted evidence items and the canonical resolved identifiers. Repository signals were fetched once per subject and reused for all trials. Only the scoring stage was repeated; the canonical ratings in Section 3 were not changed.`);
  p(doc, `SD is the sample standard deviation across the repeated runs of one subject, averaged over subjects; Max range is the largest spread between runs of one subject. Cross |diff| is the mean absolute difference between the two models' per-subject means, and Cross bias the signed mean difference (positive: the second model rated higher). Pearson r ${cite("pearson")} correlates the two models' per-subject means across the subset. Drift is the mean absolute difference between the re-scored mean and the canonical rating.`, { size: 9.6, color: MUTED });
  const vKeys = [...BIOHYBRID_CONFIG.dimensions.map((d) => d.key), "overall"];
  const vLabel = (k: string) => (k === "overall" ? "Overall (weighted)" : BIOHYBRID_CONFIG.dimensions.find((d) => d.key === k)!.label);
  const fr = (r: number | null) => (r == null ? "n/a" : r.toFixed(2));
  h2(doc, "Agreement by dimension");
  table(doc, ["Dimension", `SD (${v.primaryRuns} runs)`, "Max range", "Cross |diff|", "Cross bias", "Pearson r", "Drift"],
    vKeys.map((k) => [vLabel(k), ag[k].meanTestRetestSD.toFixed(2), f1(ag[k].maxTestRetestRange), f1(ag[k].meanAbsCrossDelta), (ag[k].meanCrossDelta > 0 ? "+" : "") + f1(ag[k].meanCrossDelta), fr(ag[k].pearsonPrimaryVsCross), f1(ag[k].meanAbsCanonicalDrift)]),
    [190, 50, 50, 55, 50, 50, 45], 8.2);
  h2(doc, "Overall rating by subject");
  table(doc, ["Subject (repository)", "Group", "Canonical", `${v.primaryModel} mean (SD)`, `${v.crossModel} mean (SD)`, "Diff"],
    v.subjects.map((x) => { const o = x.stats.overall; return [x.repo, x.group, f1(x.canonical.overall), `${f1(o.primary.mean)} (${o.primary.sd.toFixed(1)})`, `${f1(o.cross.mean)} (${o.cross.sd.toFixed(1)})`, (o.crossDelta > 0 ? "+" : "") + f1(o.crossDelta)]; }),
    [170, 38, 50, 80, 80, 40], 8.2);
  ensure(doc, 320);
  crossModelScatter(doc, MARGIN, W(doc),
    v.subjects.map((x) => ({ label: x.repo.split("/")[1].replace(/-Characterization-Framework|Reconfiguration/, ""), group: x.group as "A" | "B", px: x.stats.overall.primary.mean, py: x.stats.overall.cross.mean })),
    `${v.primaryModel}: mean overall (${v.primaryRuns} runs)`, `${v.crossModel}: mean overall (${v.crossRuns} runs)`,
    "Figure 3. Overall rating under two scoring models.", `Each point is one validated subject. All points lie above the dashed line of equal ratings: ${v.crossModel} rated every subject higher, but the order of subjects is largely preserved. Absolute levels are therefore specific to the scoring model; rankings are the more robust result.`);
  const dimSorted = BIOHYBRID_CONFIG.dimensions.map((d) => ({ d, a: ag[d.key] })).sort((x, y) => y.a.meanTestRetestSD - x.a.meanTestRetestSD);
  const crossSorted = BIOHYBRID_CONFIG.dimensions.map((d) => ({ d, a: ag[d.key] })).sort((x, y) => y.a.meanAbsCrossDelta - x.a.meanAbsCrossDelta);
  const primOrder = [...v.subjects].sort((a, b) => b.stats.overall.primary.mean - a.stats.overall.primary.mean).map((x) => x.slug);
  const crossOrder = [...v.subjects].sort((a, b) => b.stats.overall.cross.mean - a.stats.overall.cross.mean).map((x) => x.slug);
  const sameTop = primOrder[0] === crossOrder[0], sameBottom = primOrder[primOrder.length - 1] === crossOrder[crossOrder.length - 1];
  const pairs: Array<[number, number]> = [];
  v.subjects.forEach((a, i) => v.subjects.slice(i + 1).forEach((b) => pairs.push([a.stats.overall.primary.mean - b.stats.overall.primary.mean, a.stats.overall.cross.mean - b.stats.overall.cross.mean])));
  const concordant = pairs.filter(([x, y]) => x * y > 0).length;
  p(doc, `With the same model and identical inputs the scoring stage was close to deterministic: the overall rating of a subject varied with a mean SD of ${ag.overall.meanTestRetestSD.toFixed(2)} points (largest run-to-run range ${f1(ag.overall.maxTestRetestRange)}), and the re-scored means differed from the canonical ratings by ${f1(ag.overall.meanAbsCanonicalDrift)} points on average. The least stable dimension was "${dimSorted[0].d.label}" (mean SD ${dimSorted[0].a.meanTestRetestSD.toFixed(2)}, largest range ${f1(dimSorted[0].a.maxTestRetestRange)}). This measures only the scoring stage; variation from re-running evidence extraction and identifier resolution was not measured.`);
  p(doc, `The choice of scoring model mattered far more than repetition. ${v.crossModel} rated ${v.subjects.filter((x) => x.stats.overall.crossDelta > 0).length} of ${v.subjects.length} subjects higher overall, by ${f1(ag.overall.meanAbsCrossDelta)} points on average (signed bias ${(ag.overall.meanCrossDelta > 0 ? "+" : "") + f1(ag.overall.meanCrossDelta)}), with the largest disagreement on "${crossSorted[0].d.label}" (mean |diff| ${f1(crossSorted[0].a.meanAbsCrossDelta)}). The ordering was largely shared: Pearson r = ${fr(ag.overall.pearsonPrimaryVsCross)} for the overall rating, ${concordant} of ${pairs.length} subject pairs were ranked in the same order by both models, and the two models ${sameTop && sameBottom ? "agreed on which validated subject rated highest and which rated lowest" : sameTop ? "agreed on the highest-rated subject but not the lowest" : sameBottom ? "agreed on the lowest-rated subject but not the highest" : "agreed on neither the highest- nor the lowest-rated subject"}. The per-subject gap between models varied with an SD of ${crossSpread.toFixed(1)} points, so two subjects whose overall ratings differ by less than about ${minDiff} points (twice that spread) could swap order under another scoring model. Absolute rating levels are specific to the scoring model and should not be compared with ratings produced by a different model. With ${v.subjects.length} subjects, all correlation coefficients are imprecise.`);

  h1(doc, "5  Worked examples");
  const ex = [A[0], A[A.length - 1], [...B].sort((a, b) => b.rep - a.rep)[0]].filter((x, i, arr) => x && arr.indexOf(x) === i);
  const exLabel = ["Highest overall rating with publication text", "Lowest overall rating with publication text", "Highest reproducibility rating on repository evidence alone"];
  ex.forEach((r, i) => {
    h2(doc, `${exLabel[i]}: ${r.s.repo}`);
    p(doc, `Overall ${f1(r.overall)}, Reproducibility ${f1(r.rep)}, Function ${r.func}.${r.s.paperDoi ? ` Associated publication ${cite(r.s.paperDoi)}.` : ""} ${firstSentences(r.r.scores.summary, 4)}`, { size: 10 });
    const fs = bulletList(r.r.scores.findings, 3), gs = bulletList(r.r.scores.gaps, 3);
    if (fs.length) { doc.font(SERIF_I).fontSize(9.8).fillColor(MUTED).text("Findings cited by the scorer", MARGIN, doc.y); bullets(doc, fs, 9.5); }
    if (gs.length) { doc.font(SERIF_I).fontSize(9.8).fillColor(MUTED).text("Gaps cited by the scorer", MARGIN, doc.y); bullets(doc, gs, 9.5); }
  });

  h1(doc, "6  Catalogue of evaluated subjects");
  p(doc, "Each entry lists the pinned repository (linked), the associated publication and how it was linked, the evidence basis, all seven ratings, the input hash, and an excerpt of the scorer's summary, gaps and recommendations. The full record for each subject, including every evidence item and resolved identifier, is in the accompanying results file named after its slug.", { size: 10 });
  ranked.forEach((r, i) => {
    ensure(doc, 150);
    h2(doc, `${i + 1}. ${r.s.repo}  (Group ${r.group})`);
    link(doc, `https://github.com/${r.s.repo}/tree/${r.s.commit}`, `https://github.com/${r.s.repo}/tree/${r.s.commit}`, 8.5);
    doc.moveDown(0.15);
    p(doc, `${r.s.lab}; ${r.s.researchers.join(", ")}. Publication: ${r.s.paperTitle ? `"${r.s.paperTitle}"` : "none identified"}${r.s.paperDoi ? ` ${cite(r.s.paperDoi)}` : ""}. ${r.s.linkBasis}${r.s.slug.includes("pywaveclus") ? ` ${cite("waveclus")}` : ""} Evidence basis: ${({ pmc: "publication full text (PMC)", arxiv: "publication full text (arXiv)", "repo+abstract": "repository plus abstract", repo: "repository only" } as Record<string, string>)[r.r.input.textSourceUsed]}; input ${r.r.input.chars.toLocaleString("en-US")} characters, sha256 ${r.r.inputSha256.slice(0, 16)}...`, { size: 9.3, color: MUTED });
    p(doc, `Ratings: Overall ${f1(r.overall)} | Rep ${f1(r.rep)} | Func ${r.func} | ` + REPRO_KEYS.map((k) => `${DIM_SHORT[k]} ${r.dims[k]}`).join(" | ") + `. Identifiers resolved: ${r.r.accessions.filter((a) => a.resolved).length}/${r.r.accessions.length}. Evidence items: ${r.r.evidenceItems.length}.`, { size: 9.5 });
    p(doc, firstSentences(r.r.scores.summary, 3), { size: 9.8 });
    const gaps = bulletList(r.r.scores.gaps, 3), recs = bulletList(r.r.scores.recommendations, 2);
    if (gaps.length) { doc.font(SERIF_I).fontSize(9.5).fillColor(MUTED).text("Main gaps", MARGIN, doc.y); bullets(doc, gaps, 9.2); }
    if (recs.length) { doc.font(SERIF_I).fontSize(9.5).fillColor(MUTED).text("Recommendations", MARGIN, doc.y); bullets(doc, recs, 9.2); }
  });

  h1(doc, "7  Limitations");
  bullets(doc, [
    `Canonical ratings come from one language-model pipeline (claude-sonnet-4-6) in a single pass per subject. Scorer stability was measured on ${v.subjects.length} of ${n} subjects only (Section 4). The re-scoring repeated the scoring stage alone with the canonical extracted evidence, so variation from the extraction and identifier-resolution stages is not included. The cross-vendor comparison uses one second model, which rated systematically higher. Differences between subjects smaller than about ${minDiff} points in overall rating should not be interpreted.`,
    `Spot check: for four subjects (skeletal-muscle actuator, CL API documentation, SORS, xenobots) the author compared scorer statements about licenses, releases, CI and deposited files against the GitHub API and the inputs; they matched. The check found two identifier-extraction errors, both corrected before final scoring: Zenodo GitHub-badge numbers (which carry the GitHub repository id) were being read as Zenodo DOIs, and Crossref funder-registry IDs (10.13039/...) were being treated as data DOIs. The pipeline now drops both and, where a badge is present, substitutes the repository's real Zenodo archive DOI (for xenobots, 10.5281/zenodo.4435617 ${cite("xenobots-zenodo")}). A related fix makes identifiers found only in repository files go through the same registry check as those in the paper text (previously they were listed as unverified). The two affected subjects were re-scored.`,
    "No repository code was built or executed. Reproducibility ratings judge whether reproduction is documented and packaged, not whether it succeeds.",
    "Group B subjects were judged on README, file tree and leading source files only, and three of them are documentation or small utilities. Their ratings are not comparable to Group A ratings.",
    "The scoring stage reads the first 20,000 characters of each input. Supplementary materials, data-availability statements placed late in a paper, and repository files beyond the first three source files were not seen.",
    "Repository signals (license, releases, tests) were fetched from the live default branch at scoring time; the evaluation text was read at the pinned commit. They agree unless the repository changed between pinning and scoring.",
    "Publication links were found by title or README citation. One link is inferred from a repository description. Repositories can accompany several papers; only one was evaluated per repository.",
    "The corpus is defined by one directory of conference speakers and is not a representative sample of biohybrid robotics.",
    "Scoring of a laboratory's code is not a judgement of its science. Paywalled papers could not be supplied, which lowers evidence availability rather than demonstrating missing disclosure.",
  ], 9.6);

  h1(doc, "8  Records and availability");
  link(doc, `Assessment records: ${recordsUrl}`, recordsUrl, 10);
  doc.moveDown(0.3);
  p(doc, `Download biohybrideval-records.zip from the Zenodo record above. Open biohybrideval-assessments.csv to find a repository's slug, then read biohybrideval-records/results/<slug>.json inside the archive. The report series is available at https://doi.org/${CONCEPT_DOI}. The evaluation code, rubric and report builder are at ${SOURCE_REPO}${CODE_COMMIT ? ` (commit ${CODE_COMMIT})` : ""}. Report and records: CC BY 4.0. Software: MIT.`);
  p(doc, `Per-subject results (rubric, input hash, all evidence items, resolved identifiers, dimension ratings and scorer text), a flat assessment table in CSV and JSON, and one RDF/Turtle assessment graph per subject are produced with this report. Each graph links a claim (the pinned repository) to eight assessments (seven dimensions plus overall) with the rating serialized as pk:hasScore = rating/100, assessor and generation time. These graphs are local records under the namespace ${NS}; they have not been signed or published to a nanopublication network. Rubric ${BIOHYBRID_RUBRIC_VERSION} is pre-1.0 and may change after validation.`);
  p(doc, "Disclosure: the ratings, summaries and recommendations were generated with AI assistance (Anthropic Claude); a sample of scorer statements was checked against the inputs and repositories (Section 7), and scorer stability was measured with repeated and cross-vendor scoring (Section 4). None of the evaluated repositories belongs to the author's GitHub account.", { size: 10 });

  ensure(doc, 100);
  h1(doc, "Acknowledgments");
  p(doc, "I thank the researchers and maintainers who made their code, data and documentation public, and the compilers of the Biohybrids directory for bringing these projects together. I also thank the reader who suggested making the assessment records easier to find. I take responsibility for the ratings and their interpretation.");

  ensure(doc, 100);
  h1(doc, "Bibliography");
  refList().forEach((r, i) => {
    ensure(doc, 24);
    doc.font(SERIF).fontSize(9.2).fillColor(INK).text(ascii(`[${i + 1}]  ${r.text}`), MARGIN, doc.y, { width: W(doc), lineGap: 1, indent: 0 });
    doc.moveDown(0.25);
  });

  // page numbers (zero the bottom margin first, or PDFKit adds a page per footer)
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font(SANS).fontSize(8).fillColor(MUTED).text(`BioHybridEval ${REPORT_EDITION} \u2022 ${i + 1} / ${range.count}`, MARGIN, doc.page.height - MARGIN + 20, { width: W(doc), align: "center", lineBreak: false });
  }
  doc.end();
  return new Promise((res, rej) => { out.on("finish", () => res()); out.on("error", rej); });
}

async function main() {
  const rows = await loadRows();
  const validation = await loadValidation(rows);
  await writeRecords(rows);
  await mkdir(path.dirname(PDF_OUT), { recursive: true });
  await buildPdf(rows, validation);
  console.log(`Wrote ${rows.length} records and ${PDF_OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
