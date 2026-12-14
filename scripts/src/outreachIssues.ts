/**
 * Post independent-evaluation feedback issues to the GitHub repos of NeuroEval
 * corpus papers, inviting maintainers to correct/validate their scores.
 *
 * Safety model (mirrors the repo's draft-then-publish pattern):
 *   - DRY-RUN by default: renders every issue + verifies each repo resolves and
 *     has issues enabled, but creates NOTHING. Review the output first.
 *   - --post actually creates the issues via the Replit `github` connector.
 *   - A hard COI/exclusion guard refuses to ever post to the author's own repos.
 *
 * Usage:
 *   pnpm --filter @workspace/scripts run outreach-issues                 # dry-run, pilot set
 *   pnpm --filter @workspace/scripts run outreach-issues -- --ids 2,3    # dry-run, custom ids
 *   pnpm --filter @workspace/scripts run outreach-issues -- --post       # CREATE issues (pilot set)
 */
import { ReplitConnectors } from "@replit/connectors-sdk";
import { inArray } from "drizzle-orm";
import { db, neuroEvaluationsTable } from "@workspace/db";

const ZENODO_DOI_URL = "https://doi.org/10.5281/zenodo.20690622";

// Default pilot set. Each entry pins the CANONICAL repo (the pipeline's detected
// code_repo_url is sometimes an examples repo or a stale org), plus a short
// display name for the issue title.
interface RepoTarget {
  owner: string;
  repo: string;
  projectName: string;
}
const PILOT: Record<number, RepoTarget> = {
  2: { owner: "brian-team", repo: "brian2", projectName: "Brian 2" },
  21: { owner: "AllenInstitute", repo: "bmtk", projectName: "BMTK" },
  3: { owner: "suny-downstate-medical-center", repo: "netpyne", projectName: "NetPyNE" },
  6: { owner: "BindsNET", repo: "bindsnet", projectName: "BindsNET" },
  13: { owner: "arbor-sim", repo: "arbor", projectName: "Arbor" },
};
const DEFAULT_IDS = Object.keys(PILOT).map(Number);

// Hard guard: never solicit "feedback" on the author's own / author-adjacent
// repos (conflict of interest — disclosed in the report, self-assessment).
const EXCLUDED_OWNERS = new Set(["fractastical"]);
const EXCLUDED_REPOS = new Set([
  "fractastical/connectome_harmonics",
  "HopkinsPsychedelic/connectome_harmonic_core",
]);

function parseGithubRepo(url: string | null): RepoTarget | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    if (u.hostname !== "github.com" && u.hostname !== "www.github.com") return null;
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
    if (!m) return null;
    return { owner: m[1], repo: m[2], projectName: m[2] };
  } catch {
    return null;
  }
}

function round(n: number | null): number | null {
  return n == null ? null : Math.round(n);
}

// Reproducibility score = dims 1-6 renormalized to 100 (excludes the
// applicability-gated dim-7), matching the report's split reporting.
function repScore(overall: number, dim7: number): number {
  return Math.round((overall - 0.25 * dim7) / 0.75);
}

function renderIssue(project: string, overall: number, rep: number) {
  const title = `Independent reproducibility/transparency evaluation of ${project} — feedback welcome`;
  const body = `Hi — apologies for the unsolicited issue; feel free to close if it's not useful.

I run **NeuroEval**, an open, independent project that scores computational- and biohybrid-neuroscience papers on data/stimulus disclosure, dataset/model resolvability, code availability, model-to-code traceability, model-spec clarity, and reproducibility packaging (7 weighted dimensions, 0–100). It's automated (LLM-based), but the rubric and a scorer-validation study (test–retest + cross-vendor agreement, Pearson r ≈ 0.99) are documented in a citable report: **${ZENODO_DOI_URL}**.

**${project}** scored **${overall}/100 overall** (**${rep}/100** on the transparency/reproducibility axes alone). One note so the number isn't misread: the 7th dimension (neural-coding / information-theoretic rigor, 25% weight) is **not applicable** to infrastructure/simulator tools, so it's scored a neutral 50 by design — it doesn't count against you.

I'm reaching out because automated scoring can miss things a maintainer would catch instantly — a dataset that *is* declared, a CI/repro workflow I overlooked, a versioned release I didn't resolve. **If anything looks wrong, I'll re-score** — the scores are provisional and corrections are the whole point.

Two quick questions if you have a moment:
1. Does the overall score match how you'd characterize the project's reproducibility?
2. Is there a transparency artifact (data declaration, environment pin, repro script) you'd want an evaluator to find that isn't obvious from the paper?

Thanks for the tool — and for considering this. No reply needed if you'd rather pass.`;
  return { title, body };
}

