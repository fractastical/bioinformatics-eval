import { anthropic } from "@workspace/integrations-anthropic-ai";
import type {
  MeritCheck,
  MeritReview,
  MeritStatus,
  OpusVerdict,
  ZenodoMetadata,
} from "./types";

/**
 * The pre-publish validator runs on Claude Opus — never the day-to-day Sonnet
 * pipeline. Publishing to Zenodo is irreversible, so a strong model gates it.
 */
export const OPUS_MODEL = "claude-opus-4-8";

/**
 * Generic publish-readiness gate for an arbitrary Zenodo deposition.
 *
 * Unlike the BioEval-corpus-specific deposit script (which validates the
 * description against hardcoded canonical facts), this validator judges any
 * paper's metadata for whether it is COMPLETE and INTERNALLY CONSISTENT enough
 * to become a permanent scholarly record: required fields present, no
 * placeholder/template text, a real author, a sensible license, and a
 * publication_date that is not in the future relative to `today`.
 *
 * Robust schema parsing: a malformed verdict is treated as a blocking high so a
 * parse failure can never silently let an irreversible publish through.
 */
export async function validateForPublish(
  metadata: ZenodoMetadata,
  today: string = new Date().toISOString().slice(0, 10),
): Promise<OpusVerdict> {
  const prompt = `You are a meticulous scholarly-metadata reviewer. Validate the following Zenodo deposition metadata before it is published as a permanent record (publishing is IRREVERSIBLE).

IMPORTANT — current date: today is ${today}. Treat ${today} as "now". A publication_date equal to ${today} is correct and must NOT be flagged as a future date. Only flag publication_date if it is strictly AFTER ${today}.

Judge ONLY publish-readiness of the metadata itself (do not invent external facts you cannot verify). Check:
1. title — present, specific, not a placeholder (e.g. "Untitled", "Test", "TODO", "lorem ipsum").
2. description — present and substantive (an abstract or summary); not empty, not placeholder/template text.
3. creators — at least one creator with a real, non-empty name. An empty author list or a blank/placeholder name is a HIGH issue (a permanent record must be attributable).
4. license — present and a recognizable identifier; access_right consistent with it (e.g. "open" + an open license). NOTE: Zenodo uses legacy lowercase license identifiers — e.g. "mit-license" (the canonical id for the MIT License), "cc-by-4.0", "apache-2.0". These ARE the valid canonical Zenodo ids; do NOT flag them as invalid, non-standard, or as needing conversion to "MIT"/SPDX form.
5. upload_type — present (e.g. "publication" with a publication_type, or "software"/"dataset").
6. publication_date — valid ISO date, not strictly after ${today}.
7. keywords — present and relevant (mild: absence is low/medium, not high).
8. Anything internally inconsistent or obviously misleading for a permanent record.

Severity guide: HIGH = would make the published record wrong, unattributable, or misleading (missing title/description/author, future date, invalid license). MEDIUM/LOW = quality/completeness suggestions.

METADATA TO VALIDATE (JSON):
${JSON.stringify(metadata, null, 2)}

Respond with STRICT JSON only, no prose, no code fences:
{"verdict":"pass"|"revise","issues":[{"severity":"high"|"medium"|"low","field":"...","problem":"...","suggestedFix":"..."}],"summary":"..."}`;

  const resp = await anthropic.messages.create({
    model: OPUS_MODEL,
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });
  const text = resp.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("\n")
    .trim();

  const jsonStart = text.indexOf("{");
  const jsonEnd = text.lastIndexOf("}");
  if (jsonStart === -1 || jsonEnd === -1) {
    return malformed(text);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(jsonStart, jsonEnd + 1));
  } catch {
    return malformed(text);
  }

  const p = parsed as OpusVerdict;
  const isStr = (v: unknown): v is string => typeof v === "string";
  const validIssue = (i: unknown): boolean => {
    if (!i || typeof i !== "object") return false;
    const o = i as Record<string, unknown>;
    return (
      (o.severity === "high" ||
        o.severity === "medium" ||
        o.severity === "low") &&
      isStr(o.field) &&
      isStr(o.problem) &&
      isStr(o.suggestedFix)
    );
  };
  // Validate the FULL schema: every issue's severity must be a known enum so a
  // malformed entry (e.g. "HIGH") can't slip past the `=== "high"` filter and
  // leave highs.length === 0, silently allowing an irreversible publish.
  const wellFormed =
    !!parsed &&
    typeof parsed === "object" &&
    (p.verdict === "pass" || p.verdict === "revise") &&
    isStr(p.summary) &&
    Array.isArray(p.issues) &&
    p.issues.every(validIssue);
  if (!wellFormed) return malformed(text);
  return p;
}

function malformed(raw: string): OpusVerdict {
  return {
    verdict: "revise",
    issues: [
      {
        severity: "high",
        field: "_validator",
        problem: "Opus returned a malformed verdict that could not be parsed.",
        suggestedFix: `Re-run validation; raw output: ${raw.slice(0, 500)}`,
      },
    ],
    summary: "Opus output did not match the expected schema.",
  };
}

/** True if the verdict permits creating a reversible DRAFT (no high issues). */
export function passesDraftGate(v: OpusVerdict): boolean {
  return v.issues.filter((i) => i.severity === "high").length === 0;
}

