/**
 * BioHybridEval -> Zenodo deposition (DRAFT by default).
 *
 * Bundles two files:
 *   - BioHybridEval-Report.pdf (generated-artifacts/biohybrideval/, built by biohybrid-report)
 *   - biohybrideval-records.zip: per-subject results JSON, assessment table (CSV/JSON),
 *     scorer-validation JSON, per-subject Turtle graphs, and a README with licensing.
 * Publication full texts are NOT included (they are not redistributable).
 *
 * Flow: validate inputs exist -> build metadata -> Opus gate (draft: blocks on HIGH)
 * -> create draft + upload + metadata. With --publish <depositionId> --confirm:
 * re-run the gate STRICTLY on the stored metadata and publish (IRREVERSIBLE).
 *
 *   pnpm --filter @workspace/scripts run biohybrid-deposit -- --commit <sha>                  # sandbox draft
 *   pnpm --filter @workspace/scripts run biohybrid-deposit -- --commit <sha> --production     # prod draft: NEW VERSION under the published concept
 *   pnpm --filter @workspace/scripts run biohybrid-deposit -- --production --publish <id> --confirm
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ZenodoClient,
  validateForPublish,
  passesDraftGate,
  passesPublishGate,
  type ZenodoMetadata,
} from "@workspace/zenodo";
import { BIOHYBRID_RUBRIC_VERSION } from "./biohybrid/config.js";
import { CORPUS, DIRECTORY_URL } from "./biohybrid/corpus.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PDF_PATH = path.join(ROOT, "generated-artifacts/biohybrideval/BioHybridEval-Report.pdf");
const REC_DIR = path.join(ROOT, "scripts/biohybrideval");
const ZIP_PATH = "/tmp/biohybrideval-records.zip";
const PDF_FILENAME = "BioHybridEval-Report.pdf";
const ZIP_FILENAME = "biohybrideval-records.zip";
const REPORT_EDITION = "0.1.3";
const CONCEPT_DOI = "10.5281/zenodo.25131011";
// First published production record (v0.1.0). Production deposits chain new versions under its concept.
const CANONICAL_PRODUCTION_RECORD = 25131012;
const SOURCE_REPO = "https://github.com/fractastical/bioinformatics-eval";

function buildMetadata(commit: string): ZenodoMetadata {
  const name = process.env.ZENODO_CREATOR_NAME;
  if (!name) throw new Error('ZENODO_CREATOR_NAME is not set (e.g. "Dietz, Joel").');
  const creator: { name: string; affiliation?: string; orcid?: string } = { name, affiliation: "Project Delphi" };
  if (process.env.ZENODO_CREATOR_ORCID) creator.orcid = process.env.ZENODO_CREATOR_ORCID;
  const v = JSON.parse(fs.readFileSync(path.join(REC_DIR, "biohybrideval-validation.json"), "utf8")) as { subjects: unknown[] };
  return {
    upload_type: "publication",
    publication_type: "report",
    title: "BioHybridEval: Reproducibility and Function-Validation Ratings for Biohybrid Robotics Code and Publications",
    description: [
      `<p>BioHybridEval rates research code from biohybrid robotics and living-machine laboratories, together with the publication each repository accompanies, on seven weighted dimensions (rubric ${BIOHYBRID_RUBRIC_VERSION}). The report presents ratings in tables and figures: a ranked chart of overall, reproducibility and function ratings per repository, a dimension-by-repository heatmap, and a cross-model comparison from the scorer-validation study, with a reference list covering every evaluated publication, data source and model. Six dimensions measure transparency and reproducibility: disclosure of biological materials and data, resolvability of datasets and design files, availability of code and design files, traceability from reported results to code, specification of the construct or model, and reproducibility packaging. The seventh, weighted 25%, measures whether the function of the biohybrid system, or of the model used to design it, is quantified and validated against controls or real measurements.</p>`,
      `<p>The corpus is every distinct public repository (${CORPUS.length}) listed in the Biohybrids researcher directory (${DIRECTORY_URL}), each pinned to an exact commit. Subjects with an open-access publication were evaluated with its full text; the others on repository evidence alone (with the abstract where the paper is paywalled), and the two groups are ranked separately. Ratings were produced by a language-model pipeline (Anthropic claude-sonnet-4-6) with live identifier resolution against Crossref, DataCite and biological data registries. A scorer-validation study re-scored ${v.subjects.length} stratified subjects three times with the same model and twice with a second vendor's model (OpenAI gpt-5.4). Ratings are criterion-referenced judgements of the supplied evidence, not probabilities; no repository code was executed.</p>`,
      `<p>Files: the report PDF, and a records archive containing per-subject result files (all evidence items, resolved identifiers, dimension ratings and scorer text, plus the SHA-256 of each evaluation input), the assessment table in CSV and JSON, the scorer-validation results, and one RDF/Turtle assessment graph per subject. Publication full texts are not redistributed. The evaluation code is available at ${SOURCE_REPO} (commit ${commit}).</p>`,
      `<p>Licence: the report and the records are released under CC BY 4.0. Short quoted spans from evaluated publications and repositories appear in the records as evidence and remain the property of their authors. The evaluation software is separately licensed under MIT in the linked repository. The ratings, summaries and recommendations were generated with AI assistance (Anthropic Claude).</p>`,
    ].join("\n"),
    creators: [creator],
    keywords: [
      "biohybrid robotics", "living machines", "research software", "reproducibility",
      "FAIR data", "research software evaluation", "large language models", "xenobots", "organoid intelligence",
    ],
    license: "cc-by-4.0",
    version: REPORT_EDITION,
    access_right: "open",
    language: "eng",
    publication_date: new Date().toISOString().slice(0, 10),
    related_identifiers: [
      { relation: "isSupplementedBy", identifier: `${SOURCE_REPO}/tree/${commit}`, scheme: "url" },
    ],
  };
}

function makeRecordsZip(versionDoi: string, commit: string): Buffer {
  if (fs.existsSync(ZIP_PATH)) fs.rmSync(ZIP_PATH);
  const readme = [
    "BioHybridEval records (report edition " + REPORT_EDITION + ", rubric " + BIOHYBRID_RUBRIC_VERSION + ")",
    "Zenodo: doi:" + versionDoi + " (this version); doi:" + CONCEPT_DOI + " (all versions).",
    "Companion report: BioHybridEval-Report.pdf in the same Zenodo record.",
    "Evaluation code: " + SOURCE_REPO + " at commit " + commit + ".",
    "",
    "results/<slug>.json            full per-subject record (evidence items, identifiers, ratings, scorer text, input SHA-256)",
    "biohybrideval-assessments.*    one row per subject: ratings, group, evidence basis, pinned commit",
    "biohybrideval-validation.json  scorer validation (3x claude-sonnet-4-6, 2x gpt-5.4 on 6 subjects)",
    "kg/<slug>.ttl                  RDF/Turtle assessment graph per subject (local records; not nanopublished)",
    "",
    "Licence: CC BY 4.0. Quoted spans from evaluated publications and repositories remain the property of their authors.",
    "Evaluation software: " + SOURCE_REPO + " (MIT).",
    "",
  ].join("\n");
  fs.writeFileSync("/tmp/BIOHYBRIDEVAL-README.txt", readme);
  execFileSync("python3", ["-c", `
import zipfile, pathlib
root=pathlib.Path(${JSON.stringify(REC_DIR)})
with zipfile.ZipFile(${JSON.stringify(ZIP_PATH)},'w',zipfile.ZIP_DEFLATED) as z:
  z.write('/tmp/BIOHYBRIDEVAL-README.txt','biohybrideval-records/README.txt')
  for p in sorted(root.rglob('*')):
    if p.is_file() and p.suffix in ('.json','.csv','.ttl'):
      z.write(p,'biohybrideval-records/'+str(p.relative_to(root)))
`]);
  return fs.readFileSync(ZIP_PATH);
}

function printVerdict(v: Awaited<ReturnType<typeof validateForPublish>>) {
  console.log(`Opus verdict: ${v.verdict} — ${v.summary}`);
  for (const i of v.issues) console.log(`  [${i.severity.toUpperCase()}] ${i.field}: ${i.problem}`);
}

async function main() {
  const args = process.argv.slice(2);
  const production = args.includes("--production");
  const token = production ? process.env.ZENODO_TOKEN_PRODUCTION : process.env.ZENODO_TOKEN_SANDBOX;
  if (!token) throw new Error(`Zenodo ${production ? "production" : "sandbox"} token not set.`);
  const client = new ZenodoClient({ token, sandbox: !production });
  console.log(`Target: ${production ? "PRODUCTION (zenodo.org)" : "SANDBOX (sandbox.zenodo.org)"}`);

  const pubIdx = args.indexOf("--publish");
  if (pubIdx !== -1) {
    const id = Number(args[pubIdx + 1]);
    if (!Number.isInteger(id) || id <= 0) throw new Error("--publish requires a deposition id");
    if (!args.includes("--confirm")) throw new Error("Publishing is IRREVERSIBLE; re-run with --confirm.");
    const raw = await client.getRawDeposition(id);
    console.log("Running Opus publish gate (STRICT)...");
    const v = await validateForPublish(raw.metadata);
    printVerdict(v);
    if (!passesPublishGate(v)) { console.log(`Strict gate did NOT pass; #${id} not published.`); process.exit(1); }
    const { doi, recordUrl } = await client.publish(id);
    console.log(`PUBLISHED #${id}\n  doi: ${doi}\n  record: ${recordUrl ?? `${client.baseUrl}/records/${id}`}`);
    return;
  }

  const ci = args.indexOf("--commit");
  const commit = ci !== -1 ? args[ci + 1] : "";
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("--commit <40-char sha of the pushed GitHub commit> is required");
  const metadata = buildMetadata(commit);
  console.log("Running Opus gate (draft mode: blocks on HIGH)...");
  const v = await validateForPublish(metadata);
  printVerdict(v);
  if (!passesDraftGate(v)) throw new Error("Opus gate found HIGH issues; draft not created.");

  let id: number, bucketUrl: string;
  if (production && !args.includes("--fresh")) {
    const parent = await client.resolveLatestDeposition(CANONICAL_PRODUCTION_RECORD);
    ({ id, bucketUrl } = await client.newVersionDraft(parent));
    console.log(`New-version draft under the concept of record ${parent}`);
  } else {
    ({ id, bucketUrl } = await client.createDraft());
  }
  // The report and records must carry their own address: rebuild the report with the
  // reserved version DOI and the code commit, and check both appear in the PDF.
  const reservedDoi = (await client.getDeposition(id)).reservedDoi;
  if (!reservedDoi) throw new Error(`Draft #${id} has no reserved DOI; cannot build an addressed report.`);
  execFileSync("pnpm", ["run", "biohybrid-report"], { cwd: path.join(ROOT, "scripts"), stdio: "inherit",
    env: { ...process.env, BIOHYBRID_REPORT_DOI: reservedDoi, BIOHYBRID_CODE_COMMIT: commit } });
  const pdfText = execFileSync("pdftotext", [PDF_PATH, "-"]).toString().replace(/\s+/g, "");
  if (!pdfText.includes(reservedDoi) || !pdfText.includes(commit)) throw new Error("Rebuilt report does not print its DOI and commit.");
  const pdf = fs.readFileSync(PDF_PATH);
  const zip = makeRecordsZip(reservedDoi, commit);
  console.log(`Reserved DOI ${reservedDoi}; PDF ${(pdf.length / 1024).toFixed(0)} KB; records zip ${(zip.length / 1024).toFixed(0)} KB`);
  await client.uploadFile(bucketUrl, PDF_FILENAME, pdf);
  await client.uploadFile(bucketUrl, ZIP_FILENAME, zip);
  await client.updateMetadata(id, metadata);
  const dep = await client.getDeposition(id);
  console.log(`DRAFT created (not published): #${dep.id} state=${dep.state}\n  edit: ${dep.htmlUrl ?? `${client.baseUrl}/deposit/${id}`}`);
}

main().catch((e) => { console.error("Failed:", e instanceof Error ? e.message : e); process.exit(1); });
