/**
 * BioFormEval (formerly MorphoEval) Zenodo release.
 *   review  — integrated Opus content review of the manuscript (writes integrated-review.json)
 *   draft   — new-version draft under the v0.8 concept; uploads + verifies files (reversible)
 *   publish — strict metadata gate on the stored draft, then publish (IRREVERSIBLE)
 */
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { ZenodoClient, validateForPublish, passesPublishGate } from "@workspace/zenodo";
import { anthropic } from "@workspace/integrations-anthropic-ai";

const root = fileURLToPath(new URL("../../generated-artifacts/bioformeval-preprint", import.meta.url));
const PRIOR_RECORD = 23680705; // MorphoEval v0.8
const VERSION = "0.9";
const TODAY = "2026-12-02";
const FILES = ["BioFormEval-Evidence-Audit.pdf", "BioFormEval-source-and-evidence.zip", "BioFormEval-subject-assessments.csv"];
const client = new ZenodoClient({ token: process.env.ZENODO_TOKEN_PRODUCTION!, sandbox: false });
const save = (name: string, data: unknown) => writeFile(`${root}/${name}`, JSON.stringify(data, null, 2));
const load = async (name: string) => JSON.parse(await readFile(`${root}/${name}`, "utf8"));
const mode = process.argv[2];

if (mode === "review") {
  const text = await readFile(`${root}/BioFormEval-Evidence-Audit.md`, "utf8");
  const response = await anthropic.messages.create({
    model: "claude-opus-4-8", max_tokens: 3500,
    messages: [{ role: "user", content: `Review this complete preprint for publication-blocking internal inconsistencies, unsupported claims and materially misleading reporting. Today is ${TODAY}. Edition ${VERSION} is separate from rubric 0.1.0. The framework was renamed from MorphoEval to BioFormEval in this edition; permanent identifiers intentionally keep the lowercase morphoeval form. This is a descriptive framework and evidence audit, not new biological validation. Source inspections and limitations are intentionally disclosed. Do not demand new experiments. Return strict JSON { "verdict": "pass" or "revise", "issues": [{"severity":"high" or "medium" or "low","problem":"...","fix":"..."}], "summary":"..." }. High means a factual or internal-consistency blocker, not a stylistic suggestion.\n\n${text}` }],
  });
  const raw = response.content.map(b => b.type === "text" ? b.text : "").join("\n");
  const result = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  await save("integrated-review.json", { manuscriptSha256: createHash("sha256").update(text).digest("hex"), ...result });
  console.log(JSON.stringify(result));
} else if (mode === "draft") {
  const review = await load("integrated-review.json");
  const manuscript = await readFile(`${root}/BioFormEval-Evidence-Audit.md`);
  if (review.manuscriptSha256 !== createHash("sha256").update(manuscript).digest("hex")
    || !["pass", "revise"].includes(review.verdict) || !Array.isArray(review.issues)
    || review.issues.some((i: any) => !["medium", "low"].includes(i.severity)))
    throw new Error("Integrated content review missing, stale or blocked");
  const metadata = (await load("zenodo-metadata.json")).metadata;
  if (metadata.version !== VERSION) throw new Error("Wrong edition");
  const parent = await client.resolveLatestDeposition(PRIOR_RECORD);
  const draft = await client.newVersionDraft(parent);
  await save("zenodo-draft-receipt.json", { id: draft.id, parent, environment: "production" });
  for (const file of FILES) {
    const bytes = await readFile(`${root}/${file}`);
    await client.uploadFile(draft.bucketUrl, file, bytes);
    if (!(await client.fetchFile(draft.id, file)).equals(bytes)) throw new Error(`Uploaded bytes mismatch: ${file}`);
    console.log("Verified upload:", file);
  }
  await client.updateMetadata(draft.id, metadata);
  const stored = await client.getRawDeposition(draft.id);
  console.log("DRAFT", JSON.stringify({ id: draft.id, parent, title: stored.metadata.title, version: stored.metadata.version,
    files: (stored.files ?? []).map((f: any) => f.filename), edit: stored.links?.html }));
} else if (mode === "publish") {
  const { id } = await load("zenodo-draft-receipt.json");
  const stored = await client.getRawDeposition(id);
  const names = (stored.files ?? []).map((f: any) => f.filename).sort();
  if (JSON.stringify(names) !== JSON.stringify([...FILES].sort())) throw new Error(`Unexpected draft files: ${names}`);
  if (stored.metadata.version !== VERSION) throw new Error("Wrong stored edition");
  const strict = await validateForPublish(stored.metadata, TODAY);
  await save("stored-metadata-review.json", strict);
  if (!passesPublishGate(strict)) throw new Error(`Stored metadata gate blocked: ${JSON.stringify(strict)}`);
  const published = await client.publish(id);
  await save("zenodo-publication-receipt.json", { id, version: VERSION, ...published });
  console.log("PUBLISHED", JSON.stringify({ id, ...published }));
} else {
  throw new Error("Use review, draft or publish");
}