/** True if the verdict permits an IRREVERSIBLE publish (pass + zero highs). */
export function passesPublishGate(v: OpusVerdict): boolean {
  return (
    v.verdict === "pass" &&
    v.issues.filter((i) => i.severity === "high").length === 0
  );
}

/**
 * The scientific-merit checklist. These are the substantive questions a reviewer
 * asks of a paper — distinct from the publish-readiness metadata gate. Each
 * `key` is stable (the UI/consumers can rely on it); the `label` is the question
 * Opus answers.
 */
export const MERIT_CHECKLIST: ReadonlyArray<{ key: string; label: string }> = [
  { key: "newData", label: "Does it present new data?" },
  { key: "meaningfulCode", label: "Is the attached code meaningful?" },
  { key: "novelContribution", label: "Does it provide something new to the field?" },
];

const MERIT_STATUSES: ReadonlySet<MeritStatus> = new Set<MeritStatus>([
  "yes",
  "partial",
  "no",
  "unclear",
]);

/**
 * INTERNAL scientific-merit review of a paper's actual content (not its
 * metadata). Runs on Claude Opus and answers the fixed `MERIT_CHECKLIST` with a
 * status + grounded rationale per item. Side-effect free; never gates anything.
 *
 * `paperText` is the extracted full text of the paper. A truncated/empty body
 * yields "unclear" answers rather than fabricated ones (the prompt forbids
 * guessing). A malformed Opus response degrades to all-"unclear" so a parse
 * failure can never masquerade as a confident assessment.
 */
export async function reviewMerit(
  paperText: string,
  title?: string,
): Promise<MeritReview> {
  const checklistJson = MERIT_CHECKLIST.map((c) => `  - ${c.key}: ${c.label}`).join("\n");
  const body = paperText.trim().slice(0, 60000);

  const prompt = `You are a rigorous peer reviewer assessing the SCIENTIFIC MERIT of a paper. Answer a fixed checklist based ONLY on the paper's actual content below. Do NOT invent facts you cannot find in the text. If the text is too short, missing, or does not address an item, answer "unclear" — never guess.

${title ? `PAPER TITLE: ${title}\n` : ""}CHECKLIST (answer every item; use the exact key):
${checklistJson}

For each item, choose a status:
- "yes": the paper clearly satisfies the item.
- "partial": partially / weakly satisfies it.
- "no": clearly does not satisfy it.
- "unclear": the text does not provide enough to judge.

Guidance per item:
- newData: "yes" only if the paper reports new empirical data, datasets, measurements, or simulation results it generated. A purely theoretical/review paper with no new data is "no".
- meaningfulCode: judge whether code/simulations are present AND substantive (real, runnable, doing non-trivial work). If no code is described or attached, "no". If mentioned but not substantive/verifiable, "partial" or "unclear".
- novelContribution: whether it advances the field with a new idea, method, result, or synthesis beyond restating known work.

PAPER CONTENT (may be truncated):
"""
${body || "(no extractable text)"}
"""

Respond with STRICT JSON only, no prose, no code fences:
{"checks":[{"key":"newData","status":"yes"|"partial"|"no"|"unclear","rationale":"..."}, ...one per checklist key...],"summary":"..."}`;

  const resp = await anthropic.messages.create({
    model: OPUS_MODEL,
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });
  const text = resp.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("\n")
    .trim();

  const jsonStart = text.indexOf("{");
  const jsonEnd = text.lastIndexOf("}");
  if (jsonStart === -1 || jsonEnd === -1) return malformedMerit();

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(jsonStart, jsonEnd + 1));
  } catch {
    return malformedMerit();
  }

  const o = parsed as { checks?: unknown; summary?: unknown };
  if (!o || typeof o !== "object" || !Array.isArray(o.checks)) {
    return malformedMerit();
  }

  const byKey = new Map<string, { status?: unknown; rationale?: unknown }>();
  for (const raw of o.checks) {
    if (raw && typeof raw === "object" && typeof (raw as any).key === "string") {
      byKey.set((raw as any).key, raw as any);
    }
  }

  // Always return exactly the canonical checklist, in order, regardless of what
  // Opus echoed back — an item Opus dropped or mangled becomes "unclear".
  const checks: MeritCheck[] = MERIT_CHECKLIST.map(({ key, label }) => {
    const got = byKey.get(key);
    const status =
      got && MERIT_STATUSES.has(got.status as MeritStatus)
        ? (got.status as MeritStatus)
        : "unclear";
    const rationale =
      got && typeof got.rationale === "string" && got.rationale.trim()
        ? got.rationale.trim()
        : "Opus did not return a usable answer for this item.";
    return { key, label, status, rationale };
  });

  const summary =
    typeof o.summary === "string" && o.summary.trim()
      ? o.summary.trim()
      : "Scientific-merit review complete.";

  return { checks, summary };
}

function malformedMerit(): MeritReview {
  return {
    checks: MERIT_CHECKLIST.map(({ key, label }) => ({
      key,
      label,
      status: "unclear" as MeritStatus,
      rationale: "Opus returned a response that could not be parsed; re-run the review.",
    })),
    summary: "Opus output did not match the expected schema.",
  };
}
