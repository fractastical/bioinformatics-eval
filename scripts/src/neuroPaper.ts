/**
 * Build the "NeuroEval Reproducibility Report" as an arXiv-style preprint PDF.
 *
 * NeuroEval's sibling to scripts/src/paper.ts (BioEval). It produces a sober,
 * single-column academic preprint that (a) explains how the NeuroEval system
 * scores computational-neuroscience papers and (b) presents the evaluations of
 * a real corpus of papers built on neural simulators (NEURON/NetPyNE, NEST,
 * Brian2, The Virtual Brain, Nengo, PyNN, spiking-NN frameworks).
 *
 * It reports the current-rubric scores straight from the neuro_evaluations
 * table (all seven dimensions, including per-paper Neural Information
 * Processing / Representation-Geometry Rigor), as a split: a Reproducibility
 * score (the six transparency dimensions renormalized to 100), the
 * information-processing axis on its own, and the combined seven-dimension
 * Overall. The overall column is recomputed here as the exact weighted mean of
 * the seven dimensions so the table is internally reproducible from the
 * published weights (the DB overall carries minor LLM-arithmetic noise).
 *
 *   pnpm --filter @workspace/scripts run neuro-paper   # writes scripts/neuroeval_paper.pdf
 *
 * buildNeuroPaper()/generateNeuroPaperPdf() are exported so the Zenodo
 * deposition (scripts/src/addNeuroPaper.ts) can bundle a freshly-generated
 * paper alongside the source archive.
 */
import PDFDocument from "pdfkit";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { NEURO_CORPUS_REFERENCES } from "./neuroCorpusReferences";
import { NEURO_RUBRIC_VERSION } from "@workspace/neuro-config";

const API_BASE = "http://localhost:80";

// The NeuroEval corpus: comp-neuroscience papers built on neural simulators,
// plus one live code repository (connectome harmonics, #10) scored on its
// repo/code signals. Brian2 (#2) is the seed eval. (#8/#9 were retired — PMC
// served them a reCAPTCHA block; they were resubmitted as #11/#12 via the
// E-utilities URL form. See replit.md / memory.) Expanded with a second tranche
// (#13–#24) covering more simulators/standards: Arbor, GeNN, ANNarchy, NeuroML,
// CoreNEURON, Brian, DynaSim, PyNEST, BMTK, Topographica, Nengo, NEURON+Python.
// #25 = HopkinsPsychedelic/connectome_harmonic_core (CHAP pipeline), scored
// directly off the GitHub repo (distinct from #10 fractastical/connectome_harmonics).
export const NEURO_EVAL_IDS = [
  2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
  25,
  // Five migrated biohybrid/wetware evals are included (ids 27, 28, 30, 31, 32),
  // all carrying full-text extractions scored under the current rubric: ids 30/31/32
  // already had valid full-text scores (only their display titles were backfilled
  // from the extracted text), while 27 (Communications Biology, re-fetched via
  // PMC PMC12174357) and 28 (arXiv 2602.11632 PDF) were re-fetched from full text
  // and re-scored. Id 29 is a true duplicate of 32 and is the only migrated eval
  // left out of the corpus.
  27, 28, 30, 31, 32,
  // Second neural-coding tranche (all Group A — see NC_IDS): id 33 Arkhipov 2018
  // L4 V1 in-silico model (PLoS Comput Biol), 34 MICrONS functional connectomics
  // (PMC), 35 Brainoware organoid reservoir computing (PMC), 39 flyvis connectome-
  // constrained fly visual system (PMC), 40 IBL brain-wide map (PMC). All fetched
  // from open-access full text and scored at the current rubric. (Billeh 2020 V1
  // multiscale was a candidate but has no open-access full text anywhere — Neuron
  // paywall + bot-blocked bioRxiv — so it is parked, not scored from metadata; the
  // Allen V1-modeling line is still represented by Arkhipov id 33.)
  33, 34, 35, 39, 40,
];

// NeuroEval rubric dimension weights (sum = 1.0). These track
// NEURO_RUBRIC_VERSION in lib/neuro-config (weights unchanged since 0.1.0).
// The corpus must be stamped at the current NEURO_RUBRIC_VERSION (enforced by
// REQUIRED_RUBRIC_VERSION below) before this builds.
const WEIGHTS = {
  dataStimulusScore: 0.15, // Data & Stimulus Disclosure
  modelResolvabilityScore: 0.12, // Dataset/Model Resolvability
  simulatorCodeScore: 0.12, // Simulator & Code Availability
  modelTraceabilityScore: 0.15, // Model-to-Code Traceability
  modelSpecScore: 0.14, // Neural Model Spec Clarity
  reproPackageScore: 0.07, // Reproducibility Package Quality
  neuralCodingScore: 0.25, // Neural Information Processing / Representation-Geometry Rigor (orthogonal)
} as const;

// The six transparency/reproducibility dimensions (everything except the
// orthogonal information-processing axis), and their summed weight, used for the
// SPLIT REPORTING introduced in rubric 0.2.0: a Reproducibility sub-score over
// dims 1-6 renormalized to /1, reported alongside the Info-processing axis (dim
// 7) and the full seven-dimension Overall.
const REPRO_KEYS = [
  "dataStimulusScore",
  "modelResolvabilityScore",
  "simulatorCodeScore",
  "modelTraceabilityScore",
  "modelSpecScore",
  "reproPackageScore",
] as const;

// Conflict-of-interest registry. #10 = github.com/fractastical/connectome_harmonics
// is the NeuroEval author's own repository, so its evaluation is a self-assessment.
// It is disclosed in the report, flagged in the synopsis/appendix, and excluded
// from the conflict-free aggregate reported alongside the full-corpus aggregate.
const COI_IDS = new Set<number>([10]);
const COI_NOTE: Record<number, string> = {
  10: "Authored by the NeuroEval author (github.com/fractastical/connectome_harmonics); this score is a self-assessment.",
};
function isCOI(ev: NeuroEval): boolean {
  return COI_IDS.has(ev.id);
}
/** 1-based position of the conflict-of-interest entry within the ranked ordering
 * used by the per-project synopsis (Section 5.1) and Appendix A, so prose can cite
 * the same project number a reader sees in those lists (not the raw eval id). */
function coiDisplayRank(ranked: NeuroEval[]): number | null {
  const i = ranked.findIndex(isCOI);
  return i >= 0 ? i + 1 : null;
}

// Neural-coding (NC) grouping for the RESULTS TABLE only (report Section 5).
// Group A = projects that make a neural-coding / information-processing claim, so
// the orthogonal dim-7 axis is genuinely applicable and meaningfully scored.
// Group B = infrastructure / simulator / tooling / pipeline papers, where dim-7
// is non-applicable and correctly rests near the neutral midpoint (~50). This is
// a presentation split: it does NOT change scores, weights, the aggregate
// analysis, the per-project synopsis, or Appendix A — only how the ranking table
// is sectioned. Membership is curated (not a bare dim-7 threshold) so a low-NC
// science paper such as Brainoware (#35) still sits with the science papers.
const NC_IDS = new Set<number>([7, 10, 27, 30, 31, 32, 33, 34, 35, 39, 40]);
function hasNC(ev: NeuroEval): boolean {
  return NC_IDS.has(ev.id);
}

export interface NeuroEval {
  id: number;
  title: string;
  paperUrl: string | null;
  status: string;
  overallScore: number | null;
  dataStimulusScore: number | null;
  modelResolvabilityScore: number | null;
  simulatorCodeScore: number | null;
  modelTraceabilityScore: number | null;
  modelSpecScore: number | null;
  reproPackageScore: number | null;
  neuralCodingScore: number | null;
  rubricVersion: string | null;
  summary: string | null;
  findings: string | null;
  gaps: string | null;
  recommendations: string | null;
  dataSourcesFound: number | null;
  datasetsFound: number | null;
  citationsFound: number | null;
  codeRepoUrl: string | null;
  createdAt: string;
}

export async function fetchNeuroEval(id: number): Promise<NeuroEval> {
  const r = await fetch(`${API_BASE}/api/neuro/evaluations/${id}`);
  if (!r.ok) throw new Error(`Failed to fetch neuro eval #${id}: ${r.status}`);
  return (await r.json()) as NeuroEval;
}

// The seven scored dimensions (keys of WEIGHTS). Every one must be present and
// numeric for an eval to appear in the paper — the report claims to present the
// RAW seven-dimension scores, so a missing dimension is a hard error, not
// a silent zero.
const DIMENSION_KEYS = Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[];
const REQUIRED_RUBRIC_VERSION = NEURO_RUBRIC_VERSION;

// Edition changes may incorporate targeted corrections; the rubric stays
// unchanged unless scoring criteria change. Unaffected rows need not be rerun.
export const NEURO_REPORT_EDITION = "1.0.3";
// Zenodo concept DOI for the NeuroEval report series (resolves to the newest version).
const NEURO_CONCEPT_DOI = "10.5281/zenodo.20622878";

