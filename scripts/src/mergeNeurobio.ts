/**
 * One-shot migration: copy the standalone NeuroBio (biohybrid/wetware) corpus into
 * the unified NeuroEval `neuro_evaluations` table.
 *
 * Context: NeuroBio was merged into NeuroEval as a single unified app. The 6
 * neuro_bio_evaluations rows are copied verbatim (new serial ids) into
 * neuro_evaluations, carrying their cached extractedText + Source-Data Sheet so the
 * wetware rescore (neuro-rescore-wetware) can re-evaluate them under the unified
 * NEURO_CONFIG (rubric 0.3.0) without re-fetching any URLs.
 *
 * The source neuro_bio_* tables are LEFT INTACT as a backup — this only inserts.
 * Idempotent guard: refuses to run twice by checking a marker file; if the marker
 * exists it prints the previously-migrated ids and exits without duplicating rows.
 *
 * The migrated rows keep their original rubricVersion (0.1.0) so the wetware rescore
 * can target exactly "rows not yet at the unified rubric". The new ids are written to
 * scripts/migrated-wetware-ids.json for the rescore step.
 *
 * Run: pnpm --filter @workspace/scripts run merge-neurobio
 */

import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { db, neuroBioEvaluationsTable, neuroEvaluationsTable } from "@workspace/db";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MARKER_PATH = join(__dirname, "..", "migrated-wetware-ids.json");

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function main() {
  if (existsSync(MARKER_PATH)) {
    const prior = JSON.parse(readFileSync(MARKER_PATH, "utf8"));
    console.log(
      `Marker ${MARKER_PATH} already exists — migration already ran.\n` +
        `Previously migrated new ids: ${JSON.stringify(prior)}\n` +
        `Refusing to re-insert. Delete the marker only if you intend to migrate again.`,
    );
    process.exit(0);
  }

  const rows = await db.select().from(neuroBioEvaluationsTable);
  console.log(`Found ${rows.length} neuro_bio_evaluations rows to migrate.`);
  if (rows.length === 0) {
    console.log("Nothing to migrate.");
    process.exit(0);
  }

  const mapping: { oldId: number; newId: number; title: string }[] = [];

  for (const r of rows) {
    const [inserted] = await db
      .insert(neuroEvaluationsTable)
      .values({
        title: r.title,
        paperUrl: r.paperUrl,
        pdfFilename: r.pdfFilename,
        extractedText: r.extractedText,
        status: r.status,
        overallScore: r.overallScore,
        dataStimulusScore: r.dataStimulusScore,
        modelResolvabilityScore: r.modelResolvabilityScore,
        simulatorCodeScore: r.simulatorCodeScore,
        modelTraceabilityScore: r.modelTraceabilityScore,
        modelSpecScore: r.modelSpecScore,
        reproPackageScore: r.reproPackageScore,
        neuralCodingScore: r.neuralCodingScore,
        rubricVersion: r.rubricVersion,
        summary: r.summary,
        dataSourcesFound: r.dataSourcesFound,
        datasetsFound: r.datasetsFound,
        citationsFound: r.citationsFound,
        findings: r.findings,
        gaps: r.gaps,
        recommendations: r.recommendations,
        accessions: r.accessions,
        evidenceItems: r.evidenceItems,
        codeRepoUrl: r.codeRepoUrl,
        // Source-Data Sheet carries over directly; modelSheet/recordingMetrics
        // start null and are populated by the wetware rescore.
        sourceData: r.sourceData,
        modelSheet: null,
        recordingMetrics: null,
        createdAt: r.createdAt,
      })
      .returning({ id: neuroEvaluationsTable.id });

    mapping.push({ oldId: r.id, newId: inserted.id, title: r.title });
    console.log(`  neuro_bio #${r.id} -> neuro #${inserted.id}  (${r.title.slice(0, 60)})`);
  }

  const newIds = mapping.map((m) => m.newId);
  writeFileSync(MARKER_PATH, JSON.stringify(newIds, null, 2) + "\n", "utf8");

  console.log(`\nMigrated ${mapping.length} rows. New neuro_evaluations ids: ${JSON.stringify(newIds)}`);
  console.log(`Wrote marker ${MARKER_PATH}.`);
  console.log(`Next: run the wetware rescore to re-evaluate these under the unified rubric.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(errMessage(err));
  process.exit(1);
});
