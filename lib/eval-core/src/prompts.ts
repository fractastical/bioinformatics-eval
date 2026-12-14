// Builds the Agent A / Agent C / Agent D prompts from a DomainConfig. The shared
// scaffolding (evidence discipline, date context, calibration anchor, scoring
// instructions) is domain-agnostic; only the domain noun, the "extract evidence
// for" guidance, and the rubric guideposts vary per domain.

import type { DomainConfig, EvidenceItem, ResolvedAccession, DimensionDef } from "./types";

export function buildExtractionPrompt(config: DomainConfig, paperText: string): string {
  const sourceDataField = config.sourceDataGuidance
    ? `,
  "sourceData": {
    "platform": <datum or null>,
    "electrodesPhysical": <datum or null>,
    "channelsRouted": <datum or null>,
    "stimulationElectrodes": <datum or null>,
    "samplingRateHz": <datum or null>,
    "cellSource": <datum or null>,
    "cellsPlated": <datum or null>,
    "cultures": <datum or null>,
    "sessions": <datum or null>,
    "recordingDuration": <datum or null>,
    "extras": [ { "label": "<other source-data field name>", "value": <datum> } ]
  }`
    : "";

  const sourceDataGuide = config.sourceDataGuidance
    ? `

SOURCE-DATA SHEET — also populate the "sourceData" object above.
Each <datum> is an object: { "value": <number or string or null>, "unit": "<unit or null>", "sourceSpan": "<exact quote from the paper or null>", "confidence": "<high|medium|low>", "caveat": "<important caveat or null>" }.
Use null for ANY field the paper does not actually report — do NOT guess or infer from outside knowledge. If a value comes from a device API, vendor docs, or your own assumption rather than the paper text, set it but record that in "caveat" and lower "confidence".
${config.sourceDataGuidance}`
    : "";

  const modelSheetField = config.modelSheetGuidance
    ? `,
  "modelSheet": {
    "cellType": <datum or null>,
    "morphologySource": <datum or null>,
    "compartments": <datum or null>,
    "ionChannels": <datum or null>,
    "synapseModel": <datum or null>,
    "passiveProperties": <datum or null>,
    "simulator": <datum or null>,
    "integratorTimeStep": <datum or null>,
    "fittingTarget": <datum or null>,
    "modelRepository": <datum or null>,
    "extras": [ { "label": "<other single-neuron model field name>", "value": <datum> } ]
  }`
    : "";

  const modelSheetGuide = config.modelSheetGuidance
    ? `

SINGLE-NEURON MODEL SHEET — also populate the "modelSheet" object above.
Each <datum> is an object: { "value": <number or string or null>, "unit": "<unit or null>", "sourceSpan": "<exact quote from the paper or null>", "confidence": "<high|medium|low>", "caveat": "<important caveat or null>" }.
Use null for ANY field the paper does not actually report — do NOT guess or infer from outside knowledge. If a value comes from a cited model/database (e.g. ModelDB, NeuroMorpho) or your own assumption rather than the paper text, set it but record that in "caveat" and lower "confidence".
${config.modelSheetGuidance}`
    : "";

  const recordingMetricsField = config.recordingMetricsGuidance
    ? `,
  "recordingMetrics": {
    "recordingModality": <datum or null>,
    "electrodeCount": <datum or null>,
    "electrodeType": <datum or null>,
    "neuronCount": <datum or null>,
    "brainRegion": <datum or null>,
    "species": <datum or null>,
    "subjectCount": <datum or null>,
    "sessions": <datum or null>,
    "recordingDuration": <datum or null>,
    "perNeuronStats": [ { "label": "<per-neuron/per-unit statistic name>", "value": <datum> } ],
    "computeMetrics": [ { "name": "<metric>", "task": "<task or null>", "value": <number or string or null>, "unit": "<unit or null>", "baseline": "<chance/baseline or null>", "ceiling": "<upper-bound/ceiling or null>", "method": "<estimator/method or null>", "sourceSpan": "<exact quote or null>", "confidence": "<high|medium|low>", "caveat": "<caveat or null>" } ],
    "extras": [ { "label": "<other recording field name>", "value": <datum> } ]
  }`
    : "";

  const recordingMetricsGuide = config.recordingMetricsGuidance
    ? `

RECORDING & METRICS SHEET — also populate the "recordingMetrics" object above.
Each <datum> is an object: { "value": <number or string or null>, "unit": "<unit or null>", "sourceSpan": "<exact quote from the paper or null>", "confidence": "<high|medium|low>", "caveat": "<important caveat or null>" }.
"perNeuronStats" entries reuse the {label, value:<datum>} shape; "computeMetrics" entries are the FLAT object shown above (NOT a <datum>).
Use null for ANY field the paper does not actually report — do NOT guess or infer from outside knowledge. If a value is computational-only (a simulation with no electrodes), set recording fields to null and capture the modeled unit count under neuronCount with a caveat.
${config.recordingMetricsGuidance}`
    : "";

  return `You are extracting structured evidence from a ${config.domainName} paper for reproducibility evaluation.

Paper content:
${paperText.slice(0, 35000)}

Return ONLY a valid JSON object with this exact structure:
{
  "codeRepoUrl": "<URL of code repository if mentioned, or null>",
  "accessionCandidates": ["<any dataset/model accession IDs mentioned>"],
  "evidenceItems": [
    {
      "claim": "<exact factual claim about data/code availability>",
      "evidenceType": "<positive|missing|partial>",
      "section": "<paper section name>",
      "span": "<exact or paraphrased quote from the paper>",
      "identifier": "<accession/DOI if applicable, or omit>",
      "issue": "<description of problem if evidenceType is missing or partial, or omit>",
      "confidence": "<high|medium|low>"
    }
  ]${sourceDataField}${modelSheetField}${recordingMetricsField}
}

Extract evidence for:
${config.extractionGuidance}

For evidenceType:
- positive: paper explicitly states something (e.g., data deposited at a named repository with an accession)
- missing: something should be stated but is absent (e.g., uses data but no access info)
- partial: partially stated but incomplete (e.g., mentions GitHub but no commit/release)
${sourceDataGuide}${modelSheetGuide}${recordingMetricsGuide}

Be exhaustive. Extract 5-15 evidence items.`;
}

