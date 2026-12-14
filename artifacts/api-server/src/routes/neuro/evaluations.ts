import { Router } from "express";
import { db, neuroEvaluationsTable } from "@workspace/db";
import { eq, desc, avg, count } from "drizzle-orm";
import { z } from "zod";
import multer from "multer";
import fs from "fs/promises";
import { runPaperPipeline, extractPdfText, looksLikePdf } from "@workspace/eval-core";
import { NEURO_CONFIG } from "@workspace/neuro-config";
import { fetchPaperText } from "../../lib/paperFetch";

const router = Router();

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25MB

const upload = multer({
  dest: "/tmp/uploads/",
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const okMime =
      file.mimetype === "application/pdf" || file.mimetype === "application/octet-stream";
    const okExt = file.originalname.toLowerCase().endsWith(".pdf");
    if (okMime && okExt) cb(null, true);
    else cb(new Error("Only PDF files are accepted"));
  },
});

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Mark an evaluation as failed; clears any prior scores so a failed rerun can't
// leave stale success data behind.
async function markEvalError(id: number, message: string) {
  await db
    .update(neuroEvaluationsTable)
    .set({
      status: "error",
      summary: message.slice(0, 1000),
      overallScore: null,
      dataStimulusScore: null,
      modelResolvabilityScore: null,
      simulatorCodeScore: null,
      modelTraceabilityScore: null,
      modelSpecScore: null,
      reproPackageScore: null,
      neuralCodingScore: null,
      rubricVersion: null,
      dataSourcesFound: null,
      datasetsFound: null,
      citationsFound: null,
      findings: null,
      gaps: null,
      recommendations: null,
      accessions: null,
      evidenceItems: null,
      modelSheet: null,
      recordingMetrics: null,
      sourceData: null,
      updatedAt: new Date(),
    })
    .where(eq(neuroEvaluationsTable.id, id));
}

// Run the full multi-agent pipeline and persist results
async function runEvaluation(evaluationId: number, paperText: string, paperUrl: string | null) {
  try {
    await db
      .update(neuroEvaluationsTable)
      .set({ status: "analyzing", extractedText: paperText.slice(0, 50000), updatedAt: new Date() })
      .where(eq(neuroEvaluationsTable.id, evaluationId));

    const result = await runPaperPipeline(paperText, paperUrl, NEURO_CONFIG);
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
      .where(eq(neuroEvaluationsTable.id, evaluationId));
  } catch (err) {
    await markEvalError(evaluationId, `Evaluation failed: ${errMessage(err)}`);
  }
}

function serializeEval(row: typeof neuroEvaluationsTable.$inferSelect) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// GET /neuro/evaluations
router.get("/evaluations", async (_req, res) => {
  const rows = await db.select().from(neuroEvaluationsTable).orderBy(desc(neuroEvaluationsTable.createdAt));
  res.json(rows.map(serializeEval));
});

// Derive a human-readable fallback title from a submission URL when the caller
// supplies none. GitHub repo URLs become "owner/repo (repository)" rather than
// the useless "github.com paper" that the old hostname-only fallback produced.
function deriveTitleFromUrl(paperUrl: string): string {
  try {
    const u = new URL(paperUrl);
    const host = u.hostname.replace(/^www\./, "");
    if (host === "github.com") {
      const seg = u.pathname.split("/").filter(Boolean);
      if (seg.length >= 2) return `${seg[0]}/${seg[1]} (repository)`;
      if (seg.length === 1) return `${seg[0]} (GitHub)`;
    }
    return `${host} paper`;
  } catch {
    return "Untitled paper";
  }
}

