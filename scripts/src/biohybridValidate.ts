/**
 * BioHybridEval scorer-validation harness (the NeuroEval neuro-validate
 * process applied to the BioHybridEval corpus).
 *
 *   (a) TEST-RETEST: the production scorer (claude-sonnet-4-6) re-scores each
 *       subject in a stratified subset PRIMARY_RUNS times.
 *   (b) CROSS-VENDOR: a second vendor's model (gpt-5.4) scores the identical
 *       prompt CROSS_RUNS times.
 *
 * Inputs are reconstructed from the canonical records, never re-extracted:
 * the cached evaluation text (generated-artifacts/biohybrideval/inputs, whose
 * SHA-256 must equal the hash recorded in the canonical result), the canonical
 * pre-critic evidence items and the canonical resolved identifiers. The only
 * live input is the GitHub repo-signals string, fetched ONCE per subject and
 * reused by every trial so all trials see a byte-identical prompt.
 *
 * Subset: within Group A (publication full text) and Group B (repository
 * evidence only) separately, the lowest-, median- and highest-rated subject
 * by canonical overall rating (ties broken by slug) — 6 subjects.
 *
 * NEVER writes to scripts/biohybrideval/results. Output:
 * scripts/biohybrideval/biohybrideval-validation.json (resumable: rewritten
 * after every subject; reused only under identical run conditions).
 *
 * Run: pnpm --filter @workspace/scripts run biohybrid-validate
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import OpenAI from "openai";
import {
  buildScoringPrompt,
  fetchGithubRepoSignals,
  type EvidenceItem,
  type PipelineResult,
} from "@workspace/eval-core";
import { anthropic } from "@workspace/integrations-anthropic-ai";
import { BIOHYBRID_CONFIG, BIOHYBRID_RUBRIC_VERSION } from "./biohybrid/config.js";
import { CORPUS, type Subject } from "./biohybrid/corpus.js";
import type { InputMeta } from "./biohybridEval.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const INPUT_DIR = path.join(ROOT, "generated-artifacts/biohybrideval/inputs");
const RESULT_DIR = path.join(ROOT, "scripts/biohybrideval/results");
export const VALIDATION_OUT = path.join(ROOT, "scripts/biohybrideval/biohybrideval-validation.json");

export const PRIMARY_MODEL = "claude-sonnet-4-6"; // production scorer (lib/eval-core pipeline)
export const CROSS_MODEL = "gpt-5.4"; // cross-vendor model, same as the NeuroEval harness
export const PRIMARY_RUNS = 3;
export const CROSS_RUNS = 2;
const PER_GROUP = 3; // lowest, median, highest per group
const GAP_MS = 3_000;

const DIMS = BIOHYBRID_CONFIG.dimensions;
const DIM_KEYS = DIMS.map((d) => d.key);

let openaiClient: OpenAI | null = null;
const openai = () =>
  (openaiClient ??= new OpenAI({
    baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
    apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  }));

interface Result extends PipelineResult {
  subject: Subject;
  input: InputMeta;
  inputSha256: string;
}

export interface Trial {
  model: string;
  dims: Record<string, number>;
  overall: number;
}

export interface Stat { mean: number; sd: number; range: number; n: number }

export interface SubjectValidation {
  slug: string;
  repo: string;
  group: "A" | "B";
  inputSha256: string;
  canonical: { dims: Record<string, number>; overall: number };
  /** keyed by dimension key plus "overall" */
  stats: Record<string, { primary: Stat; cross: Stat; crossDelta: number; absCrossDelta: number; canonicalDrift: number }>;
  rawTrials: { primary: Trial[]; cross: Trial[] };
}

export interface ValidationFile {
  generatedAt: string;
  complete: boolean;
  rubricVersion: string;
  primaryModel: string;
  crossModel: string;
  primaryRuns: number;
  crossRuns: number;
  subset: string[];
  subjects: SubjectValidation[];
  /** keyed by dimension key plus "overall" */
  aggregate: Record<string, {
    meanTestRetestSD: number;
    maxTestRetestRange: number;
    meanAbsCrossDelta: number;
    meanCrossDelta: number;
    pearsonPrimaryVsCross: number | null;
    meanAbsCanonicalDrift: number;
  }>;
}