function client() {
  return new ReplitConnectors();
}

async function repoMeta(owner: string, repo: string) {
  const res = await client().proxy("github", `/repos/${owner}/${repo}`, { method: "GET" });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return { ok: false as const, status: res.status, detail: text.slice(0, 160) };
  }
  const j = (await res.json()) as { has_issues?: boolean; archived?: boolean; full_name?: string };
  return {
    ok: true as const,
    hasIssues: j.has_issues ?? true,
    archived: j.archived ?? false,
    fullName: j.full_name ?? `${owner}/${repo}`,
  };
}

async function createIssue(owner: string, repo: string, title: string, body: string) {
  const res = await client().proxy("github", `/repos/${owner}/${repo}/issues`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, body }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`create issue failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const j = (await res.json()) as { html_url?: string; number?: number };
  return { url: j.html_url ?? "", number: j.number ?? 0 };
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const doPost = args.includes("--post");
  const idsIdx = args.indexOf("--ids");
  const ids =
    idsIdx >= 0 && args[idsIdx + 1]
      ? args[idsIdx + 1].split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n))
      : DEFAULT_IDS;

  if (ids.length === 0) {
    console.error("No valid ids. Pass --ids 2,3,6 or use the default pilot set.");
    process.exit(1);
  }

  console.log(`Mode: ${doPost ? "POST (will CREATE issues)" : "DRY-RUN (no issues created)"}`);
  console.log(`Eval ids: ${ids.join(", ")}\n`);

  const rows = await db
    .select()
    .from(neuroEvaluationsTable)
    .where(inArray(neuroEvaluationsTable.id, ids));
  const byId = new Map(rows.map((r) => [r.id, r]));

  let created = 0;
  let skipped = 0;

  for (const id of ids) {
    const row = byId.get(id);
    if (!row) {
      console.log(`#${id}: NOT FOUND in neuro_evaluations — skipped\n`);
      skipped++;
      continue;
    }

    const target = PILOT[id] ?? parseGithubRepo(row.codeRepoUrl);
    if (!target) {
      console.log(
        `#${id} "${row.title}": no usable GitHub repo (code_repo_url=${row.codeRepoUrl ?? "null"}) — skipped\n`,
      );
      skipped++;
      continue;
    }

    const full = `${target.owner}/${target.repo}`;
    if (EXCLUDED_OWNERS.has(target.owner) || EXCLUDED_REPOS.has(full)) {
      console.log(`#${id} ${full}: EXCLUDED (conflict of interest) — skipped\n`);
      skipped++;
      continue;
    }

    if (row.status !== "complete" || row.overallScore == null || row.neuralCodingScore == null) {
      console.log(`#${id} ${full}: eval not complete / missing scores — skipped\n`);
      skipped++;
      continue;
    }

    const overall = round(row.overallScore)!;
    const rep = repScore(row.overallScore, row.neuralCodingScore);
    const { title, body } = renderIssue(target.projectName, overall, rep);

    // Verify the repo resolves and accepts issues (read-only; safe in dry-run).
    const meta = await repoMeta(target.owner, target.repo);
    if (!meta.ok) {
      console.log(`#${id} ${full}: repo check FAILED (${meta.status}) ${meta.detail} — skipped\n`);
      skipped++;
      continue;
    }
    const flags = [meta.archived ? "ARCHIVED" : null, meta.hasIssues ? null : "ISSUES DISABLED"]
      .filter(Boolean)
      .join(", ");

    console.log(`#${id} → ${meta.fullName}  (overall ${overall}, rep ${rep})${flags ? `  [${flags}]` : ""}`);
    console.log(`  Title: ${title}`);

    if (!meta.hasIssues) {
      console.log(`  Issues are disabled on this repo — skipped\n`);
      skipped++;
      continue;
    }

    if (!doPost) {
      console.log(`  --- body ---\n${body.split("\n").map((l) => "  " + l).join("\n")}\n`);
      continue;
    }

    try {
      const { url, number } = await createIssue(target.owner, target.repo, title, body);
      console.log(`  ✅ Created issue #${number}: ${url}\n`);
      created++;
    } catch (e) {
      console.log(`  ❌ ${(e as Error).message}\n`);
      skipped++;
    }
  }

  console.log(
    doPost
      ? `Done. Created ${created} issue(s), skipped ${skipped}.`
      : `Dry-run complete. ${ids.length - skipped} issue(s) would be created, ${skipped} skipped. Re-run with --post to create them.`,
  );
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