// POST /neuro/evaluations (URL)
router.post("/evaluations", async (req, res) => {
  const schema = z.object({
    paperUrl: z.string().url(),
    title: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid request body" }); return; }
  const { paperUrl, title } = parsed.data;

  const [row] = await db
    .insert(neuroEvaluationsTable)
    .values({ title: (title && title.trim()) || deriveTitleFromUrl(paperUrl), paperUrl, status: "pending" })
    .returning();

  res.status(201).json(serializeEval(row));

  void (async () => {
    try {
      const text = await fetchPaperText(paperUrl);
      await runEvaluation(row.id, text, paperUrl);
    } catch (err) {
      await markEvalError(row.id, errMessage(err));
    }
  })();
});

// POST /neuro/evaluations/upload (PDF)
router.post("/evaluations/upload", upload.single("file"), async (req, res) => {
  if (!req.file) { res.status(400).json({ error: "No file uploaded" }); return; }
  const filePath = req.file.path;
  const originalname = req.file.originalname;
  const title = ((req.body?.title as string) ?? "").trim() || originalname || "Uploaded PDF";

  let buf: Buffer;
  try {
    buf = await fs.readFile(filePath);
  } catch {
    await fs.unlink(filePath).catch(() => {});
    res.status(400).json({ error: "Could not read uploaded file" });
    return;
  }
  if (!looksLikePdf(new Uint8Array(buf))) {
    await fs.unlink(filePath).catch(() => {});
    res.status(400).json({ error: "Uploaded file is not a valid PDF" });
    return;
  }

  const [row] = await db
    .insert(neuroEvaluationsTable)
    .values({ title, pdfFilename: originalname, status: "pending" })
    .returning();

  res.status(201).json(serializeEval(row));

  void (async () => {
    try {
      const { text } = await extractPdfText(new Uint8Array(buf));
      if (text.length < 200) {
        throw new Error(
          "Could not extract readable text from this PDF (it may be scanned images without OCR).",
        );
      }
      await runEvaluation(row.id, text, null);
    } catch (err) {
      await markEvalError(row.id, `PDF extraction failed: ${errMessage(err)}`);
    } finally {
      await fs.unlink(filePath).catch(() => {});
    }
  })();
});

// GET /neuro/evaluations/:id
router.get("/evaluations/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db.select().from(neuroEvaluationsTable).where(eq(neuroEvaluationsTable.id, id));
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(serializeEval(row));
});

// DELETE /neuro/evaluations/:id
router.delete("/evaluations/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(neuroEvaluationsTable).where(eq(neuroEvaluationsTable.id, id));
  res.status(204).end();
});

// POST /neuro/evaluations/:id/rerun
router.post("/evaluations/:id/rerun", async (req, res) => {
  const id = Number(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db.select().from(neuroEvaluationsTable).where(eq(neuroEvaluationsTable.id, id));
  if (!row) { res.status(404).json({ error: "Not found" }); return; }

  await db.update(neuroEvaluationsTable).set({ status: "pending", updatedAt: new Date() }).where(eq(neuroEvaluationsTable.id, id));
  const [updated] = await db.select().from(neuroEvaluationsTable).where(eq(neuroEvaluationsTable.id, id));
  res.json(serializeEval(updated));

  void (async () => {
    try {
      const paperText = row.paperUrl ? await fetchPaperText(row.paperUrl) : (row.extractedText ?? "");
      if (!paperText || paperText.trim().length < 50) {
        throw new Error("No paper content available to re-evaluate.");
      }
      await runEvaluation(id, paperText, row.paperUrl);
    } catch (err) {
      await markEvalError(id, errMessage(err));
    }
  })();
});

// GET /neuro/stats
router.get("/stats", async (_req, res) => {
  const [stats] = await db.select({
    totalEvaluations: count(neuroEvaluationsTable.id),
    averageOverallScore: avg(neuroEvaluationsTable.overallScore),
    averageDataStimulusScore: avg(neuroEvaluationsTable.dataStimulusScore),
    averageModelResolvabilityScore: avg(neuroEvaluationsTable.modelResolvabilityScore),
    averageNeuralCodingScore: avg(neuroEvaluationsTable.neuralCodingScore),
  }).from(neuroEvaluationsTable);

  const statusRows = await db
    .select({ status: neuroEvaluationsTable.status, cnt: count(neuroEvaluationsTable.id) })
    .from(neuroEvaluationsTable)
    .groupBy(neuroEvaluationsTable.status);

  const statusBreakdown: Record<string, number> = {};
  for (const r of statusRows) statusBreakdown[r.status] = Number(r.cnt);

  const recentRows = await db
    .select().from(neuroEvaluationsTable).orderBy(desc(neuroEvaluationsTable.createdAt)).limit(5);

  res.json({
    totalEvaluations: Number(stats.totalEvaluations) || 0,
    averageOverallScore: Number(stats.averageOverallScore) || 0,
    averageDataStimulusScore: Number(stats.averageDataStimulusScore) || 0,
    averageModelResolvabilityScore: Number(stats.averageModelResolvabilityScore) || 0,
    averageNeuralCodingScore: Number(stats.averageNeuralCodingScore) || 0,
    statusBreakdown,
    recentEvaluations: recentRows.map(serializeEval),
  });
});

export default router;
