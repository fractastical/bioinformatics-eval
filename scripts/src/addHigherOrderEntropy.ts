/**
 * Add the "Higher Order Entropy Across Computational Lifeforms" paper as a new
 * Zenodo DRAFT, optionally publishing it behind the strict Opus gate.
 *
 * Pipeline:
 *   1. Read the attached LaTeX source and render it to a PDF in-process
 *      (no TeX toolchain — see scripts/src/renderLatexPaper.ts).
 *   2. Build the deposition metadata (publication / preprint, CC-BY-4.0, today).
 *   3. Run the GENERIC Claude Opus publish-readiness gate over the metadata.
 *      Draft creation is reversible, so it blocks ONLY on high-severity issues
 *      (warns on medium/low).
 *   4. Create the draft, upload the PDF, set the metadata.
 *   5. With --publish, re-run the gate in STRICT mode (verdict "pass" + zero
 *      highs) and publish (IRREVERSIBLE) only if it passes.
 *
 * Targeting:
 *   - default: PRODUCTION (ZENODO_TOKEN_PRODUCTION), the publishing platform's
 *     library account, regardless of the workspace ZENODO_SANDBOX flag.
 *   - --sandbox: sandbox.zenodo.org (ZENODO_TOKEN_SANDBOX) — a throwaway world
 *     for testing the full create→publish flow.
 *
 *   pnpm --filter @workspace/scripts run add-paper-entropy                 # prod draft
 *   pnpm --filter @workspace/scripts run add-paper-entropy -- --sandbox    # sandbox draft
 *   pnpm --filter @workspace/scripts run add-paper-entropy -- --sandbox --publish
 */
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import {
  ZenodoClient,
  validateForPublish,
  passesDraftGate,
  passesPublishGate,
  type ZenodoMetadata,
} from "@workspace/zenodo";
import { renderLatexPaperPdf, parseLatex } from "./renderLatexPaper";

const LATEX_SOURCE = path.resolve(
  fileURLToPath(new URL(".", import.meta.url)),
  "../../attached_assets/Pasted--begin-filecontents-references-bib-article-Shannon1948-_1780800607448.txt",
);

const PDF_FILENAME = "higher-order-entropy-across-computational-lifeforms.pdf";