// ---- helpers ----------------------------------------------------------------
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;
function sd(xs: number[]) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}
function pearson(x: number[], y: number[]): number | null {
  if (x.length < 3) return null;
  const mx = mean(x), my = mean(y);
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < x.length; i++) {
    num += (x[i] - mx) * (y[i] - my);
    dx += (x[i] - mx) ** 2;
    dy += (y[i] - my) ** 2;
  }
  return dx && dy ? round(num / Math.sqrt(dx * dy), 3) : null;
}
function clamp(n: number) {
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : NaN;
}
function parseJSON<T>(text: string): T {
  return JSON.parse(text.trim().replace(/^```json\n?/, "").replace(/^```\n?/, "").replace(/\n?```$/, "")) as T;
}
/** Weighted overall, unrounded, computed the same way as the report. */
function weighted(dims: Record<string, number>) {
  return DIMS.reduce((a, d) => a + dims[d.key] * d.weight, 0);
}
/** A trial missing any dimension is an error (retried), never coerced to 0. */
function toTrial(model: string, raw: { scores?: Record<string, unknown> }): Trial {
  const dims: Record<string, number> = {};
  const missing: string[] = [];
  for (const k of DIM_KEYS) {
    const v = clamp(Number(raw.scores?.[k]));
    if (Number.isNaN(v) || raw.scores?.[k] == null) missing.push(k);
    dims[k] = v;
  }
  if (missing.length) throw new Error(`${model} response missing dimension scores: ${missing.join(", ")}`);
  return { model, dims, overall: round(weighted(dims), 2) };
}

async function withRetry<T>(label: string, fn: () => Promise<T>, tries = 6): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      const status = (err as { status?: number })?.status;
      const wait = status === 429 ? Math.max(30_000, 5_000 * 2 ** i) : 2_000 * 2 ** i;
      console.warn(`  [retry ${i + 1}/${tries}] ${label}: ${(err as Error).message} — waiting ${wait}ms`);
      await sleep(wait);
    }
  }
  throw last;
}

const scorePrimary = (prompt: string) =>
  withRetry(PRIMARY_MODEL, async () => {
    const msg = await anthropic.messages.create(
      { model: PRIMARY_MODEL, max_tokens: 8192, messages: [{ role: "user", content: prompt }] },
      { timeout: 240_000, maxRetries: 0 },
    );
    const block = msg.content[0];
    if (block.type !== "text") throw new Error("Unexpected Anthropic response type");
    return toTrial(PRIMARY_MODEL, parseJSON(block.text));
  });

const scoreCross = (prompt: string) =>
  withRetry(CROSS_MODEL, async () => {
    const c = await openai().chat.completions.create(
      {
        model: CROSS_MODEL,
        max_completion_tokens: 8192,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      },
      { timeout: 240_000, maxRetries: 0 },
    );
    return toTrial(CROSS_MODEL, parseJSON(c.choices[0]?.message?.content ?? ""));
  });

// ---- subset -----------------------------------------------------------------
const groupOf = (r: Result): "A" | "B" =>
  r.input.textSourceUsed === "pmc" || r.input.textSourceUsed === "arxiv" ? "A" : "B";

export function selectSubset(results: Result[]): Result[] {
  const picks: Result[] = [];
  for (const g of ["A", "B"] as const) {
    const sorted = results
      .filter((r) => groupOf(r) === g)
      .sort((a, b) => weighted(a.scores.dimensionScores) - weighted(b.scores.dimensionScores) || a.subject.slug.localeCompare(b.subject.slug));
    const idx = [...new Set(Array.from({ length: PER_GROUP }, (_, i) => Math.round((i * (sorted.length - 1)) / (PER_GROUP - 1))))];
    picks.push(...idx.map((i) => sorted[i]));
  }
  return picks;
}

const stat = (xs: number[]): Stat => ({ mean: round(mean(xs), 2), sd: round(sd(xs), 2), range: round(Math.max(...xs) - Math.min(...xs), 1), n: xs.length });

function aggregate(subjects: SubjectValidation[]): ValidationFile["aggregate"] {
  const out: ValidationFile["aggregate"] = {};
  for (const k of [...DIM_KEYS, "overall"]) {
    const s = subjects.map((v) => v.stats[k]);
    out[k] = {
      meanTestRetestSD: round(mean(s.map((x) => x.primary.sd)), 2),
      maxTestRetestRange: s.length ? round(Math.max(...s.map((x) => x.primary.range)), 1) : 0,
      meanAbsCrossDelta: round(mean(s.map((x) => x.absCrossDelta)), 1),
      meanCrossDelta: round(mean(s.map((x) => x.crossDelta)), 1),
      pearsonPrimaryVsCross: pearson(s.map((x) => x.primary.mean), s.map((x) => x.cross.mean)),
      meanAbsCanonicalDrift: round(mean(s.map((x) => Math.abs(x.canonicalDrift))), 1),
    };
  }
  return out;
}

async function main() {
  const results: Result[] = [];
  for (const s of CORPUS) {
    const r = JSON.parse(await readFile(path.join(RESULT_DIR, `${s.slug}.json`), "utf8")) as Result;
    if (r.rubricVersion !== BIOHYBRID_RUBRIC_VERSION) throw new Error(`${s.slug}: canonical result is rubric ${r.rubricVersion}`);
    results.push(r);
  }
  const subset = selectSubset(results);
  console.log(
    `BioHybridEval scorer validation — rubric ${BIOHYBRID_RUBRIC_VERSION}\n` +
      `Primary ${PRIMARY_MODEL} x${PRIMARY_RUNS} | Cross ${CROSS_MODEL} x${CROSS_RUNS}\n` +
      `Subset: ${subset.map((r) => `${r.subject.slug} (${groupOf(r)}, ${r.scores.overallScore})`).join(", ")}\n`,
  );

  const subjects: SubjectValidation[] = [];
  if (existsSync(VALIDATION_OUT)) {
    try {
      const prev = JSON.parse(await readFile(VALIDATION_OUT, "utf8")) as ValidationFile;
      const same =
        prev.rubricVersion === BIOHYBRID_RUBRIC_VERSION && prev.primaryModel === PRIMARY_MODEL && prev.crossModel === CROSS_MODEL &&
        prev.primaryRuns === PRIMARY_RUNS && prev.crossRuns === CROSS_RUNS &&
        JSON.stringify(prev.subset) === JSON.stringify(subset.map((r) => r.subject.slug));
      if (same) {
        for (const v of prev.subjects) {
          const canon = subset.find((r) => r.subject.slug === v.slug);
          if (canon && canon.inputSha256 === v.inputSha256) subjects.push(v);
        }
        if (subjects.length) console.log(`Resuming: ${subjects.map((v) => v.slug).join(", ")} already scored.\n`);
      }
    } catch { /* foreign or malformed file: start fresh */ }
  }

  const write = async (complete: boolean) => {
    const order = subset.map((r) => r.subject.slug);
    subjects.sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug));
    const out: ValidationFile = {
      generatedAt: new Date().toISOString(), complete, rubricVersion: BIOHYBRID_RUBRIC_VERSION,
      primaryModel: PRIMARY_MODEL, crossModel: CROSS_MODEL, primaryRuns: PRIMARY_RUNS, crossRuns: CROSS_RUNS,
      subset: order, subjects, aggregate: aggregate(subjects),
    };
    await writeFile(VALIDATION_OUT, JSON.stringify(out, null, 2) + "\n");
    return out;
  };

  for (const r of subset) {
    const s = r.subject;
    if (subjects.some((v) => v.slug === s.slug)) continue;
    const text = await readFile(path.join(INPUT_DIR, `${s.slug}.txt`), "utf8");
    if (sha256(text) !== r.inputSha256) throw new Error(`${s.slug}: cached input hash does not match the canonical result`);
    // Canonical scoring saw the extraction set only; critic items were merged afterwards.
    const evidence: EvidenceItem[] = r.evidenceItems.filter((e) => e.section !== "Critic Review");
    const repoUrl = r.codeRepoUrl ?? `https://github.com/${s.repo}`;
    const signals = await fetchGithubRepoSignals(repoUrl, BIOHYBRID_CONFIG.registry.extract);
    const prompt = buildScoringPrompt(BIOHYBRID_CONFIG, text, evidence, r.accessions, signals?.text ?? null);
    console.log(`${s.slug} (Group ${groupOf(r)}, canonical ${r.scores.overallScore}) ...`);

    const primary: Trial[] = [];
    for (let i = 0; i < PRIMARY_RUNS; i++) { primary.push(await scorePrimary(prompt)); await sleep(GAP_MS); }
    const cross: Trial[] = [];
    for (let i = 0; i < CROSS_RUNS; i++) { cross.push(await scoreCross(prompt)); await sleep(GAP_MS); }

    const canonDims = r.scores.dimensionScores;
    const canonOverall = round(weighted(canonDims), 2);
    const stats: SubjectValidation["stats"] = {};
    for (const k of [...DIM_KEYS, "overall"]) {
      const pick = (t: Trial) => (k === "overall" ? t.overall : t.dims[k]);
      const p = stat(primary.map(pick)), c = stat(cross.map(pick));
      const canon = k === "overall" ? canonOverall : canonDims[k];
      stats[k] = {
        primary: p, cross: c,
        crossDelta: round(c.mean - p.mean, 1), absCrossDelta: round(Math.abs(c.mean - p.mean), 1),
        canonicalDrift: round(p.mean - canon, 1),
      };
    }
    subjects.push({
      slug: s.slug, repo: s.repo, group: groupOf(r), inputSha256: r.inputSha256,
      canonical: { dims: canonDims, overall: canonOverall }, stats, rawTrials: { primary, cross },
    });
    const o = stats.overall;
    console.log(`   overall: primary ${o.primary.mean} (SD ${o.primary.sd}, range ${o.primary.range}) | cross ${o.cross.mean} | delta ${o.crossDelta} | drift vs canonical ${o.canonicalDrift}`);
    await write(false);
  }

  const out = await write(true);
  const a = out.aggregate.overall;
  console.log(`\nOverall: mean test-retest SD ${a.meanTestRetestSD}, max range ${a.maxTestRetestRange}, mean |cross delta| ${a.meanAbsCrossDelta}, r ${a.pearsonPrimaryVsCross}`);
  console.log(`Wrote ${VALIDATION_OUT}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
