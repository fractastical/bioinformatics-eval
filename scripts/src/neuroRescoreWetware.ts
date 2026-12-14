/**
 * Wetware (biohybrid) rescore harness — unified-merge follow-up.
 *
 * Re-scores ONLY the migrated NeuroBio rows (the new neuro_evaluations ids written
 * to scripts/migrated-wetware-ids.json by merge-neurobio) through the FULL pipeline
 * under the CURRENT unified NEURO_CONFIG / NEURO_RUBRIC_VERSION, persisting all three
 * structured sheets (Source-Data, Model, Recording & Metrics) plus dimension scores.
 *
 * This is deliberately SEPARATE from neuro-rescore: the computational corpus
 * (NEURO_EVAL_IDS) stays at its existing rubric (mixed versions are fine) — only the
 * freshly-migrated wetware papers are re-evaluated against the unified rubric.
 *
 * Faithfulness: re-scores from CACHED extractedText only, never re-fetches URLs
 * (same rationale as neuroRescore). Idempotent/resumable: rows already at
 * NEURO_RUBRIC_VERSION are skipped, so restart the workflow if Anthropic 429s.
 * Because it is long-running and rate-limited, RUN IT AS A MANAGED WORKFLOW.
 *
 * Run: pnpm --filter @workspace/scripts run neuro-rescore-wetware
 */

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import { db, neuroEvaluationsTable } from "@workspace/db";
import { runPaperPipeline } from "@workspace/eval-core";
import { NEURO_CONFIG, NEURO_RUBRIC_VERSION } from "@workspace/neuro-config";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MARKER_PATH = join(__dirname, "..", "migrated-wetware-ids.json");

const COOLDOWN_MS = 30_000;
const GAP_MS = 4_000;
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
          modelSheet: result.modelSheet ? JSON.stringify(result.modelSheet) : null,
          recordingMetrics: result.recordingMetrics ? JSON.stringify(result.recordingMetrics) : null,
          sourceData: result.sourceData ? JSON.stringify(result.sourceData) : null,
          updatedAt: new Date(),
        })
        .where(eq(neuroEvaluationsTable.id, id));

      console.log(
        `#${id}: re-scored -> overall ${scores.overallScore} ` +
          `(NC ${dim.neuralCodingScore}) rubric ${result.rubricVersion}` +
          ` [sheets: src=${!!result.sourceData} model=${!!result.modelSheet} rec=${!!result.recordingMetrics}].`,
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
  if (!existsSync(MARKER_PATH)) {
    console.error(
      `Marker ${MARKER_PATH} not found. Run merge-neurobio first to migrate the wetware corpus.`,
    );
    process.exit(1);
  }
  const ids: number[] = JSON.parse(readFileSync(MARKER_PATH, "utf8"));
  console.log(
    `Re-scoring ${ids.length} migrated wetware papers (${JSON.stringify(ids)}) ` +
      `to rubric ${NEURO_RUBRIC_VERSION} from cached inputs...`,
  );

  let done = 0;
  let skipped = 0;
  const failed: number[] = [];

  for (const id of ids) {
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
