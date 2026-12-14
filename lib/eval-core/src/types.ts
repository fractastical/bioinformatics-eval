// Shared domain-agnostic types for the paper-evaluation engine.
// Both BioEval and NeuroEval consume these via @workspace/eval-core.

export interface EvidenceItem {
  claim: string;
  evidenceType: "positive" | "missing" | "partial";
  section: string;
  span: string;
  identifier?: string;
  issue?: string;
  confidence: "high" | "medium" | "low";
}

// A single source-data datum with provenance. Used by the structured
// Source-Data Sheet (e.g. biohybrid/wetware papers) so every reported value
// carries where it came from and how trustworthy it is.
export interface SourceDataValue {
  value: string | number | null;
  unit?: string | null;
  sourceSpan?: string | null;
  confidence?: "high" | "medium" | "low";
  caveat?: string | null;
}

export interface SourceDataExtra {
  label: string;
  value: SourceDataValue;
}

// Structured per-paper source-data sheet. Canonical comparable fields (kept
// explicit so they line up across papers) plus a free-form extras list. The
// three electrode quantities are deliberately separate — conflating them is the
// exact failure mode this sheet exists to prevent.
export interface SourceDataSheet {
  platform?: SourceDataValue | null;
  electrodesPhysical?: SourceDataValue | null;
  channelsRouted?: SourceDataValue | null;
  stimulationElectrodes?: SourceDataValue | null;
  samplingRateHz?: SourceDataValue | null;
  cellSource?: SourceDataValue | null;
  cellsPlated?: SourceDataValue | null;
  cultures?: SourceDataValue | null;
  sessions?: SourceDataValue | null;
  recordingDuration?: SourceDataValue | null;
  extras?: SourceDataExtra[];
}

// Structured per-paper single-neuron Model Sheet. Canonical comparable fields
// (kept explicit so morphologically/biophysically detailed neuron models line
// up across papers) plus a free-form extras list. Populated only for domains
// that set modelSheetGuidance.
export interface ModelSheet {
  cellType?: SourceDataValue | null;
  morphologySource?: SourceDataValue | null;
  compartments?: SourceDataValue | null;
  ionChannels?: SourceDataValue | null;
  synapseModel?: SourceDataValue | null;
  passiveProperties?: SourceDataValue | null;
  simulator?: SourceDataValue | null;
  integratorTimeStep?: SourceDataValue | null;
  fittingTarget?: SourceDataValue | null;
  modelRepository?: SourceDataValue | null;
  extras?: SourceDataExtra[];
}

// A single quantitative computation / information-theoretic metric a paper
// reports (decoding accuracy, mutual information, bits/spike, channel capacity,
// Fisher information, manifold dimensionality, etc.). baseline/ceiling let a
// decoding result be read against its chance level and upper bound — the
// distinction that separates a "quantified" dim-7 claim from a bare number.
export interface ComputeMetric {
  name: string;
  task?: string | null;
  value: string | number | null;
  unit?: string | null;
  baseline?: string | null;
  ceiling?: string | null;
  method?: string | null;
  sourceSpan?: string | null;
  confidence?: "high" | "medium" | "low";
  caveat?: string | null;
}

// Structured per-paper Recording & Metrics Sheet. Captures the empirical data-
// acquisition specificity (electrode count/type, units, region, species) plus
// per-neuron statistics and the quantitative computation/information metrics
// behind the content-rigor axis. Populated only for domains that set
// recordingMetricsGuidance.
export interface RecordingMetricsSheet {
  recordingModality?: SourceDataValue | null;
  electrodeCount?: SourceDataValue | null;
  electrodeType?: SourceDataValue | null;
  neuronCount?: SourceDataValue | null;
  brainRegion?: SourceDataValue | null;
  species?: SourceDataValue | null;
  subjectCount?: SourceDataValue | null;
  sessions?: SourceDataValue | null;
  recordingDuration?: SourceDataValue | null;
  // Each entry: a per-neuron/per-unit statistic (label = stat name, value = datum).
  perNeuronStats?: SourceDataExtra[];
  // Each entry: a flat ComputeMetric (NOT a SourceDataValue) with baseline/ceiling.
  computeMetrics?: ComputeMetric[];
  extras?: SourceDataExtra[];
}