/** Read a dimension that MUST be a finite number; throw otherwise. */
function dim(ev: NeuroEval, k: keyof typeof WEIGHTS): number {
  const v = ev[k] as number | null;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new Error(
      `Neuro eval #${ev.id} has a missing/non-numeric "${k}" (${String(v)}); refusing to render it as 0.`,
    );
  }
  return v;
}

function weightedOverall(ev: NeuroEval): number {
  let sum = 0;
  for (const [k, w] of Object.entries(WEIGHTS)) {
    sum += dim(ev, k as keyof typeof WEIGHTS) * w;
  }
  return sum;
}

// SPLIT REPORTING (rubric 0.2.0). Reproducibility = the six transparency/
// reproducibility dimensions, renormalized so their weights sum to 1 (i.e.
// divided by 0.75). This isolates "is the work transparent and reproducible?"
// from the orthogonal information-processing axis (dim 7), which is reported on
// its own. The full seven-dimension weightedOverall is still reported as Overall.
function reproOnlyScore(ev: NeuroEval): number {
  let sum = 0;
  let wsum = 0;
  for (const k of REPRO_KEYS) {
    sum += dim(ev, k) * WEIGHTS[k];
    wsum += WEIGHTS[k];
  }
  return sum / wsum;
}

// The information-processing axis on its own (dim 7).
function infoProcessingScore(ev: NeuroEval): number {
  return dim(ev, "neuralCodingScore");
}

// ---- Typography -------------------------------------------------------------

const INK = "#111418";
const MUTED = "#5b6470";
const RULE = "#c8ced6";
const HEAD = "#1a2230";
const MARGIN = 64;

const SERIF = "Times-Roman";
const SERIF_B = "Times-Bold";
const SERIF_I = "Times-Italic";
const SANS = "Helvetica";

function contentWidth(doc: PDFKit.PDFDocument): number {
  return doc.page.width - MARGIN * 2;
}

function ensureSpace(doc: PDFKit.PDFDocument, needed: number): void {
  if (doc.y + needed > doc.page.height - MARGIN - 24) {
    doc.addPage();
  }
}

function sectionHeading(doc: PDFKit.PDFDocument, num: string, title: string): void {
  ensureSpace(doc, 40);
  doc.moveDown(0.6);
  doc
    .font(SERIF_B)
    .fontSize(12.5)
    .fillColor(HEAD)
    .text(num ? `${num}  ${title}` : title, MARGIN, doc.y);
  doc.moveDown(0.25);
}

function body(doc: PDFKit.PDFDocument, text: string): void {
  doc
    .font(SERIF)
    .fontSize(10.5)
    .fillColor(INK)
    .text(text, MARGIN, doc.y, {
      width: contentWidth(doc),
      align: "justify",
      lineGap: 2.2,
    });
  doc.moveDown(0.45);
}

// ---- The seven dimensions (descriptive table content) -----------------------

const DIMENSIONS: Array<{ name: string; weight: string; tests: string }> = [
  {
    name: "Data & Stimulus Disclosure",
    weight: "15%",
    tests:
      "Whether the empirical data AND the stimulus/input protocols that drive or constrain the model are disclosed — for theoretical models, whether the generative inputs (driving currents, spike inputs, parameter tables, initial conditions) are fully specified.",
  },
  {
    name: "Dataset/Model Resolvability",
    weight: "12%",
    tests:
      "Whether cited data and model identifiers (ModelDB, NeuroML-DB, Open Source Brain, NeuroML/SONATA/PyNN, DANDI, BioModels, DOIs) actually resolve and match the paper — or, for inline models, whether the definition is fully reconstructable.",
  },
  {
    name: "Simulator & Code Availability",
    weight: "12%",
    tests:
      "Whether the simulation code is public, versioned, and archived, and whether the simulator itself is named with an exact version (e.g. NEURON 8.2, NEST 3.x, Brian2 2.x).",
  },
  {
    name: "Model-to-Code Traceability",
    weight: "15%",
    tests:
      "Whether each cell/channel/synapse/connectivity rule described in the text can be located in the shared code, and whether the code loads its declared inputs.",
  },
  {
    name: "Neural Model Spec Clarity",
    weight: "14%",
    tests:
      "Whether the model is specified precisely enough to re-implement: morphologies, channel/synapse models, connectivity, network size, parameters, random seeds, integrator and time step.",
  },
  {
    name: "Reproducibility Package Quality",
    weight: "7%",
    tests:
      "Whether a runnable package (pinned simulator + dependencies, run workflow, expected outputs, seeds) lets an independent reader reproduce a figure.",
  },
  {
    name: "Neural Information Processing / Representation-Geometry Rigor",
    weight: "25%",
    tests:
      "Whether the paper formalizes and quantifies how the system encodes/transforms information — via classical information theory (spike-train entropy, mutual/transfer information, channel capacity, bits/spike, coding efficiency) OR population/representation geometry (Fisher information, representational dissimilarity, decoder discriminability, neural-manifold dimensionality/capacity) when tied to discriminability/decoding/behavior. A bare PCA/UMAP/t-SNE plot earns nothing. Orthogonal to transparency; infrastructure/tool papers that make no coding claim are scored at a neutral baseline (~50).",
  },
];

const REFERENCES: Record<string, string> = {
  shannon: "Shannon, C. E. (1948). A Mathematical Theory of Communication. Bell System Technical Journal, 27, 379–423, 623–656. doi:10.1002/j.1538-7305.1948.tb01338.x",
  hh: "Hodgkin, A. L., & Huxley, A. F. (1952). A quantitative description of membrane current and its application to conduction and excitation in nerve. Journal of Physiology, 117(4), 500–544. doi:10.1113/jphysiol.1952.sp004764",
  borst: "Borst, A., & Theunissen, F. E. (1999). Information theory and neural coding. Nature Neuroscience, 2(11), 947–957. doi:10.1038/14731",
  strong: "Strong, S. P., Koberle, R., de Ruyter van Steveninck, R. R., & Bialek, W. (1998). Entropy and Information in Neural Spike Trains. Physical Review Letters, 80(1), 197–200. doi:10.1103/PhysRevLett.80.197",
  schreiber: "Schreiber, T. (2000). Measuring Information Transfer. Physical Review Letters, 85(2), 461–464. doi:10.1103/PhysRevLett.85.461",
  rsa: "Kriegeskorte, N., Mur, M., & Bandettini, P. (2008). Representational similarity analysis – connecting the branches of systems neuroscience. Frontiers in Systems Neuroscience, 2, 4. doi:10.3389/neuro.06.004.2008",
  kw: "Kriegeskorte, N., & Wei, X.-X. (2021). Neural tuning and representational geometry. Nature Reviews Neuroscience, 22(11), 703–718. doi:10.1038/s41583-021-00502-3",
  chung: "Chung, S., Lee, D. D., & Sompolinsky, H. (2018). Classification and Geometry of General Perceptual Manifolds. Physical Review X, 8(3), 031003. doi:10.1103/PhysRevX.8.031003",
  abbott: "Abbott, L. F., & Dayan, P. (1999). The Effect of Correlated Variability on the Accuracy of a Population Code. Neural Computation, 11(1), 91–101. doi:10.1162/089976699300016827",
  amari: "Amari, S. (2016). Information Geometry and Its Applications. Applied Mathematical Sciences, Vol. 194. Springer. doi:10.1007/978-4-431-55978-8",
  fair: "Wilkinson, M. D., et al. (2016). The FAIR Guiding Principles for scientific data management and stewardship. Scientific Data, 3, 160018. doi:10.1038/sdata.2016.18",
  sandve: "Sandve, G. K., Nekrutenko, A., Taylor, J., & Hovig, E. (2013). Ten Simple Rules for Reproducible Computational Research. PLoS Computational Biology, 9(10), e1003285. doi:10.1371/journal.pcbi.1003285",
  modeldb: "McDougal, R. A., Morse, T. M., Carnevale, T., et al. (2017). Twenty years of ModelDB and beyond: building essential modeling tools for the future of neuroscience. Journal of Computational Neuroscience, 42(1), 1–10. doi:10.1007/s10827-016-0623-7",
  osb: "Gleeson, P., Cantarelli, M., Marin, B., et al. (2019). Open Source Brain: A Collaborative Resource for Visualizing, Analyzing, Simulating, and Developing Standardized Models of Neurons and Circuits. Neuron, 103(3), 395–411.e5. doi:10.1016/j.neuron.2019.05.019",
  sonata: "Dai, K., Hernando, J., Billeh, Y. N., et al. (2020). The SONATA data format for efficient description of large-scale network models. PLoS Computational Biology, 16(2), e1007696. doi:10.1371/journal.pcbi.1007696",
  dandi: "DANDI Archive. https://dandiarchive.org (accessed June 2026).",
  biomodels: "Malik-Sheriff, R. S., Glont, M., Nguyen, T. V. N., et al. (2020). BioModels — 15 years of sharing computational models in life science. Nucleic Acids Research, 48(D1), D407–D415. doi:10.1093/nar/gkz1055",
  crossref: "Crossref REST API. https://api.crossref.org (accessed June 2026).",
  datacite: "DataCite REST API. https://api.datacite.org (accessed June 2026).",
  eutils: "NCBI Entrez Programming Utilities (E-utilities). https://www.ncbi.nlm.nih.gov/books/NBK25501/ (accessed June 2026).",
  claude: "Anthropic. Claude Sonnet 4.6 (model id claude-sonnet-4-6) and Claude Opus. Large language models, accessed via API, 2026.",
  gpt: "OpenAI. GPT-5.4 (model id gpt-5.4). Large language model, accessed via API, 2026.",
};

