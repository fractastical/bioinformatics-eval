/**
 * NeuroEval scorer-validation harness.
 *
 * Addresses two methodology critiques of the NeuroEval corpus:
 *   (a) TEST-RETEST reliability — the same primary model (claude-sonnet-4-6,
 *       the production scorer) re-scores each paper N times so we can report
 *       per-dimension run-to-run variance (SD + range). This quantifies how
 *       much of a score is scorer stochasticity vs. signal.
 *   (b) CROSS-MODEL agreement — a SECOND, cross-vendor model (gpt-5.4, NOT the
 *       Opus publish gate) scores the identical inputs so we can report the
 *       per-dimension and overall delta between vendors.
 *
 * It re-scores a stratified subset of the corpus using the CACHED canonical
 * scoring inputs persisted in the DB (extractedText + evidenceItems +
 * accessions + codeRepoUrl) — the only re-fetched input is the live GitHub
 * repo-signals string (deterministic repo metadata, fetched ONCE per paper and
 * reused across every trial so all trials see byte-identical inputs).
 *
 * It NEVER writes to neuro_evaluations; canonical scores are untouched. Results
 * are written to scripts/neuroeval_validation.json for the report builder.
 *
 * Run: pnpm --filter @workspace/scripts run neuro-validate
 */

import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import OpenAI from "openai";
import { eq } from "drizzle-orm";
import { db, neuroEvaluationsTable, type NeuroEvaluation } from "@workspace/db";
import {
  buildScoringPrompt,
  fetchGithubRepoSignals,
  type EvidenceItem,
  type ResolvedAccession,
} from "@workspace/eval-core";
import { NEURO_CONFIG, NEURO_RUBRIC_VERSION } from "@workspace/neuro-config";
import { anthropic } from "@workspace/integrations-anthropic-ai";

// The production scorer (mirrors PIPELINE_MODEL in lib/eval-core/src/pipeline.ts).
const PRIMARY_MODEL = "claude-sonnet-4-6";
// Cross-vendor sanity model. Deliberately NOT the Opus publish gate.
const CROSS_MODEL = "gpt-5.4";

const PRIMARY_RUNS = 3; // test-retest repeats on the primary model
const CROSS_RUNS = 2; // repeats on the cross-vendor model
const SUBSET_SIZE = 6; // stratified papers across the score range
const COI_ID = 10; // author-self-scored entry — always include in the audit

const DIM_KEYS = NEURO_CONFIG.dimensions.map((d) => d.key);
const DIM_WEIGHT: Record<string, number> = Object.fromEntries(
  NEURO_CONFIG.dimensions.map((d) => [d.key, d.weight]),
);

const openai = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
});

// ---- small helpers ----------------------------------------------------------