export interface PaperEvidenceExtraction {
  codeRepoUrl: string | null;
  accessionCandidates: string[];
  evidenceItems: EvidenceItem[];
  // Populated only when the DomainConfig requests it (sourceDataGuidance set).
  sourceData?: SourceDataSheet | null;
  // Populated only when the DomainConfig requests it (modelSheetGuidance set).
  modelSheet?: ModelSheet | null;
  // Populated only when the DomainConfig requests it (recordingMetricsGuidance set).
  recordingMetrics?: RecordingMetricsSheet | null;
}

export interface AccessionCandidate {
  identifier: string;
  repository: string;
  type: string;
}

export interface ResolvedAccession {
  identifier: string;
  repository: string;
  type: string;
  resolved: boolean;
  title: string | null;
  accessStatus: "public" | "controlled" | "unknown" | "not_found";
  organism: string | null;
  sampleCount: number | null;
  problems: string[];
  apiUrl: string | null;
}

// A single scoring axis. `key` is the stable identifier the consuming app maps
// onto its DB column; `weight` is a fraction (the weights across a config's
// dimensions should sum to 1.0). `guidepost` is the long rubric text injected
// verbatim into the scoring prompt.
export interface DimensionDef {
  key: string;
  label: string;
  weight: number;
  guidepost: string;
}

// A registry adapter: extracts candidate identifiers from text and resolves
// them against external APIs. Domain-specific (bio vs neuro) but plugged into
// the shared pipeline.
export interface RegistryAdapter {
  extract: (text: string) => AccessionCandidate[];
  resolve: (candidates: AccessionCandidate[]) => Promise<ResolvedAccession[]>;
}

// Everything the config-driven pipeline needs to evaluate a paper in a given
// scientific domain.
export interface DomainConfig {
  // Lowercase domain phrase, e.g. "bioinformatics" / "computational neuroscience".
  domainName: string;
  // Reviewer persona, e.g. "bioinformatics peer reviewer".
  reviewerNoun: string;
  // Stamped onto each evaluation so scores from different rubrics stay comparable.
  rubricVersion: string;
  // Ordered scoring axes. The pipeline derives the weighted overall + prompt from these.
  dimensions: DimensionDef[];
  // Domain-specific "Extract evidence for:" guidance injected into the extraction prompt.
  extractionGuidance: string;
  // Optional extra calibration text appended to the scoring prompt (domain-specific notes).
  scoringNotes?: string;
  // When set, the extraction agent also fills a structured Source-Data Sheet and
  // this text guides what to capture. Omit for domains that don't want one.
  sourceDataGuidance?: string;
  // When set, the extraction agent also fills a structured single-neuron Model
  // Sheet and this text guides what to capture. Omit for domains that don't want one.
  modelSheetGuidance?: string;
  // When set, the extraction agent also fills a structured Recording & Metrics
  // Sheet (recording specificity, per-neuron stats, computation metrics) and
  // this text guides what to capture. Omit for domains that don't want one.
  recordingMetricsGuidance?: string;
  // Registry adapter for identifier extraction + resolution.
  registry: RegistryAdapter;
}

// Dimension scores are keyed by DimensionDef.key. overallScore is the weighted average.
export interface GenericScores {
  overallScore: number;
  dimensionScores: Record<string, number>;
  summary: string;
  dataSourcesFound: number;
  datasetsFound: number;
  citationsFound: number;
  findings: string;
  gaps: string;
  recommendations: string;
}

export interface PipelineResult {
  scores: GenericScores;
  accessions: ResolvedAccession[];
  evidenceItems: EvidenceItem[];
  codeRepoUrl: string | null;
  rubricVersion: string;
  // Present only when the DomainConfig set sourceDataGuidance.
  sourceData?: SourceDataSheet | null;
  // Present only when the DomainConfig set modelSheetGuidance.
  modelSheet?: ModelSheet | null;
  // Present only when the DomainConfig set recordingMetricsGuidance.
  recordingMetrics?: RecordingMetricsSheet | null;
}
