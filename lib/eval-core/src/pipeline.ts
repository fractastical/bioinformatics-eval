// Config-driven multi-agent paper evaluation pipeline.
// Agent A (extract evidence) → GitHub repo signals → Agent B (resolve accessions)
// → Agent C (score) ∥ Agent D (critic). The domain (bio vs neuro) is injected
// entirely through the DomainConfig.

import { anthropic } from "@workspace/integrations-anthropic-ai";
import { fetchGithubRepoSignals } from "./githubSignals";
import { cleanIdentifierCandidates } from "./identifierHygiene";
import { buildExtractionPrompt, buildScoringPrompt, buildCriticPrompt } from "./prompts";
import type {
  DomainConfig,
  EvidenceItem,
  GenericScores,
  PaperEvidenceExtraction,
  PipelineResult,
  ResolvedAccession,
} from "./types";

const PIPELINE_MODEL = "claude-sonnet-4-6";

function parseJSON<T>(text: string): T {
  const cleaned = text.trim().replace(/^```json\n?/, "").replace(/^```\n?/, "").replace(/\n?```$/, "");
  return JSON.parse(cleaned) as T;
}

async function agentExtractEvidence(config: DomainConfig, paperText: string): Promise<PaperEvidenceExtraction> {
  const prompt = buildExtractionPrompt(config, paperText);
  const message = await anthropic.messages.create({
    model: PIPELINE_MODEL,
    max_tokens: 8192,
    messages: [{ role: "user", content: prompt }],
  });
  const block = message.content[0];
  if (block.type !== "text") throw new Error("Unexpected AI response type");
  try {
    return parseJSON<PaperEvidenceExtraction>(block.text);
  } catch {
    return { codeRepoUrl: null, accessionCandidates: [], evidenceItems: [], sourceData: null, modelSheet: null, recordingMetrics: null };
  }
}

interface RawScores {
  scores: Record<string, number>;
  overallScore?: number;
  summary: string;
  dataSourcesFound: number;
  datasetsFound: number;
  citationsFound: number;
  findings: string;
  gaps: string;
  recommendations: string;
}

function clamp(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

async function agentScorePaper(
  config: DomainConfig,
  paperText: string,
  evidenceItems: EvidenceItem[],
  resolvedAccessions: ResolvedAccession[],
  repoSignals: string | null,
): Promise<GenericScores> {
  const prompt = buildScoringPrompt(config, paperText, evidenceItems, resolvedAccessions, repoSignals);
  const message = await anthropic.messages.create({
    model: PIPELINE_MODEL,
    max_tokens: 8192,
    messages: [{ role: "user", content: prompt }],
  });
  const block = message.content[0];
  if (block.type !== "text") throw new Error("Unexpected AI response type");

  const raw = parseJSON<RawScores>(block.text);

  // Normalize the per-dimension scores against the config's dimension keys and
  // recompute the weighted overall ourselves (authoritative — never trust the
  // model's arithmetic for the headline number).
  const dimensionScores: Record<string, number> = {};
  let overall = 0;
  for (const d of config.dimensions) {
    const v = clamp(raw.scores?.[d.key] ?? 0);
    dimensionScores[d.key] = v;
    overall += v * d.weight;
  }

  return {
    overallScore: Math.round(overall),
    dimensionScores,
    summary: raw.summary ?? "",
    dataSourcesFound: raw.dataSourcesFound ?? 0,
    datasetsFound: raw.datasetsFound ?? 0,
    citationsFound: raw.citationsFound ?? 0,
    findings: raw.findings ?? "",
    gaps: raw.gaps ?? "",
    recommendations: raw.recommendations ?? "",
  };
}

async function agentCriticReview(
  config: DomainConfig,
  evidenceItems: EvidenceItem[],
  resolvedAccessions: ResolvedAccession[],
  repoSignals: string | null,
): Promise<{ challengedItems: EvidenceItem[]; additionalGaps: string[] }> {
  const unresolvedAccessions = resolvedAccessions.filter((a) => !a.resolved);
  const positiveItems = evidenceItems.filter((e) => e.evidenceType === "positive");

  if (positiveItems.length === 0 && unresolvedAccessions.length === 0) {
    return { challengedItems: [], additionalGaps: [] };
  }

  const prompt = buildCriticPrompt(config, positiveItems, resolvedAccessions, repoSignals);

  try {
    const message = await anthropic.messages.create({
      model: PIPELINE_MODEL,
      max_tokens: 4096,
      messages: [{ role: "user", content: prompt }],
    });
    const block = message.content[0];
    if (block.type !== "text") return { challengedItems: [], additionalGaps: [] };
    const result = parseJSON<{
      challengedItems: Array<{ originalClaim: string; issue: string; confidence: "low" }>;
      additionalGaps: string[];
    }>(block.text);

    const challenged: EvidenceItem[] = result.challengedItems.map((c) => ({
      claim: c.originalClaim,
      evidenceType: "partial" as const,
      section: "Critic Review",
      span: "",
      issue: c.issue,
      confidence: "low" as const,
    }));

    return { challengedItems: challenged, additionalGaps: result.additionalGaps ?? [] };
  } catch {
    return { challengedItems: [], additionalGaps: [] };
  }
}

export async function runPaperPipeline(
  paperText: string,
  paperUrl: string | null,
  config: DomainConfig,
): Promise<PipelineResult> {
  const extraction = await agentExtractEvidence(config, paperText);

  const repoUrl = extraction.codeRepoUrl ?? (paperUrl && paperUrl.includes("github.com") ? paperUrl : null);
  const repoSignals = await fetchGithubRepoSignals(repoUrl, config.registry.extract);

  const paperAccessions = config.registry.extract(paperText);
  const allCandidateIds = [
    ...extraction.accessionCandidates,
    ...paperAccessions.map((a) => a.identifier),
    ...(repoSignals?.accessions ?? []),
  ];
  // Drop funder-registry ids and Zenodo GitHub-badge numbers (not data
  // identifiers); substitute the repository's real Zenodo archive DOI if found.
  const { ids: uniqueIds } = await cleanIdentifierCandidates([...new Set(allCandidateIds)], paperText, repoUrl);
  const candidateObjects = uniqueIds.map((id) => {
    const found = paperAccessions.find((a) => a.identifier === id) ?? config.registry.extract(id).find((a) => a.identifier === id);
    return found ?? { identifier: id, repository: "Unknown (from repo source)", type: "unknown" };
  });

  const resolvedAccessions = await config.registry.resolve(candidateObjects);

  const [scores, criticResult] = await Promise.all([
    agentScorePaper(config, paperText, extraction.evidenceItems, resolvedAccessions, repoSignals?.text ?? null),
    agentCriticReview(config, extraction.evidenceItems, resolvedAccessions, repoSignals?.text ?? null),
  ]);

  const mergedEvidenceItems: EvidenceItem[] = [...extraction.evidenceItems, ...criticResult.challengedItems];

  if (criticResult.additionalGaps.length > 0) {
    scores.gaps = (scores.gaps ? scores.gaps + "\n" : "") + criticResult.additionalGaps.map((g) => `- [Critic] ${g}`).join("\n");
  }

  return {
    scores,
    accessions: resolvedAccessions,
    evidenceItems: mergedEvidenceItems,
    codeRepoUrl: extraction.codeRepoUrl,
    rubricVersion: config.rubricVersion,
    sourceData: config.sourceDataGuidance ? (extraction.sourceData ?? null) : undefined,
    modelSheet: config.modelSheetGuidance ? (extraction.modelSheet ?? null) : undefined,
    recordingMetrics: config.recordingMetricsGuidance ? (extraction.recordingMetrics ?? null) : undefined,
  };
}
