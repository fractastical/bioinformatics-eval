/**
 * BioHybridEval corpus runner — the NeuroEval process applied to the
 * Biohybrids directory repositories.
 *
 * Phase 1 (inputs): for each subject, assemble the evaluation text from the
 * pinned repository (README, file tree, leading source files at the pinned
 * commit) and the associated publication's full text (PMC E-utilities or arXiv
 * PDF) or, for paywalled papers, the Europe PMC abstract. Inputs are cached in
 * generated-artifacts/biohybrideval/inputs (not committed: they contain
 * third-party paper text) and their SHA-256 is recorded in each result.
 *
 * Phase 2 (scoring): runs the shared eval-core pipeline with BIOHYBRID_CONFIG
 * and writes one JSON result per subject to scripts/biohybrideval/results.
 *
 * Resumable: subjects whose result already exists at the current rubric are
 * skipped. Serial calls with a 429 cool-down. Run as a managed workflow.
 *
 * Run: pnpm --filter @workspace/scripts run biohybrid-eval
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractPdfText, runPaperPipeline } from "@workspace/eval-core";
import { BIOHYBRID_CONFIG, BIOHYBRID_RUBRIC_VERSION } from "./biohybrid/config.js";
import { CORPUS, PINNED_ON, type Subject } from "./biohybrid/corpus.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
export const INPUT_DIR = path.join(ROOT, "generated-artifacts/biohybrideval/inputs");
export const RESULT_DIR = path.join(ROOT, "scripts/biohybrideval/results");
const UA = "BioHybridEval/0.1 (research provenance evaluator; contact via github.com/fractastical)";
const MAX_TEXT = 50_000;
const COOLDOWN_MS = 30_000;
const GAP_MS = 4_000;
const MAX_RETRIES = 2;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const exists = (p: string) => access(p).then(() => true, () => false);

async function get(url: string, accept?: string): Promise<Response> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": UA, ...(accept ? { Accept: accept } : {}) } });
    if (res.status === 429 || res.status >= 500) {
      await sleep(2000 * 2 ** attempt);
      continue;
    }
    return res;
  }
  throw new Error(`Retry exhausted: ${url}`);
}

const SOURCE_EXT = [".py", ".m", ".ipynb", ".pyx", ".cpp", ".cc", ".h", ".r", ".R", ".js", ".ts", ".mod"];

async function repoEvidence(s: Subject): Promise<{ text: string; fileCount: number }> {
  const treeRes = await get(`https://api.github.com/repos/${s.repo}/git/trees/${s.commit}?recursive=1`, "application/vnd.github+json");
  if (!treeRes.ok) throw new Error(`GitHub tree HTTP ${treeRes.status} for ${s.repo}`);
  const tree = (await treeRes.json()) as { tree: Array<{ path: string; type: string; size?: number }>; truncated: boolean };
  const blobs = tree.tree.filter((t) => t.type === "blob");
  const raw = (p: string) => `https://raw.githubusercontent.com/${s.repo}/${s.commit}/${p.split("/").map(encodeURIComponent).join("/")}`;

  const readmePath = blobs
    .map((b) => b.path)
    .filter((p) => !p.includes("/") && /^readme(\.|$)/i.test(p))[0];
  let readme = "";
  if (readmePath) {
    const r = await get(raw(readmePath));
    if (r.ok) readme = await r.text();
  }
  const treeListing = blobs
    .slice(0, 400)
    .map((b) => `${b.path}${b.size != null ? ` (${b.size} B)` : ""}`)
    .join("\n");

  const sources = blobs
    .filter((b) => SOURCE_EXT.some((e) => b.path.endsWith(e)) && (b.size ?? 0) > 200 && !/(^|\/)(_voxcad|third_party|external|lib)\//i.test(b.path))
    .sort((a, b) => a.path.split("/").length - b.path.split("/").length || (b.size ?? 0) - (a.size ?? 0))
    .slice(0, 3);
  const heads: string[] = [];
  for (const f of sources) {
    const r = await get(raw(f.path));
    if (!r.ok) continue;
    let body = await r.text();
    if (f.path.endsWith(".ipynb")) {
      try {
        const nb = JSON.parse(body) as { cells?: Array<{ cell_type: string; source: string[] | string }> };
        body = (nb.cells ?? [])
          .map((c) => `# [${c.cell_type}]\n${Array.isArray(c.source) ? c.source.join("") : c.source}`)
          .join("\n\n");
      } catch { /* keep raw */ }
    }
    heads.push(`--- ${f.path} (first 3,000 characters) ---\n${body.slice(0, 3000)}`);
  }
  const text = [
    `=== REPOSITORY README (${readmePath ?? "none present"}) ===`,
    readme || "(The repository has no README at this commit.)",
    `=== REPOSITORY FILE TREE (${blobs.length} files${tree.truncated ? ", truncated by GitHub" : ""}; first 400 shown) ===`,
    treeListing,
    `=== LEADING SOURCE FILES ===`,
    heads.join("\n\n") || "(no source files matched)",
  ].join("\n\n");
  return { text, fileCount: blobs.length };
}

