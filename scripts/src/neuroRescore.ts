/**
 * NeuroEval corpus re-score harness (rubric bumps).
 *
 * Re-scores every corpus paper (NEURO_EVAL_IDS) through the FULL evaluation
 * pipeline under the CURRENT NEURO_CONFIG / NEURO_RUBRIC_VERSION and writes the
 * fresh result back into neuro_evaluations. Used whenever the rubric changes
 * (e.g. 0.1.1 -> 0.2.0) and the canonical corpus must be re-scored before the
 * report builder (which enforces REQUIRED_RUBRIC_VERSION) will run.
 *
 * Faithfulness: it re-scores from the CACHED extractedText already in the DB and
 * NEVER re-fetches the paper URL. Re-fetching would reintroduce content drift
 * and the PMC/reCAPTCHA failure modes documented in replit.md; the point of a
 * rubric bump is that the INPUT is fixed and only the scoring guidepost moved.
 * (Accession resolution + GitHub repo signals are still live, as in the
 * canonical pipeline, since those are part of scoring against current sources.)
 *
 * Idempotent / resumable: papers already stamped at NEURO_RUBRIC_VERSION are
 * skipped, so if the run 429s mid-corpus just restart the workflow. Because it
 * is long-running and Anthropic is token/min rate-limited, RUN IT AS A MANAGED
 * WORKFLOW, not a detached bash process (those get reaped).
 *
 * Run: pnpm --filter @workspace/scripts run neuro-rescore
 */

import { eq } from "drizzle-orm";
import { db, neuroEvaluationsTable } from "@workspace/db";
import { runPaperPipeline } from "@workspace/eval-core";
import { NEURO_CONFIG, NEURO_RUBRIC_VERSION } from "@workspace/neuro-config";
import { NEURO_EVAL_IDS } from "./neuroPaper.js";

const COOLDOWN_MS = 30_000; // 429 cool-down; the token/min window slides
const GAP_MS = 4_000; // small breather between papers
const MAX_RETRIES = 2;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function rescoreOne(id: number): Promise<"done" | "skipped" | "failed"> {
  const [row] = await db
    .select()
    .from(neuroEvaluationsTable)
    .where(eq(neuroEvaluationsTable.id, id));

  if (!row) {
    console.warn(`#${id}: not found — skipping.`);
    return "skipped";
  }
  if (row.rubricVersion === NEURO_RUBRIC_VERSION) {
    console.log(`#${id}: already at rubric ${NEURO_RUBRIC_VERSION} — skipping.`);
    return "skipped";
  }
  const paperText = row.extractedText ?? "";
  if (paperText.trim().length < 200) {
    console.warn(`#${id}: no usable cached extractedText (${paperText.length} chars) — skipping.`);
    return "failed";
  }

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      await db
        .update(neuroEvaluationsTable)
        .set({ status: "analyzing", updatedAt: new Date() })
        .where(eq(neuroEvaluationsTable.id, id));

      const result = await runPaperPipeline(paperText, row.paperUrl, NEURO_CONFIG);
      const { scores, accessions, evidenceItems, codeRepoUrl } = result;
      const dim = scores.dimensionScores;

      await db
        .update(neuroEvaluationsTable)
        .set({
          status: "complete",
          overallScore: scores.overallScore ?? null,
          dataStimulusScore: dim.dataStimulusScore ?? null,
          modelResolvabilityScore: dim.modelResolvabilityScore ?? null,
          simulatorCodeScore: dim.simulatorCodeScore ?? null,
          modelTraceabilityScore: dim.modelTraceabilityScore ?? null,
          modelSpecScore: dim.modelSpecScore ?? null,
          reproPackageScore: dim.reproPackageScore ?? null,
          neuralCodingScore: dim.neuralCodingScore ?? null,
          rubricVersion: result.rubricVersion,
          summary: scores.summary ?? "",
          dataSourcesFound: scores.dataSourcesFound ?? null,
          datasetsFound: scores.datasetsFound ?? null,
          citationsFound: scores.citationsFound ?? null,
          findings: scores.findings ?? "",
          gaps: scores.gaps ?? "",
          recommendations: scores.recommendations ?? "",
          accessions: JSON.stringify(accessions),
          evidenceItems: JSON.stringify(evidenceItems),
          codeRepoUrl: codeRepoUrl ?? null,
          updatedAt: new Date(),
        })
        .where(eq(neuroEvaluationsTable.id, id));

      console.log(
        `#${id}: re-scored -> overall ${scores.overallScore} ` +
          `(NC ${dim.neuralCodingScore}) rubric ${result.rubricVersion}.`,
      );
      return "done";
    } catch (err) {
      const msg = errMessage(err);
      const is429 = /429|rate.?limit|too many requests/i.test(msg);
      if (attempt < MAX_RETRIES) {
        const wait = is429 ? COOLDOWN_MS : 8_000;
        console.warn(`#${id}: attempt ${attempt + 1} failed (${msg}); retrying in ${wait / 1000}s.`);
        await sleep(wait);
        continue;
      }
      console.error(`#${id}: FAILED after ${MAX_RETRIES + 1} attempts — ${msg}`);
      return "failed";
    }
  }
  return "failed";
}

async function main() {
  console.log(
    `Re-scoring ${NEURO_EVAL_IDS.length} corpus papers to rubric ${NEURO_RUBRIC_VERSION} ` +
      `from cached inputs...`,
  );
  let done = 0;
  let skipped = 0;
  const failed: number[] = [];

  for (const id of NEURO_EVAL_IDS) {
    const outcome = await rescoreOne(id);
    if (outcome === "done") done++;
    else if (outcome === "skipped") skipped++;
    else failed.push(id);
    await sleep(GAP_MS);
  }

  console.log(`\nDone. re-scored=${done} skipped=${skipped} failed=${failed.length}`);
  if (failed.length) {
    console.error(`Failed ids: ${failed.join(", ")} — restart the workflow to retry them.`);
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(errMessage(err));
  process.exit(1);
});