function rubricGuideposts(dimensions: DimensionDef[]): string {
  return dimensions
    .map((d, i) => `${i + 1}. ${d.key} [${d.label}, ${Math.round(d.weight * 100)}pts]: ${d.guidepost}`)
    .join("\n");
}

function weightedFormula(dimensions: DimensionDef[]): string {
  return dimensions.map((d) => `${d.key}*${d.weight}`).join(" + ");
}

export function buildScoringPrompt(
  config: DomainConfig,
  paperText: string,
  evidenceItems: EvidenceItem[],
  resolvedAccessions: ResolvedAccession[],
  repoSignals: string | null,
): string {
  const resolvedSummary = resolvedAccessions
    .map(
      (a) =>
        `${a.identifier} (${a.repository}): ${a.resolved ? "RESOLVED" : "UNRESOLVED"} — ${a.accessStatus}${a.problems.length ? " — " + a.problems.join("; ") : ""}`,
    )
    .join("\n");

  const evidenceSummary = evidenceItems.map((e) => `[${e.evidenceType.toUpperCase()}] ${e.section}: ${e.claim}`).join("\n");

  const scoresShape = config.dimensions.map((d) => `    "${d.key}": <0-100>`).join(",\n");

  return `You are a rigorous ${config.reviewerNoun} scoring a paper on data transparency and reproducibility using a structured rubric.

Paper content (first 20000 chars):
${paperText.slice(0, 20000)}

Pre-extracted evidence:
${evidenceSummary || "No structured evidence extracted."}

Dataset/model accession resolution results:
${resolvedSummary || "No accessions identified."}

${repoSignals ? `Verified code repository signals (fetched live from the GitHub API — treat as authoritative ground truth, more reliable than prose claims):
${repoSignals}

Use these repository signals as the PRIMARY evidence for Code Availability and Reproducibility Package scoring. Differentiate repos by these concrete facts (license, releases, README size, dependency manifests, tests, CI, recency) rather than defaulting to a single "public repo" value.
` : "No code repository signals available (no GitHub repo detected)."}

EVALUATION CONTEXT:
- Today's date is ${new Date().toISOString().slice(0, 10)}. Do NOT treat a paper's publication, preprint, or deposit date as a defect because it is recent or slightly in the future — preprints and versioned archives legitimately carry such dates. NEVER list a "future date" as a reproducibility gap.
- DOIs are registered through different agencies: journal articles via Crossref, data/software deposits (Zenodo, figshare, Dryad) via DataCite. A DOI absent from Crossref is NOT a defect — the resolution results above already query BOTH registries. NEVER penalize a Zenodo DOI for "not resolving in Crossref"; that is a category error.

EVIDENCE DISCIPLINE (avoid infohazards — false negatives erode trust):
- Only report gaps you have POSITIVELY verified from the evidence above. If you could not check something, OMIT it — do not present an unchecked item as a deficiency. Silence is not a finding.
- Specifically forbidden unless the evidence positively shows the problem: claiming a repository is "not confirmed accessible", that an archive's contents are "unverified", or that a Zenodo↔GitHub cross-reference is unconfirmed. If repo signals are present, the repo IS confirmed accessible.
- When source-file scan results or repo signals show datasets/accessions ARE declared in the code, CREDIT data disclosure and resolvability — do NOT write "no accessions/datasets provided" when they appear in the repository.

WHAT 100% LOOKS LIKE (calibration anchor):
- A 100% package: every dataset listed with a resolvable accession/DOI + version + access method; all identifiers resolve with metadata matching the paper; code public + versioned (tagged release or pinned commit) + archived with a DOI + license + dependency manifest with pinned versions + tests + CI; every data-loading step and parameter value traceable to a cited source; a one-command reproducible environment with example data and checksums. Deduct from 100 ONLY for specific, verified missing elements — and say which element is missing.

Score the paper on these ${config.dimensions.length} dimensions. Each score is a CONTINUOUS integer 0-100.

CRITICAL SCORING INSTRUCTIONS:
- The numbered levels below are GUIDEPOSTS, not the only allowed values. Do NOT snap to them.
- Interpolate to any integer between guideposts based on the specific evidence. Two repos that both "lack a release" can still differ by 20+ points if one has a pinned commit, CI, tests, and a thorough README while the other is a bare dump.
- Reserve round numbers (0, 25, 50, 67, 75, 100) only when the evidence genuinely sits exactly on a guidepost. Otherwise pick the precise value the evidence warrants (e.g. 58, 72, 81).
- Differentiate aggressively: if two papers feel similar, find the concrete factors that separate them and let the scores reflect that.

RUBRIC GUIDEPOSTS:
${rubricGuideposts(config.dimensions)}
${config.scoringNotes ? `\n${config.scoringNotes}\n` : ""}
Return ONLY a valid JSON object:
{
  "scores": {
${scoresShape}
  },
  "overallScore": <weighted average: ${weightedFormula(config.dimensions)}>,
  "summary": "<3-4 sentence overall assessment referencing specific evidence>",
  "dataSourcesFound": <integer>,
  "datasetsFound": <integer>,
  "citationsFound": <integer>,
  "findings": "<bullet list of positive findings, each on new line starting with '- '>",
  "gaps": "<bullet list of reproducibility gaps, each on new line starting with '- '>",
  "recommendations": "<bullet list of specific improvements, each on new line starting with '- '>"
}`;
}