function parseJSON<T>(text: string): T {
  const cleaned = text
    .trim()
    .replace(/^```json\n?/, "")
    .replace(/^```\n?/, "")
    .replace(/\n?```$/, "");
  return JSON.parse(cleaned) as T;
}

function clamp(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Recompute the weighted overall locally — never trust the model's arithmetic. */
function weightedOverall(dims: Record<string, number>): number {
  let overall = 0;
  for (const k of DIM_KEYS) overall += clamp(dims[k] ?? 0) * DIM_WEIGHT[k];
  return Math.round(overall);
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

/** Sample standard deviation (n-1); 0 when fewer than two samples. */
function sd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1);
  return Math.sqrt(v);
}

function range(xs: number[]): number {
  if (!xs.length) return 0;
  return Math.max(...xs) - Math.min(...xs);
}

function round(n: number, dp = 2): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withRetry<T>(label: string, fn: () => Promise<T>, tries = 6): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      // Token-per-minute rate limits need a long cool-down, not a quick retry:
      // the budget only refills as the 60s window slides.
      let wait = status === 429 ? Math.max(30_000, 5_000 * 2 ** i) : 1_500 * 2 ** i;
      console.warn(`  [retry ${i + 1}/${tries}] ${label}: ${(err as Error).message} — waiting ${wait}ms`);
      await sleep(wait);
    }
  }
  throw lastErr;
}

interface RawScores {
  scores?: Record<string, number>;
}

interface Trial {
  model: string;
  dims: Record<string, number>;
  overall: number;
}

// ---- scorers ----------------------------------------------------------------

function normalizeDims(raw: RawScores): Record<string, number> {
  const dims: Record<string, number> = {};
  for (const k of DIM_KEYS) dims[k] = clamp(raw.scores?.[k] ?? 0);
  return dims;
}

async function scorePrimary(prompt: string): Promise<Trial> {
  const message = await withRetry(`${PRIMARY_MODEL}`, () =>
    anthropic.messages.create(
      {
        model: PRIMARY_MODEL,
        max_tokens: 8192,
        messages: [{ role: "user", content: prompt }],
      },
      { timeout: 180_000, maxRetries: 0 },
    ),
  );
  const block = message.content[0];
  if (block.type !== "text") throw new Error("Unexpected Anthropic response type");
  const raw = parseJSON<RawScores>(block.text);
  const dims = normalizeDims(raw);
  return { model: PRIMARY_MODEL, dims, overall: weightedOverall(dims) };
}

async function scoreCross(prompt: string): Promise<Trial> {
  const completion = await withRetry(`${CROSS_MODEL}`, () =>
    openai.chat.completions.create(
      {
        model: CROSS_MODEL,
        max_completion_tokens: 8192,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      },
      { timeout: 180_000, maxRetries: 0 },
    ),
  );
  const content = completion.choices[0]?.message?.content ?? "";
  const raw = parseJSON<RawScores>(content);
  const dims = normalizeDims(raw);
  return { model: CROSS_MODEL, dims, overall: weightedOverall(dims) };
}

// ---- subset selection -------------------------------------------------------

function selectSubset(rows: NeuroEvaluation[]): NeuroEvaluation[] {
  const sorted = [...rows].sort((a, b) => (a.overallScore ?? 0) - (b.overallScore ?? 0));
  const picks = new Map<number, NeuroEvaluation>();
  for (let i = 0; i < SUBSET_SIZE; i++) {
    const idx = Math.round((i * (sorted.length - 1)) / (SUBSET_SIZE - 1));
    picks.set(sorted[idx].id, sorted[idx]);
  }
  const coi = rows.find((r) => r.id === COI_ID);
  if (coi) picks.set(coi.id, coi);
  return [...picks.values()].sort((a, b) => (b.overallScore ?? 0) - (a.overallScore ?? 0));
}

// ---- per-paper stats --------------------------------------------------------

function dimStats(trials: Trial[], key: "overall" | string) {
  const vals = trials.map((t) => (key === "overall" ? t.overall : t.dims[key]));
  return { mean: round(mean(vals), 1), sd: round(sd(vals), 2), range: round(range(vals), 1), n: vals.length };
}

async function main() {
  const all = await db.select().from(neuroEvaluationsTable);
  const complete = all.filter((r) => r.status === "complete" && r.extractedText);
  if (!complete.length) throw new Error("No complete evaluations with cached extractedText found.");

  const subset = selectSubset(complete);
  console.log(
    `\nNeuroEval scorer validation — rubric ${NEURO_RUBRIC_VERSION}\n` +
      `Primary: ${PRIMARY_MODEL} ×${PRIMARY_RUNS} (test-retest) | Cross: ${CROSS_MODEL} ×${CROSS_RUNS}\n` +
      `Subset (${subset.length} papers): ${subset.map((s) => `#${s.id}`).join(", ")}\n`,
  );

  const perPaper: any[] = [];
  const outPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "neuroeval_validation.json");

  // Resume support: if a prior (possibly interrupted) run left partial results
  // for the SAME subset, reuse the already-scored papers and only score the
  // remainder. This makes the run idempotent under rate-limit interruptions.
  const scoredIds = new Set<number>();
  if (existsSync(outPath)) {
    try {
      const prev = JSON.parse(readFileSync(outPath, "utf8"));
      const prevIds: number[] = Array.isArray(prev.subsetIds) ? prev.subsetIds : [];
      // Only reuse a prior artifact produced under IDENTICAL run conditions —
      // same subset, rubric, models, and run counts — so a config change can't
      // silently contaminate the aggregates with mismatched partial results.
      const compatible =
        prevIds.length === subset.length &&
        subset.every((s) => prevIds.includes(s.id)) &&
        prev.rubricVersion === NEURO_RUBRIC_VERSION &&
        prev.primaryModel === PRIMARY_MODEL &&
        prev.crossModel === CROSS_MODEL &&
        prev.primaryRuns === PRIMARY_RUNS &&
        prev.crossRuns === CROSS_RUNS;
      if (compatible && Array.isArray(prev.perPaper)) {
        for (const p of prev.perPaper) {
          perPaper.push(p);
          scoredIds.add(p.id);
        }
        if (scoredIds.size)
          console.log(
            `Resuming: ${scoredIds.size} paper(s) already scored (${[...scoredIds].map((i) => `#${i}`).join(", ")}); scoring the rest.\n`,
          );
      }
    } catch {
      /* ignore a malformed/foreign artifact and score from scratch */
    }
  }

  const aggOf = (key: string) => {
    const primSD = perPaper.map((p) => p.dims[key].primary.sd);
    const primRange = perPaper.map((p) => p.dims[key].primary.range);
    const absDelta = perPaper.map((p) => p.dims[key].absCrossDelta);
    return {
      meanTestRetestSD: round(mean(primSD), 2),
      maxTestRetestRange: primRange.length ? round(Math.max(...primRange), 1) : 0,
      meanAbsCrossModelDelta: round(mean(absDelta), 1),
    };
  };

  // Assemble the full artifact from whatever has been scored so far and write it
  // to disk. Called after EVERY paper (complete:false) so an interrupted run
  // still leaves valid partial results, and once at the end (complete:true).
  function assembleAndWrite(complete: boolean) {
    const aggregate: Record<string, any> = { overall: aggOf("overall") };
    for (const k of DIM_KEYS) aggregate[k] = aggOf(k);
    const px = perPaper.map((p) => p.dims.overall.primary.mean as number);
    const cx = perPaper.map((p) => p.dims.overall.cross.mean as number);
    const pearson = (() => {
      const mp = mean(px);
      const mc = mean(cx);
      let num = 0;
      let dp = 0;
      let dc = 0;
      for (let i = 0; i < px.length; i++) {
        num += (px[i] - mp) * (cx[i] - mc);
        dp += (px[i] - mp) ** 2;
        dc += (cx[i] - mc) ** 2;
      }
      return dp && dc ? round(num / Math.sqrt(dp * dc), 3) : null;
    })();
    const out = {
      generatedAt: new Date().toISOString(),
      complete,
      rubricVersion: NEURO_RUBRIC_VERSION,
      primaryModel: PRIMARY_MODEL,
      crossModel: CROSS_MODEL,
      primaryRuns: PRIMARY_RUNS,
      crossRuns: CROSS_RUNS,
      subsetIds: subset.map((s) => s.id),
      papersScored: perPaper.length,
      overallConcordancePearson: pearson,
      aggregate,
      perPaper,
    };
    writeFileSync(outPath, JSON.stringify(out, null, 2));
    return { aggregate, pearson };
  }

  for (const row of subset) {
    if (scoredIds.has(row.id)) {
      console.log(`Skipping #${row.id} (already scored).`);
      continue;
    }
    const paperText = row.extractedText ?? "";
    // The DB persists MERGED evidence: the extraction set PLUS critic-challenged
    // items (the latter tagged section "Critic Review"). Canonical scoring
    // (agentScorePaper in lib/eval-core/src/pipeline.ts) ran on the PRE-critic
    // extraction set only, so reconstruct exactly that here — otherwise the
    // validation prompt would carry critic items the original score never saw.
    const allEvidence: EvidenceItem[] = row.evidenceItems ? JSON.parse(row.evidenceItems) : [];
    const evidenceItems: EvidenceItem[] = allEvidence.filter((e) => e.section !== "Critic Review");
    const accessions: ResolvedAccession[] = row.accessions ? JSON.parse(row.accessions) : [];
    const repoUrl =
      row.codeRepoUrl ?? (row.paperUrl && row.paperUrl.includes("github.com") ? row.paperUrl : null);

    // Fetch repo signals ONCE so every trial sees identical inputs.
    const repoSignals = await fetchGithubRepoSignals(repoUrl, NEURO_CONFIG.registry.extract);
    const prompt = buildScoringPrompt(
      NEURO_CONFIG,
      paperText,
      evidenceItems,
      accessions,
      repoSignals?.text ?? null,
    );

    console.log(`Scoring #${row.id} "${row.title.slice(0, 60)}" (canonical overall ${row.overallScore}) ...`);

    // Run trials SEQUENTIALLY (identical inputs). The Anthropic endpoint is
    // token-per-minute rate limited, so firing the repeats concurrently bursts
    // past the budget; serial calls keep us under it. Papers are also processed
    // sequentially.
    const primaryTrials: Trial[] = [];
    for (let i = 0; i < PRIMARY_RUNS; i++) primaryTrials.push(await scorePrimary(prompt));
    const crossTrials: Trial[] = [];
    for (let i = 0; i < CROSS_RUNS; i++) crossTrials.push(await scoreCross(prompt));

    const dims: Record<string, any> = {};
    for (const k of [...DIM_KEYS, "overall"]) {
      const p = dimStats(primaryTrials, k);
      const c = dimStats(crossTrials, k);
      dims[k] = {
        primary: p,
        cross: c,
        crossDelta: round(c.mean - p.mean, 1),
        absCrossDelta: round(Math.abs(c.mean - p.mean), 1),
      };
    }

    const entry = {
      id: row.id,
      title: row.title,
      canonicalOverall: row.overallScore,
      canonicalDrift: round((dims.overall.primary.mean as number) - (row.overallScore ?? 0), 1),
      isCOI: row.id === COI_ID,
      dims,
      rawTrials: { primary: primaryTrials, cross: crossTrials },
    };
    perPaper.push(entry);

    console.log(
      `   overall: primary ${dims.overall.primary.mean} (SD ${dims.overall.primary.sd}, range ${dims.overall.primary.range}) ` +
        `| cross ${dims.overall.cross.mean} | delta ${dims.overall.crossDelta}`,
    );
    assembleAndWrite(false);
  }

  const { aggregate, pearson } = assembleAndWrite(true);

  console.log("\n=== AGGREGATE ===");
  console.log(
    `Overall test-retest SD (mean): ${aggregate.overall.meanTestRetestSD} pts | ` +
      `max run-to-run range: ${aggregate.overall.maxTestRetestRange} pts`,
  );
  console.log(`Overall cross-model mean |delta|: ${aggregate.overall.meanAbsCrossModelDelta} pts`);
  console.log(`Overall cross-vendor concordance (Pearson r): ${pearson}`);
  console.log(`\nWrote ${outPath}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