async function pmcText(pmcId: string): Promise<string> {
  const res = await get(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=${pmcId}&retmode=xml`);
  if (!res.ok) throw new Error(`PMC efetch HTTP ${res.status}`);
  const xml = await res.text();
  const body = xml.replace(/<ref-list[\s\S]*?<\/ref-list>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s{2,}/g, " ").trim();
  if (body.length < 5000) throw new Error(`PMC${pmcId} returned only ${body.length} characters (full text restricted)`);
  return body;
}

async function arxivText(id: string): Promise<string> {
  const res = await get(`https://arxiv.org/pdf/${id}`);
  if (!res.ok) throw new Error(`arXiv PDF HTTP ${res.status}`);
  const { text } = await extractPdfText(new Uint8Array(await res.arrayBuffer()));
  if (text.length < 2000) throw new Error(`arXiv ${id}: only ${text.length} characters extracted`);
  return text.replace(/\s{2,}/g, " ");
}

async function europePmcAbstract(doi: string): Promise<string | null> {
  const res = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&query=${encodeURIComponent(`DOI:"${doi}"`)}`);
  if (!res.ok) return null;
  const d = (await res.json()) as { resultList?: { result?: Array<{ abstractText?: string }> } };
  const a = d.resultList?.result?.[0]?.abstractText;
  return a ? a.replace(/<[^>]+>/g, " ").replace(/\s{2,}/g, " ").trim() : null;
}

export interface InputMeta {
  slug: string;
  sha256: string;
  chars: number;
  paperChars: number;
  repoFiles: number;
  textSourceUsed: string;
  builtAt: string;
}

async function buildInput(s: Subject): Promise<InputMeta> {
  const file = path.join(INPUT_DIR, `${s.slug}.txt`);
  const metaFile = path.join(INPUT_DIR, `${s.slug}.meta.json`);
  if (await exists(metaFile)) return JSON.parse(await readFile(metaFile, "utf8")) as InputMeta;

  const repo = await repoEvidence(s);
  let paper = "";
  let used: string = s.textSource;
  if (s.textSource === "pmc" && s.pmcId) paper = await pmcText(s.pmcId);
  else if (s.textSource === "arxiv" && s.arxivId) paper = await arxivText(s.arxivId);
  else if (s.paperDoi) {
    const abs = await europePmcAbstract(s.paperDoi);
    if (abs) { paper = `ABSTRACT ONLY (full text not openly available):\n${abs}`; used = "repo+abstract"; }
  }

  const header = [
    `EVALUATION SUBJECT: GitHub repository ${s.repo}, pinned at commit ${s.commit} (default-branch HEAD on ${PINNED_ON}).`,
    `Repository URL: https://github.com/${s.repo}/tree/${s.commit}`,
    `Lab: ${s.lab}. Listed researchers: ${s.researchers.join(", ")}.`,
    s.paperTitle
      ? `Associated publication: "${s.paperTitle}" (DOI ${s.paperDoi}). Link basis: ${s.linkBasis}`
      : `Associated publication: none identified. ${s.linkBasis}`,
    `Evidence supplied below: ${used === "pmc" ? "publication full text (PMC)" : used === "arxiv" ? "publication full text (arXiv PDF)" : used === "repo+abstract" ? "repository evidence plus publication abstract only" : "repository evidence only"}.`,
  ].join("\n");

  // Paper-backed subjects: a compact README first (scorer sees ~20k chars), then the paper.
  const text = paper && used !== "repo+abstract"
    ? [header, repo.text.slice(0, 6000), "=== PUBLICATION FULL TEXT ===", paper].join("\n\n").slice(0, MAX_TEXT)
    : [header, paper ? `=== PUBLICATION ===\n${paper}` : "", repo.text].filter(Boolean).join("\n\n").slice(0, MAX_TEXT);

  const meta: InputMeta = {
    slug: s.slug, sha256: sha256(text), chars: text.length, paperChars: paper.length,
    repoFiles: repo.fileCount, textSourceUsed: used, builtAt: new Date().toISOString(),
  };
  await writeFile(file, text);
  await writeFile(metaFile, JSON.stringify(meta, null, 2));
  return meta;
}