/** Numbered citations assigned in order of first use; reset per build. */
function makeCiter() {
  const order: string[] = [];
  const text = (k: string) => (k.startsWith("eval:") ? NEURO_CORPUS_REFERENCES[Number(k.slice(5))] : REFERENCES[k]);
  const cite = (...keys: string[]): string => {
    const nums = keys.map((k) => {
      if (!text(k)) throw new Error(`No reference for key ${k}`);
      let i = order.indexOf(k);
      if (i === -1) { order.push(k); i = order.length - 1; }
      return i + 1;
    });
    const sorted = [...new Set(nums)].sort((a, b) => a - b);
    const parts: string[] = [];
    for (let i = 0; i < sorted.length; ) {
      let j = i;
      while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
      parts.push(j - i >= 2 ? `${sorted[i]}–${sorted[j]}` : sorted.slice(i, j + 1).join(", "));
      i = j + 1;
    }
    return `[${parts.join(", ")}]`;
  };
  return { cite, list: () => order.map(text) };
}
let citer = makeCiter();
const cite = (...keys: string[]) => citer.cite(...keys);

/** Where this report lives; set by the Zenodo deposit script (reserved DOI + exact source commit). */
export interface NeuroPaperAddress {
  versionDoi?: string;
  sourceCommit?: string;
}

// ---- PDF assembly -----------------------------------------------------------

function drawTitleBlock(doc: PDFKit.PDFDocument, dateStr: string): void {
  const author = process.env.ZENODO_CREATOR_NAME
    ? process.env.ZENODO_CREATOR_NAME.split(",").map((s) => s.trim()).reverse().join(" ")
    : "Joel Dietz";
  const orcid = process.env.ZENODO_CREATOR_ORCID;
  const affiliation = process.env.ZENODO_CREATOR_AFFILIATION;
  const cw = contentWidth(doc);

  doc
    .font(SANS)
    .fontSize(8.5)
    .fillColor(MUTED)
    .text(`NEUROEVAL REPRODUCIBILITY REPORT · PREPRINT · v${NEURO_REPORT_EDITION}`, MARGIN, MARGIN, {
      width: cw,
      align: "center",
      characterSpacing: 1.2,
    });
  doc.moveDown(0.9);

  doc
    .font(SERIF_B)
    .fontSize(19)
    .fillColor(INK)
    .text(
      "NeuroEval: An LLM-Driven Framework for Evaluating Data Transparency, Reproducibility, and Neural-Coding Rigor in Computational and Biohybrid/Wetware Neuroscience Papers",
      MARGIN,
      doc.y,
      { width: cw, align: "center", lineGap: 1 },
    );
  doc.moveDown(0.7);

  doc
    .font(SERIF)
    .fontSize(11.5)
    .fillColor(INK)
    .text(author + (orcid ? `  (ORCID ${orcid})` : ""), MARGIN, doc.y, {
      width: cw,
      align: "center",
    });
  if (affiliation) {
    doc.moveDown(0.15);
    doc.font(SERIF_I).fontSize(10).fillColor(MUTED).text(affiliation, MARGIN, doc.y, {
      width: cw,
      align: "center",
    });
  }
  doc.moveDown(0.2);
  doc.font(SERIF).fontSize(9.5).fillColor(MUTED).text(dateStr, MARGIN, doc.y, {
    width: cw,
    align: "center",
  });
  doc.moveDown(0.9);
  doc.rect(MARGIN, doc.y, cw, 0.8).fillColor(RULE).fill();
  doc.moveDown(0.7);
}

function drawAbstract(doc: PDFKit.PDFDocument, n: number): void {
  const inset = 26;
  const w = contentWidth(doc) - inset * 2;
  doc
    .font(SERIF_B)
    .fontSize(10)
    .fillColor(HEAD)
    .text("Abstract", MARGIN + inset, doc.y, { width: w });
  doc.moveDown(0.2);
  const abstract =
    "Neuroscience papers increasingly rest either on neural simulators — NEURON and " +
    "NetPyNE, NEST, Brian2, The Virtual Brain, Nengo, PyNN, and spiking-network libraries — or on " +
    "biohybrid/wetware platforms (MEA cultures, organoids, and closed-loop DishBrain/CL1 systems), yet " +
    "the reproducibility of the models and systems they describe is rarely assessed systematically. Two " +
    "failures recur: models and code are described without resolvable, verifiable provenance, and " +
    "systems whose entire subject is neural coding are characterized mechanistically without ever " +
    "quantifying the information they process. NeuroEval is an LLM-driven evaluation framework that " +
    "scores a paper on a versioned seven-dimension rubric. Six dimensions measure conformance to " +
    "good data and reproducibility practice — data and stimulus disclosure, dataset/model " +
    "resolvability, simulator and code availability, model-to-code traceability, neural-model " +
    "specification clarity, and reproducibility-package quality. A seventh, orthogonal dimension " +
    "scores Neural Information Processing / Representation-Geometry Rigor: whether the paper " +
    "formalizes and quantifies how the system encodes and transforms information — via classical " +
    "information theory (spike-train entropy, mutual and transfer information, channel capacity, " +
    "bits per spike, coding efficiency) or population/representation geometry (Fisher information, " +
    "representational dissimilarity, decoder discriminability, neural-manifold dimensionality and " +
    "capacity) when that geometry is tied to discriminability, decoding, or behavior rather than " +
    "an unanchored dimensionality-reduction plot. Scores are grounded in external evidence that " +
    "the pipeline gathered automatically — identifiers it attempted to resolve against ModelDB, " +
    "NeuroML-DB, Open Source Brain, the NeuroML/SONATA/PyNN toolchains, DANDI, and BioModels, plus " +
    "repository facts — rather than in the paper's own claims; identifiers that could not be resolved " +
    "are reported as such, and no simulation or code was executed. Scores and narratives were " +
    "generated by a large language model. " +
    `We apply NeuroEval (rubric v${REQUIRED_RUBRIC_VERSION}) to a corpus of ` +
    `${n} computational and biohybrid/wetware neuroscience projects, reporting a Reproducibility score (the six ` +
    "transparency dimensions), the information-processing axis, and a combined Overall separately. " +
    "Transparency is uneven and reproducibility " +
    "packaging is consistently weak; infrastructure and tool papers — which make no coding claim — " +
    "sit at a deliberately neutral baseline on the information-processing axis, while papers whose " +
    "modeled phenomenon is information processing itself often leave it unquantified. This deposition " +
    "bundles the report together with the complete, MIT-licensed source code of the evaluation " +
    "system.";
  doc
    .font(SERIF)
    .fontSize(9.8)
    .fillColor(INK)
    .text(abstract, MARGIN + inset, doc.y, {
      width: w,
      align: "justify",
      lineGap: 1.8,
    });
  doc.moveDown(0.4);
  doc
    .font(SERIF_I)
    .fontSize(9.2)
    .fillColor(MUTED)
    .text(
      "Keywords: computational neuroscience · biohybrid · wetware · organoid · DishBrain · reproducibility · neural coding · information theory · neural simulators · NeuroML · model resolvability · spiking networks · large language models · FAIR data",
      MARGIN + inset,
      doc.y,
      { width: w, align: "justify" },
    );
  doc.moveDown(0.6);
  doc.rect(MARGIN, doc.y, contentWidth(doc), 0.8).fillColor(RULE).fill();
}

function drawDimensionTable(doc: PDFKit.PDFDocument): void {
  const cw = contentWidth(doc);
  const wName = 150;
  const wWeight = 44;
  const wTests = cw - wName - wWeight;
  const padX = 6;

  ensureSpace(doc, 60);
  let y = doc.y;
  doc.rect(MARGIN, y, cw, 18).fillColor("#eef1f5").fill();
  doc.font(SERIF_B).fontSize(9).fillColor(HEAD);
  doc.text("Dimension", MARGIN + padX, y + 5, { width: wName - padX });
  doc.text("Weight", MARGIN + wName, y + 5, { width: wWeight, align: "center" });
  doc.text("What it tests", MARGIN + wName + wWeight + padX, y + 5, {
    width: wTests - padX,
  });
  doc.y = y + 18;

  for (const d of DIMENSIONS) {
    doc.font(SERIF).fontSize(9).fillColor(INK);
    const testsH = doc.heightOfString(d.tests, { width: wTests - padX * 2, lineGap: 1.5 });
    const rowH = Math.max(testsH + 10, 22);
    ensureSpace(doc, rowH);
    y = doc.y;
    doc.rect(MARGIN, y, cw, rowH).strokeColor(RULE).lineWidth(0.5).stroke();
    doc.font(SERIF_B).fontSize(9).fillColor(INK).text(d.name, MARGIN + padX, y + 5, {
      width: wName - padX,
      lineGap: 1,
    });
    doc
      .font(SERIF)
      .fontSize(9)
      .fillColor(INK)
      .text(d.weight, MARGIN + wName, y + 5, { width: wWeight, align: "center" });
    doc
      .font(SERIF)
      .fontSize(9)
      .fillColor(INK)
      .text(d.tests, MARGIN + wName + wWeight + padX, y + 5, {
        width: wTests - padX * 2,
        lineGap: 1.5,
      });
    doc.y = y + rowH;
  }
  doc.moveDown(0.5);
}