export function buildCriticPrompt(
  config: DomainConfig,
  positiveItems: EvidenceItem[],
  resolvedAccessions: ResolvedAccession[],
  repoSignals: string | null,
): string {
  const unresolvedAccessions = resolvedAccessions.filter((a) => !a.resolved);
  return `You are auditing a ${config.domainName} paper's provenance claims for overclaiming and weak evidence.

Positive evidence claims:
${positiveItems.map((e) => `- [${e.confidence}] ${e.claim} (span: "${e.span}")`).join("\n") || "None"}

Already-verified identifiers (these RESOLVED to a public record — do NOT question their existence or speculate they "may not resolve / may not be real"):
${resolvedAccessions.filter((a) => a.resolved).map((a) => `- ${a.identifier} (${a.repository})`).join("\n") || "None"}

Unresolved accessions (note: "rate-limited" entries were simply not checked this run — treat them as UNKNOWN, not as defects):
${unresolvedAccessions.map((a) => `- ${a.identifier} (${a.repository}): ${a.problems.join("; ")}`).join("\n") || "None"}

${repoSignals ? `Verified code repository signals (fetched live from the GitHub API — authoritative ground truth):
${repoSignals}
` : "No code repository signals available."}

EVIDENCE DISCIPLINE — read before challenging anything:
- Only raise an issue you can POSITIVELY justify from the evidence above. If something simply was not checked, OMIT it — never present an unchecked item as a gap. False negatives destroy trust.
- FORBIDDEN unless the evidence positively shows a problem: claiming a repository is "not confirmed accessible", that a tag/release/archive is "not independently verified to exist", that a Zenodo↔GitHub cross-reference is "unconfirmed", that a license/hash is "not independently verified", or that no re-execution was performed. If repo signals are present, the repo IS confirmed accessible — do not challenge its accessibility.
- A DOI absent from Crossref is NOT a defect: Zenodo/figshare/Dryad are DataCite DOIs and are resolved separately. Do not flag a resolved DataCite DOI, and do not treat formatting artifacts in extracted IDs as evidence of "broken markup" in the deposit.
- Do not invent generic reproducibility caveats. Only challenge a SPECIFIC claim that the paper itself overstates relative to the cited span.

For each weak positive claim, determine if the evidence is actually direct, indirect, or overclaimed.
Identify any additional gaps not previously captured (subject to the discipline above).

Return ONLY valid JSON:
{
  "challengedItems": [
    {
      "originalClaim": "<claim being challenged>",
      "issue": "<why this claim is weak or overclaiming>",
      "confidence": "low"
    }
  ],
  "additionalGaps": ["<gap not captured in original evidence>"]
}`;
}