async function scoreOne(s: Subject, meta: InputMeta): Promise<"done" | "skipped" | "failed"> {
  const out = path.join(RESULT_DIR, `${s.slug}.json`);
  if (await exists(out)) {
    const prev = JSON.parse(await readFile(out, "utf8")) as { rubricVersion?: string; inputSha256?: string };
    if (prev.rubricVersion === BIOHYBRID_RUBRIC_VERSION && prev.inputSha256 === meta.sha256) return "skipped";
  }
  const text = await readFile(path.join(INPUT_DIR, `${s.slug}.txt`), "utf8");
  if (sha256(text) !== meta.sha256) throw new Error(`${s.slug}: cached input changed since its hash was recorded`);
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const started = Date.now();
      const result = await runPaperPipeline(text, `https://github.com/${s.repo}`, BIOHYBRID_CONFIG);
      const missing = BIOHYBRID_CONFIG.dimensions.filter((d) => typeof result.scores.dimensionScores[d.key] !== "number");
      if (missing.length) throw new Error(`missing dimension scores: ${missing.map((d) => d.key).join(", ")}`);
      await writeFile(out, JSON.stringify({
        subject: s, input: meta, inputSha256: meta.sha256,
        model: "claude-sonnet-4-6", scoredAt: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000),
        ...result,
      }, null, 2));
      return "done";
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`${s.slug}: attempt ${attempt + 1} failed: ${msg}`);
      if (attempt < MAX_RETRIES) await sleep(/429|rate/i.test(msg) ? COOLDOWN_MS * 2 : COOLDOWN_MS);
    }
  }
  return "failed";
}

async function main() {
  await mkdir(INPUT_DIR, { recursive: true });
  await mkdir(RESULT_DIR, { recursive: true });
  const only = process.argv.includes("--inputs-only");
  const tally = { done: 0, skipped: 0, failed: 0, inputFailed: 0 };
  for (const s of CORPUS) {
    let meta: InputMeta;
    try {
      meta = await buildInput(s);
      console.log(`${s.slug}: input ${meta.chars} chars (${meta.textSourceUsed}, paper ${meta.paperChars}, ${meta.repoFiles} repo files)`);
    } catch (err) {
      tally.inputFailed++;
      console.error(`${s.slug}: INPUT FAILED: ${err instanceof Error ? err.message : err}`);
      continue;
    }
    if (only) continue;
    const r = await scoreOne(s, meta);
    tally[r]++;
    console.log(`${s.slug}: ${r}`);
    if (r === "done") await sleep(GAP_MS);
  }
  console.log(`BioHybridEval run complete: ${JSON.stringify(tally)}`);
  if (tally.failed || tally.inputFailed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