const NUM_COLS = [
  { key: "overall", w: 36, label: "Ovr" },
  { key: "repro", w: 36, label: "Rep" },
  { key: "dataStimulusScore", w: 30, label: "DS" },
  { key: "modelResolvabilityScore", w: 30, label: "MR" },
  { key: "simulatorCodeScore", w: 30, label: "SA" },
  { key: "modelTraceabilityScore", w: 30, label: "MT" },
  { key: "modelSpecScore", w: 30, label: "SP" },
  { key: "reproPackageScore", w: 30, label: "RP" },
  { key: "neuralCodingScore", w: 32, label: "NC" },
] as const;

function drawResultsTable(doc: PDFKit.PDFDocument, evals: NeuroEval[]): void {
  const cw = contentWidth(doc);
  const numTotal = NUM_COLS.reduce((s, c) => s + c.w, 0);
  const wTitle = cw - numTotal;
  const padX = 4;

  const drawHeader = () => {
    const y = doc.y;
    doc.rect(MARGIN, y, cw, 16).fillColor("#1a2230").fill();
    doc.font(SERIF_B).fontSize(8).fillColor("#ffffff");
    doc.text("Neuroscience project (simulation / biohybrid)", MARGIN + padX, y + 4, { width: wTitle - padX });
    let x = MARGIN + wTitle;
    for (const c of NUM_COLS) {
      doc.text(c.label, x, y + 4, { width: c.w, align: "center" });
      x += c.w;
    }
    doc.y = y + 16;
  };

  // A captioned band introducing a ranked group; redraws the column header
  // beneath it so each group reads as its own ranked sub-table.
  const drawGroupBand = (title: string, caption: string) => {
    ensureSpace(doc, 70);
    const capH = doc.font(SERIF_I).fontSize(7.5).heightOfString(caption, {
      width: cw - padX * 2,
      lineGap: 1,
    });
    const bandH = Math.max(14 + capH + 6, 22);
    const y = doc.y;
    doc.rect(MARGIN, y, cw, bandH).fillColor("#33405a").fill();
    doc.font(SERIF_B).fontSize(9).fillColor("#ffffff").text(title, MARGIN + padX, y + 4, {
      width: cw - padX * 2,
    });
    doc.font(SERIF_I).fontSize(7.5).fillColor("#d6dbe6").text(caption, MARGIN + padX, y + 4 + 11, {
      width: cw - padX * 2,
      lineGap: 1,
    });
    doc.y = y + bandH;
    drawHeader();
  };

  const drawRow = (ev: NeuroEval, idx: number) => {
    const title = ev.title.length > 52 ? ev.title.slice(0, 51) + "…" : ev.title;
    doc.font(SERIF).fontSize(8);
    const titleH = doc.heightOfString(title, { width: wTitle - padX * 2, lineGap: 1 });
    const rowH = Math.max(titleH + 8, 16);
    if (doc.y + rowH > doc.page.height - MARGIN - 24) {
      doc.addPage();
      drawHeader();
    }
    const y = doc.y;
    if (idx % 2 === 1) doc.rect(MARGIN, y, cw, rowH).fillColor("#f4f6f9").fill();
    doc.font(SERIF).fontSize(8).fillColor(INK).text(title, MARGIN + padX, y + 4, {
      width: wTitle - padX * 2,
      lineGap: 1,
    });
    let x = MARGIN + wTitle;
    for (const c of NUM_COLS) {
      const val =
        c.key === "overall"
          ? weightedOverall(ev).toFixed(1)
          : c.key === "repro"
            ? reproOnlyScore(ev).toFixed(1)
            : String(Math.round(dim(ev, c.key as keyof typeof WEIGHTS)));
      doc.font(c.key === "overall" || c.key === "repro" ? SERIF_B : SERIF).fontSize(8).fillColor(INK).text(
        val,
        x,
        y + 4,
        { width: c.w, align: "center" },
      );
      x += c.w;
    }
    doc.y = y + rowH;
  };

  const byOverall = (a: NeuroEval, b: NeuroEval) => weightedOverall(b) - weightedOverall(a);
  const groupA = evals.filter(hasNC).sort(byOverall);
  const groupB = evals.filter((e) => !hasNC(e)).sort(byOverall);

  ensureSpace(doc, 90);
  drawGroupBand(
    `Group A — neural-coding papers (${groupA.length})`,
    "Projects that make a neural-coding / information-processing claim, so the orthogonal NC axis is applicable. Ranked by overall score.",
  );
  groupA.forEach((ev, idx) => drawRow(ev, idx));

  doc.moveDown(0.5);
  drawGroupBand(
    `Group B — infrastructure & tooling (${groupB.length})`,
    "Simulators, standards, pipelines and software with no neural-coding claim; the NC axis is non-applicable and rests near the neutral midpoint. Ranked by overall score.",
  );
  groupB.forEach((ev, idx) => drawRow(ev, idx));

  doc.moveDown(0.3);
  doc
    .font(SERIF_I)
    .fontSize(8)
    .fillColor(MUTED)
    .text(
      `Projects are split into Group A (a neural-coding component is present, so the NC axis is scored on its merits) and Group B (infrastructure/tooling, where the NC axis is non-applicable and correctly neutral); each group is ranked by overall score. Ovr Overall (weighted mean of all seven dimensions) · Rep Reproducibility (the six transparency dimensions DS–RP, renormalized to 100) · DS Data & Stimulus Disclosure · MR Dataset/Model Resolvability · SA Simulator & Code Availability · MT Model-to-Code Traceability · SP Neural Model Spec Clarity · RP Reproducibility Package · NC Neural Information Processing / Representation-Geometry Rigor (the orthogonal information-processing axis). Scores are rubric v${REQUIRED_RUBRIC_VERSION} (0–100).`,
      MARGIN,
      doc.y,
      { width: cw, align: "justify", lineGap: 1.2 },
    );
  doc.moveDown(0.5);
}

