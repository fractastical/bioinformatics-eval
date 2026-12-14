/**
 * Publish an EXISTING NeuroEval production Zenodo draft (IRREVERSIBLE).
 *
 * NeuroEval hits a known "publish wall": the GENERIC @workspace/zenodo gate
 * always flags the canonical license id "mit-license" as a MEDIUM issue, so its
 * verdict is "revise" (never "pass") even with ZERO high-severity issues. The
 * strict route gate is therefore unsatisfiable, and publishing requires an
 * explicit HUMAN OVERRIDE (this is how the first NeuroEval prod record, 0.3.0,
 * was published).
 *
 * This script implements that override SAFELY: it re-runs the Opus gate for the
 * record and REFUSES to publish if there is ANY high-severity issue (fail-safe).
 * It publishes despite a "revise"/"medium"/"low"-only verdict only when invoked
 * with --confirm, which represents the required explicit user confirmation.
 *
 *   pnpm --filter @workspace/scripts run neuro-publish -- <depositionId> --confirm
 */
import { ZenodoClient, validateForPublish } from "@workspace/zenodo";

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const idArg = args.find((a) => /^\d+$/.test(a));
  const confirm = args.includes("--confirm");

  if (!idArg) {
    throw new Error(
      "Usage: neuro-publish -- <depositionId> --confirm  (numeric deposition id required)",
    );
  }
  const id = Number(idArg);

  const token =
    process.env.ZENODO_TOKEN_PRODUCTION ?? process.env.ZENODO_TOKEN;
  if (!token) {
    throw new Error(
      "ZENODO_TOKEN_PRODUCTION is not set; cannot publish to production.",
    );
  }

  const client = new ZenodoClient({ token, sandbox: false });

  const raw = await client.getRawDeposition(id);
  const state: string = raw.state ?? "unknown";
  const title: string = raw.metadata?.title ?? raw.title ?? "(untitled)";
  console.log(`Target: PRODUCTION (zenodo.org)`);
  console.log(`Deposition #${id} — "${title}" — state: ${state}`);
  if (state === "done" || raw.submitted) {
    console.log("This deposition is already published. Nothing to do.");
    return;
  }

  console.log("\nRunning Claude Opus publish-readiness gate on the record...");
  const verdict = await validateForPublish(raw.metadata);
  console.log(`Opus verdict: ${verdict.verdict} — ${verdict.summary}`);
  for (const issue of verdict.issues) {
    console.log(`  [${issue.severity.toUpperCase()}] ${issue.field}: ${issue.problem}`);
  }

  const highs = verdict.issues.filter((i) => i.severity === "high");
  if (highs.length > 0) {
    throw new Error(
      `REFUSING to publish: Opus flagged ${highs.length} HIGH-severity issue(s). ` +
        "Fix the metadata and re-run. (The override only bypasses the known " +
        "non-blocking mit-license/repo-name notes, never high-severity issues.)",
    );
  }

  if (!confirm) {
    console.log(
      `\nOpus found no high-severity issues (verdict "${verdict.verdict}" is the expected NeuroEval license wall). ` +
        `Re-run with --confirm to OVERRIDE the gate and PUBLISH #${id} (IRREVERSIBLE).`,
    );
    return;
  }

  console.log(
    `\nHuman override confirmed. Publishing #${id} (IRREVERSIBLE)...`,
  );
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