function buildMetadata(title: string, abstract: string): ZenodoMetadata {
  const name = process.env.ZENODO_CREATOR_NAME;
  if (!name) {
    throw new Error(
      'ZENODO_CREATOR_NAME is not set (e.g. "Dietz, Joel"). A permanent record must be attributable.',
    );
  }
  const creator: { name: string; affiliation?: string; orcid?: string } = { name };
  if (process.env.ZENODO_CREATOR_AFFILIATION)
    creator.affiliation = process.env.ZENODO_CREATOR_AFFILIATION;
  if (process.env.ZENODO_CREATOR_ORCID)
    creator.orcid = process.env.ZENODO_CREATOR_ORCID;

  return {
    upload_type: "publication",
    publication_type: "preprint",
    title,
    description: `<p>${abstract.replace(/---/g, "&mdash;").trim()}</p>`,
    creators: [creator],
    keywords: [
      "information theory",
      "entropy",
      "artificial life",
      "complex systems",
      "computational biology",
      "distributed computation",
    ],
    license: "cc-by-4.0",
    access_right: "open",
    language: "eng",
    publication_date: new Date().toISOString().slice(0, 10),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const sandbox = args.includes("--sandbox");
  const doPublish = args.includes("--publish");

  const token = sandbox
    ? process.env.ZENODO_TOKEN_SANDBOX
    : (process.env.ZENODO_TOKEN_PRODUCTION ?? process.env.ZENODO_TOKEN);
  if (!token) {
    throw new Error(
      sandbox
        ? "ZENODO_TOKEN_SANDBOX is not set; cannot deposit to sandbox."
        : "ZENODO_TOKEN_PRODUCTION is not set; cannot deposit to production.",
    );
  }
  const target = sandbox ? "SANDBOX (sandbox.zenodo.org)" : "PRODUCTION (zenodo.org)";
  console.log(`Target: ${target}${doPublish ? " — will PUBLISH if the strict gate passes" : " — draft only"}`);

  console.log("Reading LaTeX source:", LATEX_SOURCE);
  const src = fs.readFileSync(LATEX_SOURCE, "utf8");
  const parsed = parseLatex(src);
  console.log(`Parsed paper: "${parsed.title}" (${parsed.blocks.length} blocks, ${parsed.bib.size} references)`);

  const author = process.env.ZENODO_CREATOR_NAME
    ? process.env.ZENODO_CREATOR_NAME.split(",").map((s) => s.trim()).reverse().join(" ")
    : "";

  console.log("Rendering PDF...");
  const pdf = await renderLatexPaperPdf(src, {
    author,
    orcid: process.env.ZENODO_CREATOR_ORCID,
    affiliation: process.env.ZENODO_CREATOR_AFFILIATION,
    banner: "PREPRINT",
  });
  console.log(`Rendered PDF: ${(pdf.length / 1024).toFixed(1)} KB`);

  const metadata = buildMetadata(parsed.title, parsed.abstract);

  console.log("\nRunning Claude Opus publish-readiness gate (draft mode — blocks on HIGH only)...");
  const verdict = await validateForPublish(metadata);
  console.log(`Opus verdict: ${verdict.verdict} — ${verdict.summary}`);
  for (const issue of verdict.issues) {
    console.log(`  [${issue.severity.toUpperCase()}] ${issue.field}: ${issue.problem}`);
  }
  if (!passesDraftGate(verdict)) {
    throw new Error(
      "Opus gate found HIGH-severity issues; refusing to create the draft. Fix the metadata and re-run.",
    );
  }
  console.log("Gate passed (no high-severity issues). Creating draft...\n");

  const client = new ZenodoClient({ token, sandbox });
  const { id, bucketUrl } = await client.createDraft();
  console.log(`Created draft #${id}`);

  await client.uploadFile(bucketUrl, PDF_FILENAME, pdf);
  console.log(`Uploaded ${PDF_FILENAME}`);

  await client.updateMetadata(id, metadata);
  console.log("Metadata set.");

  if (!doPublish) {
    const deposition = await client.getDeposition(id);
    console.log("\n✅ Draft created (NOT published):");
    console.log(`   id:    ${deposition.id}`);
    console.log(`   title: ${deposition.title}`);
    console.log(`   state: ${deposition.state}`);
    console.log(`   edit:  ${deposition.htmlUrl ?? `${client.baseUrl}/deposit/${id}`}`);
    console.log("\nReview it in the BioEval Papers tab, then publish behind the Opus gate.");
    return;
  }

  // --- Publish path (IRREVERSIBLE) — STRICT Opus gate ------------------------
  console.log("\nRunning Claude Opus publish gate (STRICT — verdict 'pass' + zero highs)...");
  const raw = await client.getRawDeposition(id);
  const strictVerdict = await validateForPublish(raw.metadata ?? metadata);
  console.log(`Opus verdict: ${strictVerdict.verdict} — ${strictVerdict.summary}`);
  for (const issue of strictVerdict.issues) {
    console.log(`  [${issue.severity.toUpperCase()}] ${issue.field}: ${issue.problem}`);
  }
  if (!passesPublishGate(strictVerdict)) {
    console.log(
      `\n⛔ Strict gate did NOT pass. Draft #${id} was created but NOT published.`,
    );
    process.exit(1);
  }

  console.log("Strict gate passed. Publishing (IRREVERSIBLE)...");
  const { doi, recordUrl } = await client.publish(id);
  console.log("\n✅ Published:");
  console.log(`   id:     ${id}`);
  console.log(`   doi:    ${doi}`);
  console.log(`   record: ${recordUrl ?? `${client.baseUrl}/record/${id}`}`);
}

main().catch((err) => {
  console.error("Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
