/** Zenodo deposition metadata (the subset BioEval reads/writes). */
export interface ZenodoMetadata {
  upload_type?: string;
  publication_type?: string;
  title?: string;
  description?: string;
  creators?: Array<{ name?: string; affiliation?: string; orcid?: string }>;
  keywords?: string[];
  license?: string;
  version?: string;
  access_right?: string;
  language?: string;
  publication_date?: string;
  related_identifiers?: Array<{
    relation: string;
    identifier: string;
    scheme?: string;
  }>;
  prereserve_doi?: { doi?: string } | null;
  doi?: string;
}

/** A file attached to a deposition. */
export interface ZenodoFile {
  filename: string;
  filesize: number;
  /** Authenticated download link for the file (draft files require the token). */
  downloadUrl?: string;
}

/** Which Zenodo world a deposition lives in (separate token/host/id spaces). */
export type ZenodoEnvironment = "production" | "sandbox";

/** A normalized deposition as surfaced by the publishing platform. */
export interface ZenodoDeposition {
  id: number;
  /** The Zenodo world this record lives in (sandbox and production ids may collide). */
  environment: ZenodoEnvironment;
  title: string;
  description: string | null;
  /** Zenodo deposition state: "unsubmitted" | "inprogress" | "done" | "error". */
  state: string;
  /** Whether the record has ever been published. */
  submitted: boolean;
  doi: string | null;
  reservedDoi: string | null;
  /** Concept (version-group) DOI shared across all versions of this record. */
  conceptDoi: string | null;
  /** Concept record id — stable across versions; used to group versions together. */
  conceptRecid: string | null;
  version: string | null;
  publicationDate: string | null;
  uploadType: string | null;
  license: string | null;
  keywords: string[];
  creators: Array<{ name: string; affiliation?: string; orcid?: string }>;
  /** Public record page (published) or deposit edit page (draft). */
  htmlUrl: string | null;
  recordUrl: string | null;
  files: ZenodoFile[];
  createdAt: string | null;
  modifiedAt: string | null;
}

/** Result of the Claude Opus publish-readiness gate. */
export interface OpusVerdict {
  verdict: "pass" | "revise";
  issues: Array<{
    severity: "high" | "medium" | "low";
    field: string;
    problem: string;
    suggestedFix: string;
  }>;
  summary: string;
}

/** Answer for a single scientific-merit checklist item. */
export type MeritStatus = "yes" | "partial" | "no" | "unclear";

/** One checklist item in a scientific-merit review. */
export interface MeritCheck {
  /** Stable key identifying the question (e.g. "newData"). */
  key: string;
  /** Human-readable question label. */
  label: string;
  /** Opus's answer for this item. */
  status: MeritStatus;
  /** Short justification grounded in the paper's content. */
  rationale: string;
}

/**
 * Result of the Claude Opus scientific-merit review — an INTERNAL,
 * side-effect-free assessment of a paper's substance (distinct from the
 * publish-readiness metadata gate). Judges the actual paper content.
 */
export interface MeritReview {
  checks: MeritCheck[];
  summary: string;
}