function firstSentences(text: string | null, max = 2): string {
  if (!text) return "";
  const clean = text.replace(/\s+/g, " ").trim();
  // Split only at a terminator that is followed by whitespace AND a new
  // sentence opener (capital letter / quote / paren). This avoids breaking on
  // decimals and version numbers like "NEURON 7.6" or "GeNN 2.0", which the
  // old greedy [.!?]+ regex truncated mid-thought.
  const sentences = clean.split(/(?<=[.!?])\s+(?=[A-Z"'(\[])/);
  const take = sentences.slice(0, max).join(" ").trim();
  if (take) return take;
  return clean.length > 240 ? clean.slice(0, 239) + "…" : clean;
}

/** Split a newline/bullet-delimited field into cleaned individual bullet lines. */
function allBullets(text: string | null): string[] {
  if (!text) return [];
  return text
    .split("\n")
    .map((l) => l.replace(/^[-•*]\s*/, "").replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);
}

function evalLabel(doc: PDFKit.PDFDocument, label: string): void {
  ensureSpace(doc, 52);
  doc.moveDown(0.18);
  doc.font(SERIF_B).fontSize(9.5).fillColor(HEAD).text(label, MARGIN, doc.y);
  doc.moveDown(0.08);
}

function renderBullets(doc: PDFKit.PDFDocument, items: string[]): void {
  for (const item of items) {
    ensureSpace(doc, 26);
    const startY = doc.y;
    doc
      .font(SERIF)
      .fontSize(9)
      .fillColor(MUTED)
      .text("•", MARGIN, startY, { lineBreak: false });
    doc
      .font(SERIF)
      .fontSize(9)
      .fillColor(INK)
      .text(item, MARGIN + 14, startY, {
        width: contentWidth(doc) - 14,
        align: "justify",
        lineGap: 1.3,
      });
    doc.moveDown(0.12);
  }
}

/** One-line compact per-dimension score readout for a project. */
function scoreReadout(ev: NeuroEval): string {
  const r = (k: keyof typeof WEIGHTS) => Math.round(dim(ev, k));
  return (
    `Overall ${weightedOverall(ev).toFixed(1)}  ·  ` +
    `DS ${r("dataStimulusScore")}  MR ${r("modelResolvabilityScore")}  ` +
    `SA ${r("simulatorCodeScore")}  MT ${r("modelTraceabilityScore")}  ` +
    `SP ${r("modelSpecScore")}  RP ${r("reproPackageScore")}  ` +
    `NC ${r("neuralCodingScore")}  ·  rubric v${REQUIRED_RUBRIC_VERSION}`
  );
}

/** Render a conflict-of-interest flag under a project heading, if applicable. */
function drawCoiFlag(doc: PDFKit.PDFDocument, ev: NeuroEval): void {
  if (!isCOI(ev)) return;
  doc.moveDown(0.08);
  doc
    .font(SERIF_B)
    .fontSize(8.5)
    .fillColor("#9a3412")
    .text(
      "Conflict of interest — " + (COI_NOTE[ev.id] ?? "author-affiliated artefact; score is self-assessment."),
      MARGIN,
      doc.y,
      { width: contentWidth(doc), lineGap: 1.2 },
    );
}

// ---- Aggregate analysis -----------------------------------------------------

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function buildAnalysis(ranked: NeuroEval[]): string {
  const overalls = ranked.map(weightedOverall);
  const conflictFree = ranked.filter((e) => !isCOI(e));
  const cfOveralls = conflictFree.map(weightedOverall);
  const coiCount = ranked.length - conflictFree.length;
  const nc = ranked.map((e) => dim(e, "neuralCodingScore"));
  const repro = ranked.map((e) => dim(e, "reproPackageScore"));
  const sim = ranked.map((e) => dim(e, "simulatorCodeScore"));
  const reproOnly = ranked.map(reproOnlyScore);
  const infoProc = ranked.map(infoProcessingScore);
  const top = ranked[0];
  const bottom = ranked[ranked.length - 1];
  const lowNc = nc.filter((v) => v < 50).length;
  const coiRank = coiDisplayRank(ranked);
  const groupA = ranked.filter(hasNC);
  const groupB = ranked.filter((e) => !hasNC(e));
  const aOveralls = groupA.map(weightedOverall);
  const bOveralls = groupB.map(weightedOverall);
  const aInfo = groupA.map(infoProcessingScore);
  const bInfo = groupB.map(infoProcessingScore);
  const groupSentence =
    groupA.length > 0 && groupB.length > 0
      ? ` The results table partitions the corpus into two groups ranked separately: Group A, the ` +
        `${groupA.length} projects that make a neural-coding / information-processing claim (so the NC ` +
        `axis is genuinely applicable), and Group B, the ${groupB.length} infrastructure, simulator and ` +
        `tooling papers where that axis is non-applicable. Group A averages ${mean(aOveralls).toFixed(1)} ` +
        `overall and ${mean(aInfo).toFixed(1)} on the NC axis, versus ${mean(bOveralls).toFixed(1)} and ` +
        `${mean(bInfo).toFixed(1)} for Group B — the NC gap is expected and by design, since Group B's ` +
        `near-neutral NC scores reflect non-applicability rather than a failure to quantify a claimed code.`
      : "";
  return (
    `Across the ${ranked.length} evaluated projects the weighted overall score averages ` +
    `${mean(overalls).toFixed(1)} (range ${Math.min(...overalls).toFixed(1)}–${Math.max(...overalls).toFixed(1)}). ` +
    `"${firstSentences(top.title, 1) || top.title}" scores highest and ` +
    `"${firstSentences(bottom.title, 1) || bottom.title}" lowest. ` +
    `Simulator & code availability averages ${mean(sim).toFixed(1)} and reproducibility-package ` +
    `quality averages only ${mean(repro).toFixed(1)} — the weakest dimension in the corpus, ` +
    `reflecting that few projects ship a pinned, end-to-end runnable package. Reported as a split, ` +
    `the Reproducibility score (the six transparency dimensions, renormalized to 100) averages ` +
    `${mean(reproOnly).toFixed(1)}, while the orthogonal information-processing axis averages ` +
    `${mean(infoProc).toFixed(1)}. Neural information-processing / representation-geometry rigor ` +
    `(via classical information theory or anchored population geometry) sits at ${lowNc} of ` +
    `${ranked.length} projects below the neutral midpoint — quantifying the neural code remains the ` +
    `exception rather than the rule, even where information processing is the modeled phenomenon, ` +
    `while infrastructure and tool papers correctly rest at the neutral baseline.` +
    (coiCount > 0
      ? ` One entry (project #${coiRank}) is a self-evaluation of the author's own repository and is disclosed as a ` +
        `conflict of interest (see the Conflicts of Interest section); excluding it, the conflict-free ` +
        `overall mean is ${mean(cfOveralls).toFixed(1)} across the remaining ${cfOveralls.length} projects ` +
        `(range ${Math.min(...cfOveralls).toFixed(1)}–${Math.max(...cfOveralls).toFixed(1)}), essentially ` +
        `unchanged from the full-corpus mean of ${mean(overalls).toFixed(1)}.`
      : "") +
    groupSentence
  );
}

// ---- Scorer validation (T003 harness output) --------------------------------

interface ValidationAgg {
  meanTestRetestSD: number;
  maxTestRetestRange: number;
  meanAbsCrossModelDelta: number;
}
interface ValidationPaper {
  id: number;
  title: string;
  canonicalOverall: number | null;
  isCOI?: boolean;
  dims: Record<
    string,
    {
      primary: { mean: number; sd: number; range: number; n: number };
      cross: { mean: number; sd: number; range: number; n: number };
      crossDelta: number;
      absCrossDelta: number;
    }
  >;
}
interface ValidationData {
  generatedAt: string;
  complete?: boolean;
  rubricVersion: string;
  primaryModel: string;
  crossModel: string;
  primaryRuns: number;
  crossRuns: number;
  subsetIds: number[];
  papersScored?: number;
  overallConcordancePearson: number | null;
  aggregate: Record<string, ValidationAgg>;
  perPaper: ValidationPaper[];
}

/** Load the scorer-validation artifact written by `pnpm run neuro-validate`. */
function loadValidation(): ValidationData | null {
  try {
    const p = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "neuroeval_validation.json");
    return JSON.parse(fs.readFileSync(p, "utf8")) as ValidationData;
  } catch {
    return null;
  }
}

const VAL_DIM_ROWS: { key: string; label: string }[] = [
  { key: "overall", label: "Overall (weighted mean)" },
  { key: "dataStimulusScore", label: "DS — Data & Stimulus Disclosure" },
  { key: "modelResolvabilityScore", label: "MR — Dataset/Model Resolvability" },
  { key: "simulatorCodeScore", label: "SA — Simulator & Code Availability" },
  { key: "modelTraceabilityScore", label: "MT — Model-to-Code Traceability" },
  { key: "modelSpecScore", label: "SP — Neural Model Spec Clarity" },
  { key: "reproPackageScore", label: "RP — Reproducibility Package" },
  { key: "neuralCodingScore", label: "NC — Neural Info-Processing / Representation-Geometry Rigor" },
];

/** Per-dimension reliability table: test–retest SD and cross-model |delta|. */
function drawValidationDimTable(doc: PDFKit.PDFDocument, v: ValidationData): void {
  const cw = contentWidth(doc);
  const wA = 116;
  const wB = 116;
  const wName = cw - wA - wB;
  const padX = 6;

  ensureSpace(doc, 40);
  let y = doc.y;
  doc.rect(MARGIN, y, cw, 18).fillColor("#eef1f5").fill();
  doc.font(SERIF_B).fontSize(8.5).fillColor(HEAD);
  doc.text("Dimension", MARGIN + padX, y + 5, { width: wName - padX });
  doc.text("Test\u2013retest SD", MARGIN + wName, y + 5, { width: wA, align: "center" });
  doc.text("Cross-model |diff|", MARGIN + wName + wA, y + 5, { width: wB, align: "center" });
  doc.y = y + 18;

  for (const r of VAL_DIM_ROWS) {
    const a = v.aggregate[r.key];
    if (!a) continue;
    const rowH = 18;
    ensureSpace(doc, rowH);
    y = doc.y;
    doc.rect(MARGIN, y, cw, rowH).strokeColor(RULE).lineWidth(0.5).stroke();
    const f = r.key === "overall" ? SERIF_B : SERIF;
    doc.font(f).fontSize(8.5).fillColor(INK).text(r.label, MARGIN + padX, y + 5, { width: wName - padX });
    doc
      .font(f)
      .fontSize(8.5)
      .fillColor(INK)
      .text(`${a.meanTestRetestSD.toFixed(2)} pts`, MARGIN + wName, y + 5, { width: wA, align: "center" });
    doc
      .font(f)
      .fontSize(8.5)
      .fillColor(INK)
      .text(`${a.meanAbsCrossModelDelta.toFixed(1)} pts`, MARGIN + wName + wA, y + 5, { width: wB, align: "center" });
    doc.y = y + rowH;
  }
  doc.moveDown(0.3);
  doc
    .font(SERIF_I)
    .fontSize(8)
    .fillColor(MUTED)
    .text(
      `Test\u2013retest SD is the mean, across the ${v.subsetIds.length} sampled papers, of each paper's standard deviation over ${v.primaryRuns} repeated ${v.primaryModel} runs on byte-identical inputs. Cross-model |diff| is the mean absolute difference between the ${v.primaryModel} and ${v.crossModel} per-paper means (${v.crossModel} run ${v.crossRuns}\u00d7). Both in score points on the 0\u2013100 scale.`,
      MARGIN,
      doc.y,
      { width: cw, align: "justify", lineGap: 1.2 },
    );
  doc.moveDown(0.5);
}

/** Per-paper agreement on the headline overall score. */
function drawValidationPaperTable(doc: PDFKit.PDFDocument, v: ValidationData): void {
  const cw = contentWidth(doc);
  const wP = 96;
  const wC = 86;
  const wD = 70;
  const wTitle = cw - wP - wC - wD;
  const padX = 5;

  const rows = [...v.perPaper].sort((a, b) => b.dims.overall.primary.mean - a.dims.overall.primary.mean);

  ensureSpace(doc, 40);
  let y = doc.y;
  doc.rect(MARGIN, y, cw, 16).fillColor("#1a2230").fill();
  doc.font(SERIF_B).fontSize(8).fillColor("#ffffff");
  doc.text("Project", MARGIN + padX, y + 4, { width: wTitle - padX });
  doc.text(`${v.primaryModel} (SD)`, MARGIN + wTitle, y + 4, { width: wP, align: "center" });
  doc.text(`${v.crossModel}`, MARGIN + wTitle + wP, y + 4, { width: wC, align: "center" });
  doc.text("diff (C-P)", MARGIN + wTitle + wP + wC, y + 4, { width: wD, align: "center" });
  doc.y = y + 16;

  let anyCoi = false;
  rows.forEach((p, idx) => {
    const o = p.dims.overall;
    let label = p.title.length > 46 ? p.title.slice(0, 45) + "\u2026" : p.title;
    if (p.isCOI) {
      label = label + " *";
      anyCoi = true;
    }
    doc.font(SERIF).fontSize(8);
    const titleH = doc.heightOfString(label, { width: wTitle - padX * 2, lineGap: 1 });
    const rowH = Math.max(titleH + 8, 16);
    ensureSpace(doc, rowH);
    y = doc.y;
    if (idx % 2 === 1) doc.rect(MARGIN, y, cw, rowH).fillColor("#f4f6f9").fill();
    doc.font(SERIF).fontSize(8).fillColor(INK).text(label, MARGIN + padX, y + 4, { width: wTitle - padX * 2, lineGap: 1 });
    doc
      .font(SERIF)
      .fontSize(8)
      .fillColor(INK)
      .text(`${o.primary.mean.toFixed(1)} (${o.primary.sd.toFixed(2)})`, MARGIN + wTitle, y + 4, { width: wP, align: "center" });
    doc.text(`${o.cross.mean.toFixed(1)}`, MARGIN + wTitle + wP, y + 4, { width: wC, align: "center" });
    const d = o.crossDelta;
    doc.text(`${d > 0 ? "+" : ""}${d.toFixed(1)}`, MARGIN + wTitle + wP + wC, y + 4, { width: wD, align: "center" });
    doc.y = y + rowH;
  });
  doc.moveDown(0.3);
  doc
    .font(SERIF_I)
    .fontSize(8)
    .fillColor(MUTED)
    .text(
      `Overall (weighted) score per paper. P = ${v.primaryModel} mean over ${v.primaryRuns} runs (SD in parentheses); C = ${v.crossModel} mean over ${v.crossRuns} runs; diff = C - P.` +
        (anyCoi ? " * self-scored conflict-of-interest entry (Section 9)." : ""),
      MARGIN,
      doc.y,
      { width: cw, align: "justify", lineGap: 1.2 },
    );
  doc.moveDown(0.5);
}

function drawValidationSection(doc: PDFKit.PDFDocument, v: ValidationData, corpusOverallRange: number): void {
  sectionHeading(doc, "6", "Scorer Validation");

  const o = v.aggregate.overall;
  // Largest cross-model disagreement among the six transparency dimensions + NC.
  let worstKey = "";
  let worstDelta = -1;
  for (const r of VAL_DIM_ROWS) {
    if (r.key === "overall") continue;
    const a = v.aggregate[r.key];
    if (a && a.meanAbsCrossModelDelta > worstDelta) {
      worstDelta = a.meanAbsCrossModelDelta;
      worstKey = r.label;
    }
  }

  body(
    doc,
    "A reviewer may reasonably ask how much of a NeuroEval score is signal and how much is scorer " +
      "stochasticity, and whether the numbers are an artefact of one model family. To answer both, a " +
      `subset of ${v.subsetIds.length} projects — stratified across the score range and deliberately ` +
      "including the self-scored conflict-of-interest entry (Section 9) — was re-scored from the cached, " +
      "byte-identical inputs that produced the canonical scores: the same extracted paper text, the same " +
      "pre-extracted evidence and resolved accessions, and a single live repository-signal fetch reused " +
      "across every trial. The canonical neuro_evaluations scores are never overwritten; this is an " +
      "independent measurement layered on top of them.",
  );
  body(
    doc,
    "Two checks were run. A test\u2013retest check re-scored each paper with the production model " +
      `(${v.primaryModel}) ${v.primaryRuns} times to measure run-to-run variance. A cross-vendor check ` +
      `scored the identical inputs with a second, independent model (${v.crossModel}) ${cite("gpt")} ${v.crossRuns} times ` +
      "to measure between-vendor agreement. The cross-vendor model is deliberately distinct from the " +
      "Claude Opus model used for publication review and targeted editorial reassessment, so it is an out-of-family sanity check rather " +
      "than a same-family echo.",
  );
  body(
    doc,
    `On the headline overall score, repeated runs of the production model agree to within a mean standard ` +
      `deviation of ${o.meanTestRetestSD.toFixed(2)} points (largest single-paper run-to-run range ` +
      `${o.maxTestRetestRange.toFixed(1)} points) — small against the corpus spread of ` +
      `${corpusOverallRange.toFixed(1)} points, so the score differences between projects in Section 5 are ` +
      `not artefacts of sampling. The two vendors' mean overall scores differ by ` +
      `${o.meanAbsCrossModelDelta.toFixed(1)} points on average` +
      (v.overallConcordancePearson != null
        ? `, with a cross-vendor concordance of Pearson r = ${v.overallConcordancePearson.toFixed(3)} across the sampled papers`
        : "") +
      `. Per-dimension reliability is below; per-paper overall agreement follows.`,
  );
  drawValidationDimTable(doc, v);
  drawValidationPaperTable(doc, v);
  body(
    doc,
    "Two readings follow. First, the rubric is reproducible: run-to-run variance on the overall score is " +
      "small relative to the spread between projects, so the ranking reflects the evidence rather than " +
      "sampling noise. Second, an out-of-family model recovers broadly the same levels and ordering" +
      (worstKey ? `; the largest cross-model disagreement falls on ${worstKey}, a judgement-heavy axis less anchored to resolved evidence` : "") +
      ". Cross-model deltas are reported, not corrected for: NeuroEval's canonical scores remain those of " +
      "the production model, and the second model serves only to bound how vendor-specific those scores are." +
      (v.complete === false
        ? ` (Preliminary: ${v.papersScored ?? v.perPaper.length} of ${v.subsetIds.length} sampled papers scored so far.)`
        : ""),
  );
}

// ---- The full report --------------------------------------------------------

export function buildNeuroPaper(evals: NeuroEval[], address: NeuroPaperAddress = {}): Promise<Buffer> {
  citer = makeCiter();
  return new Promise<Buffer>((resolve, reject) => {
    const ranked = [...evals].sort((a, b) => weightedOverall(b) - weightedOverall(a));
    const dateStr = new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });

    const doc = new PDFDocument({
      size: "A4",
      margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    drawTitleBlock(doc, dateStr);
    drawAbstract(doc, ranked.length);

    sectionHeading(doc, "1", "Introduction");
    body(
      doc,
      "Modern neuroscience increasingly makes its claims computationally — either in silico or in vitro. " +
        "Claims about how neurons and " +
        "networks encode, transmit, and transform information are made by building and running models " +
        `in tools such as NEURON ${cite("eval:24", "eval:17")} and NetPyNE ${cite("eval:3")}, NEST ${cite("eval:20", "eval:7")}, Brian2 ${cite("eval:2")}, The Virtual Brain ${cite("eval:4")}, Nengo ${cite("eval:23")}, and PyNN ${cite("eval:12")}, or in ` +
        `spiking-network libraries ${cite("eval:11")}, and increasingly by recording from biohybrid/wetware substrates — ` +
        `MEA cultures, organoids, and closed-loop DishBrain/CL1 systems ${cite("eval:31", "eval:28")}. The credibility of such a claim rests on whether an independent ` +
        "reader can recover the model or system: its data and stimuli, its identifiers, its code, and the precise " +
        `specification (for a conductance-based neuron, its equations and parameters ${cite("hh")}) linking the description in the text to the simulation or recording that produced the figures. ` +
        "Two recurring failures undercut this. First, models and the data that constrain them are " +
        `described without resolvable, verifiable provenance ${cite("fair", "sandve")}. Second — and more subtly — systems whose ` +
        "entire subject is neural coding are characterized mechanistically, without ever quantifying the " +
        "information they are said to process.",
    );
    body(
      doc,
      "NeuroEval addresses both. It is an LLM-driven evaluation framework that reads a paper (by URL " +
        "or PDF) and scores it on a versioned seven-dimension rubric, grounding each score in external " +
        "evidence resolved live against the neuroscience standards ecosystem rather than trusting the " +
        "paper's own assertions. It is a sibling of BioEval, sharing the same evaluation engine but " +
        "carrying a neuroscience rubric and registry spanning both simulation and biohybrid/wetware work. This report describes the system and " +
        "applies it (rubric v" + REQUIRED_RUBRIC_VERSION + ") to a corpus of real computational and biohybrid/wetware neuroscience projects.",
    );

    sectionHeading(doc, "2", "The NeuroEval Rubric");
    body(
      doc,
      "A paper is scored on seven dimensions, each on a 0–100 scale, combined as a fixed weighted " +
        "mean. Six dimensions assess transparency and reproducibility; the seventh — Neural Information " +
        "Processing / Representation-Geometry Rigor — is orthogonal, measuring scientific-content rigor " +
        "rather than transparency, and is deliberately weighted most heavily (25%). As of rubric 0.2.0 " +
        `this axis admits both classical information theory ${cite("shannon", "borst")} (entropy, mutual/transfer information ${cite("schreiber")}, ` +
        `channel capacity, bits/spike ${cite("strong")}) and population/representation geometry (Fisher information ${cite("abbott", "amari")}, ` +
        `representational dissimilarity ${cite("rsa", "kw")}, decoder discriminability, neural-manifold dimensionality and ` +
        `capacity ${cite("chung")}) — but geometry counts only when it is tied to discriminability, decoding, or ` +
        "behavior; a bare PCA/UMAP/t-SNE projection earns nothing. Because not every model makes an " +
        "information-processing claim, that axis scores a non-applicable topic (e.g. an infrastructure " +
        "or simulator-tool paper) at a neutral midpoint (~50) so it neither rewards nor punishes; low " +
        "scores are reserved for papers where neural coding is clearly central yet left unquantified, " +
        "and simulator-support papers can rise above the midpoint when they enable reproducible " +
        "representation/information analysis. Results are reported as a split: a Reproducibility score " +
        "(the six transparency dimensions, renormalized to 100), the information-processing axis on its " +
        "own, and the combined seven-dimension Overall.",
    );
    drawDimensionTable(doc);

    sectionHeading(doc, "3", "How NeuroEval Works");
    body(
      doc,
      "Each submission runs through a multi-stage pipeline. The paper text is really extracted — full " +
        `text for open-access PMC articles via NCBI E-utilities ${cite("eutils")}, or true PDF text extraction for uploads ` +
        "and linked PDFs — so scoring is never metadata-only; a paper with too little readable text is " +
        "marked as an error rather than scored on noise. An extraction stage pulls candidate identifiers " +
        "(ModelDB and NeuroML-DB models, Open Source Brain projects, NeuroML/SONATA/PyNN usage, DANDI " +
        "dandisets, BioModels, and DOIs). A registry stage then resolves those identifiers against the " +
        `live sources of record: the ModelDB ${cite("modeldb")} and NeuroML-DB APIs, the official PyPI toolchains that are ` +
        `each standard's reference implementation ${cite("eval:16", "sonata", "eval:12")}, the DANDI ${cite("dandi")} and BioModels ${cite("biomodels")} archives, an SSRF-guarded ` +
        `reachability check for Open Source Brain ${cite("osb")}, and a Crossref/DataCite DOI resolver ${cite("crossref", "datacite")}. A scoring stage ` +
        "applies the rubric, and a critic stage checks each finding against the resolved evidence so the " +
        "report does not assert gaps it cannot support. Identifiers that could not be resolved are recorded " +
        "as unresolved in the evaluation rather than counted as verified, and nothing — no simulation, " +
        "container build or test suite — was executed.",
    );
    body(
      doc,
      `Scoring runs on Anthropic Claude ${cite("claude")} through Replit's AI integrations. Day-to-day evaluation uses a ` +
        "fast model; Claude Opus provides publication review and editorial reassessment for the targeted corrections described below. " +
        "Every evaluation is stamped with the rubric version in force when it " +
        "ran (here v" + REQUIRED_RUBRIC_VERSION + "), so a score is always interpretable against the rubric that produced it.",
    );

    sectionHeading(doc, "4", "Corpus");
    body(doc, `This edition incorporates targeted maintainer-feedback reassessments for Arbor ${cite("eval:13")} and BindsNET ${cite("eval:6")}; all other corpus scores are retained without reassessment, and the rubric is v${REQUIRED_RUBRIC_VERSION}. Scored on the original papers alone, Arbor's overall was 48 and BindsNET's 57; with the reassessment they are 72 and 79. These entries combine the original paper with current, commit-pinned software evidence, rather than reconstructing the original publication package. Initial Sonnet scoring was followed by Opus editorial reassessment and human editorial corrections. No simulations, container builds or CI jobs were independently executed. These are provisional rubric judgments, not reproduction certificates or controlled before/after measurements. The reproducibility dimensions and summaries below incorporate the corrections.`);
    body(doc, "Sources for the corrections: Arbor nsuite commit 5af75d193bae5d43fad3fc87912ab22b53bf41d6 (https://github.com/arbor-sim/nsuite); BindsNET commit 45f6f487b537a9408fb279beded3a2844e524cb9 (https://github.com/BindsNET/bindsnet); BindsNET archived release DOI 10.5281/zenodo.20695116. Current repository content is not assumed identical to the archived release. Benchmark code, configuration, documentation, lockfiles and test definitions are credited as inspected resources, not as executed results.");
    body(
      doc,
      "The corpus spans the major neural simulators and standards in current use — NEURON/NetPyNE, " +
        "NEST, Brian2, The Virtual Brain, Nengo, PyNN, and spiking-network libraries — a set of " +
        "biohybrid/wetware studies (closed-loop DishBrain/CL1 systems and microphysiological neural " +
        "assays), and two live code repositories scored on their repository and code signals rather than " +
        "manuscripts. The set deliberately mixes simulator/tool papers, full-scale network models, " +
        "biohybrid/wetware recordings, and software repositories so the rubric is exercised across the " +
        `range of artefacts a reader actually encounters ${cite(...ranked.map((e) => `eval:${e.id}`))}. All papers were scored under a single rubric ` +
        "version so the table below is directly comparable across projects.",
    );

    sectionHeading(doc, "5", "Results");
    drawResultsTable(doc, ranked);
    body(doc, buildAnalysis(ranked));

    body(
      doc,
      "Section 5.1 gives a short synopsis for each project in descending overall order; Appendix A " +
        "reproduces the complete evaluation — per-dimension scores and the full summary, findings, gaps, " +
        "and recommendations — for every project.",
    );

    sectionHeading(doc, "5.1", "Per-Project Synopses");
    ranked.forEach((ev, idx) => {
      ensureSpace(doc, 60);
      doc.moveDown(0.3);
      doc
        .font(SERIF_B)
        .fontSize(10.5)
        .fillColor(HEAD)
        .text(`${idx + 1}. ${ev.title} ${cite(`eval:${ev.id}`)}`, MARGIN, doc.y, { width: contentWidth(doc) });
      doc.moveDown(0.08);
      doc
        .font(SANS)
        .fontSize(8.5)
        .fillColor(MUTED)
        .text(scoreReadout(ev), MARGIN, doc.y, { width: contentWidth(doc) });
      drawCoiFlag(doc, ev);
      doc.moveDown(0.12);
      const synopsis = firstSentences(ev.summary, 2);
      if (synopsis) {
        doc
          .font(SERIF)
          .fontSize(9.5)
          .fillColor(INK)
          .text(synopsis, MARGIN, doc.y, {
            width: contentWidth(doc),
            align: "justify",
            lineGap: 1.4,
          });
      }
    });
    doc.moveDown(0.4);

    // Section numbering is dynamic: the Scorer Validation section is only
    // rendered when its artifact exists, so everything after it shifts by one.
    const validation = loadValidation();
    let sectionNo = 6;
    if (validation) {
      const cOveralls = ranked.map(weightedOverall);
      drawValidationSection(doc, validation, Math.max(...cOveralls) - Math.min(...cOveralls));
      sectionNo = 7;
    } else {
      console.warn("⚠ scripts/neuroeval_validation.json not found — omitting the Scorer Validation section.");
    }

    sectionHeading(doc, String(sectionNo++), "Discussion");
    body(
      doc,
      "The pattern across the corpus is consistent with the wider reproducibility literature: " +
        "transparency about what was done is more common than the machinery needed to redo it. " +
        "Simulator-and-code availability tends to be the best-served dimension, because mature tools are " +
        "openly distributed and widely cited; reproducibility-package quality is the worst, because a " +
        "pinned environment plus seeds plus a one-command path to a figure is rarely shipped. The " +
        "heaviest axis, neural information-processing / representation-geometry rigor, is also the most " +
        "revealing: even projects whose stated subject is information processing frequently describe " +
        "coding qualitatively and never anchor it quantitatively — neither a classical measure (an " +
        "entropy, a mutual-information estimate, or a channel capacity) nor a population-geometry one " +
        "(decoder discriminability, a representational-dissimilarity or manifold-capacity analysis tied " +
        "to behavior). Weighting that axis at 25% makes the omission visible rather than letting strong " +
        "transparency mask weak quantification, while infrastructure and tool papers that make no such " +
        "claim rest correctly at the neutral baseline.",
    );

    sectionHeading(doc, String(sectionNo++), "Limitations");
    body(
      doc,
      "NeuroEval scores what a paper discloses and what its identifiers resolve to; it does not run the " +
        "simulations. An LLM scorer can misread an unusual paper, and rubric v" + REQUIRED_RUBRIC_VERSION +
        " is a calibration that will keep moving as the corpus grows — weight or guidepost " +
        "changes are scoring changes and require the corpus to be re-scored before a new report is built. " +
        "The neutral-midpoint treatment of non-applicable information-processing content is a modelling " +
        "choice, not a measurement; rubric 0.2.0 broadens that axis to credit anchored population/" +
        "representation geometry alongside classical information theory, but the applicability-first " +
        "gate and the single-anchored-score design are deliberate guards against both over-crediting a " +
        "bare manifold plot and inflating scorer variance. Two code repositories are included as " +
        "software artefacts rather than manuscripts, so their transparency dimensions are interpreted " +
        "accordingly.",
    );

    sectionHeading(doc, String(sectionNo++), "Conflicts of Interest");
    const coiRank = coiDisplayRank(ranked);
    body(
      doc,
      "NeuroEval is developed by the author of one of the evaluated artefacts. Project #" +
        coiRank +
        " (github.com/fractastical/connectome_harmonics) is the author's own repository, so its evaluation " +
        "is a self-assessment and is disclosed here as a conflict of interest. To keep this from biasing " +
        "the corpus-level conclusions, its score is reported transparently in every table and flagged in " +
        "the per-project synopsis (Section 5.1) and in Appendix A; the aggregate in Section 5 is reported " +
        "both with and without it, and the two means are essentially identical, so the corpus conclusions " +
        "do not depend on the self-scored entry. " +
        (validation
          ? "The scorer-validation subset (Section 6) deliberately includes project #" + coiRank + " so its run-to-run and " +
            "cross-vendor behaviour can be inspected directly. "
          : "") +
        "No other evaluated artefact has a known affiliation with the author.",
    );

    sectionHeading(doc, String(sectionNo++), "Availability and Reproducibility");
    body(
      doc,
      `This report is deposited on Zenodo${address.versionDoi ? ` as doi:${address.versionDoi} (this version)` : ""}; ` +
        `doi:${NEURO_CONCEPT_DOI} always resolves to the newest version. The deposit contains two files: ` +
        "NeuroEval-Reproducibility-Report.pdf (this report) and neuroeval-source.zip, an archive of the " +
        "NeuroEval source repository, https://github.com/fractastical/bioinformatics-eval" +
        `${address.sourceCommit ? `, at commit ${address.sourceCommit}` : ""}. NeuroEval is released under the MIT ` +
        "license and shares its evaluation engine with BioEval. The system is built as a pnpm monorepo (React + Vite " +
        "frontends, an Express 5 API, PostgreSQL with Drizzle ORM, contract-first OpenAPI/Orval codegen). " +
        "Report edition v" + NEURO_REPORT_EDITION + "; evaluation rubric v" + REQUIRED_RUBRIC_VERSION + ".",
    );

    sectionHeading(doc, String(sectionNo++), "Use of AI Assistance");
    body(
      doc,
      `The evaluation scores, summaries, findings, gaps and recommendations in Section 5 and Appendix A were ` +
        `generated by Anthropic Claude Sonnet 4.6 ${cite("claude")}; the Arbor and BindsNET reassessments were ` +
        "additionally reviewed by Claude Opus and corrected by the author. The cross-vendor check in the " +
        `scorer-validation section used OpenAI GPT-5.4 ${cite("gpt")}. Evaluation narratives are reproduced as ` +
        "generated. The author designed the rubric and the pipeline and wrote the surrounding text with AI " +
        "assistance, and is responsible for the content.",
    );

    sectionHeading(doc, "", "References");
    doc.moveDown(0.1);
    citer.list().forEach((r, i) => {
      ensureSpace(doc, 26);
      doc
        .font(SERIF)
        .fontSize(8.8)
        .fillColor(INK)
        .text(`[${i + 1}]  ${r}`, MARGIN, doc.y, {
          width: contentWidth(doc),
          align: "justify",
          lineGap: 1.3,
        });
      doc.moveDown(0.2);
    });

    // ---- Appendix A: full per-project evaluations ---------------------------
    doc.addPage();
    sectionHeading(doc, "A", "Full Per-Project Evaluations");
    body(
      doc,
      "This appendix reproduces the complete evaluation NeuroEval produced for each project, in the " +
        "same descending-overall order as Section 5. For every project it lists the per-dimension scores " +
        "and the full narrative — summary, findings, gaps, and recommendations — exactly as generated " +
        "under rubric v" + REQUIRED_RUBRIC_VERSION + ".",
    );
    ranked.forEach((ev, idx) => {
      ensureSpace(doc, 64);
      doc.moveDown(0.5);
      doc
        .font(SERIF_B)
        .fontSize(11)
        .fillColor(HEAD)
        .text(`A.${idx + 1}  ${ev.title} ${cite(`eval:${ev.id}`)}`, MARGIN, doc.y, { width: contentWidth(doc) });
      doc.moveDown(0.12);
      doc
        .font(SANS)
        .fontSize(8.5)
        .fillColor(MUTED)
        .text(scoreReadout(ev), MARGIN, doc.y, { width: contentWidth(doc) });
      drawCoiFlag(doc, ev);
      doc.moveDown(0.1);

      if (ev.summary && ev.summary.trim().length > 0) {
        evalLabel(doc, "Summary");
        doc
          .font(SERIF)
          .fontSize(9.2)
          .fillColor(INK)
          .text(ev.summary.replace(/\s+/g, " ").trim(), MARGIN, doc.y, {
            width: contentWidth(doc),
            align: "justify",
            lineGap: 1.4,
          });
      }

      const findings = allBullets(ev.findings);
      if (findings.length > 0) {
        evalLabel(doc, "Findings");
        renderBullets(doc, findings);
      }
      const gaps = allBullets(ev.gaps);
      if (gaps.length > 0) {
        evalLabel(doc, "Gaps");
        renderBullets(doc, gaps);
      }
      const recommendations = allBullets(ev.recommendations);
      if (recommendations.length > 0) {
        evalLabel(doc, "Recommendations");
        renderBullets(doc, recommendations);
      }
      doc.moveDown(0.3);
    });

    // Footer with page numbers.
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc.page.margins.bottom = 0;
      doc
        .font(SANS)
        .fontSize(7.5)
        .fillColor(MUTED)
        .text(
          `NeuroEval Reproducibility Report (preprint) · rubric v${REQUIRED_RUBRIC_VERSION} · page ${i + 1} of ${range.count}`,
          MARGIN,
          doc.page.height - 40,
          { width: contentWidth(doc), align: "center", lineBreak: false },
        );
    }

    doc.end();
  });
}

/** Fetch the corpus and render the paper to a Buffer. */
export async function generateNeuroPaperPdf(address: NeuroPaperAddress = {}): Promise<Buffer> {
  const evals = await Promise.all(NEURO_EVAL_IDS.map(fetchNeuroEval));

  // The paper claims to present the RAW, completed seven-dimension scores under a
  // single rubric version. Refuse to build if any eval would silently violate
  // that contract: wrong/absent status, wrong rubric version, or a missing
  // dimension. Fail loudly rather than ship a record contradicting its metadata.
  const problems: string[] = [];
  for (const e of evals) {
    if (e.status !== "complete") {
      problems.push(`#${e.id}: status="${e.status}" (expected "complete")`);
      continue;
    }
    if (e.rubricVersion !== REQUIRED_RUBRIC_VERSION) {
      problems.push(
        `#${e.id}: rubricVersion="${String(e.rubricVersion)}" (expected "${REQUIRED_RUBRIC_VERSION}")`,
      );
    }
    const missing = DIMENSION_KEYS.filter(
      (k) => typeof e[k] !== "number" || !Number.isFinite(e[k] as number),
    );
    if (missing.length > 0) {
      problems.push(`#${e.id}: missing dimension(s) ${missing.join(", ")}`);
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `Cannot build paper — corpus failed the raw v${REQUIRED_RUBRIC_VERSION} ` +
        `seven-dimension contract:\n  ${problems.join("\n  ")}`,
    );
  }

  return buildNeuroPaper(evals, address);
}

async function main(): Promise<void> {
  console.log(`Fetching ${NEURO_EVAL_IDS.length} neuro evaluations...`);
  const pdf = await generateNeuroPaperPdf();
  const outPath = path.join(process.cwd(), "neuroeval_paper.pdf");
  fs.writeFileSync(outPath, pdf);
  console.log(`Paper saved: ${outPath} (${(pdf.length / 1024).toFixed(0)} KB)`);
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
