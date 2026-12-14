// BioEval domain configuration for the shared eval-core pipeline.
// Holds the bioinformatics rubric (verbatim v0.9.0 guideposts/weights) plus the
// bio registry (NCBI GEO/BioProject + EBI ENA + shared Crossref/DataCite DOI).
//
// The dimension `key`s map 1:1 onto the existing evaluations table columns so the
// refactor onto eval-core is behavior-preserving.

import {
  DOI_PATTERN,
  cleanDoi,
  resolveDOI,
  fetchWithTimeout,
  resolveInChunks,
  type AccessionCandidate,
  type ResolvedAccession,
  type DomainConfig,
} from "@workspace/eval-core";

// Bumped in lockstep with the rubric below. v0.9.0 elevated Information-Theoretic
// Rigor to 25%. Stamped onto every evaluation scored by this config.
export const RUBRIC_VERSION = "0.9.0";

const ACCESSION_PATTERNS: Array<{ pattern: RegExp; repository: string; type: string }> = [
  { pattern: /\bGSE\d+\b/g, repository: "NCBI GEO", type: "series" },
  { pattern: /\bGSM\d+\b/g, repository: "NCBI GEO", type: "sample" },
  { pattern: /\bGDS\d+\b/g, repository: "NCBI GEO", type: "dataset" },
  { pattern: /\bGPL\d+\b/g, repository: "NCBI GEO", type: "platform" },
  { pattern: /\bPRJ(?:NA|EB|DB)\d+\b/g, repository: "NCBI BioProject", type: "bioproject" },
  { pattern: /\bSAMN\d+\b/g, repository: "NCBI BioSample", type: "biosample" },
  { pattern: /\bSAMEA\d+\b/g, repository: "EBI BioSample", type: "biosample" },
  { pattern: /\bSRP\d+\b/g, repository: "NCBI SRA", type: "study" },
  { pattern: /\bSRX\d+\b/g, repository: "NCBI SRA", type: "experiment" },
  { pattern: /\bSRR\d+\b/g, repository: "NCBI SRA", type: "run" },
  { pattern: /\bSRS\d+\b/g, repository: "NCBI SRA", type: "sample" },
  { pattern: /\bERP\d+\b/g, repository: "EBI ENA", type: "study" },
  { pattern: /\bERX\d+\b/g, repository: "EBI ENA", type: "experiment" },
  { pattern: /\bERR\d+\b/g, repository: "EBI ENA", type: "run" },
  { pattern: /\bERS\d+\b/g, repository: "EBI ENA", type: "sample" },
  { pattern: /\bPXD\d{6,}\b/g, repository: "PRIDE/ProteomeXchange", type: "proteomics" },
  { pattern: /\bE-(?:MTAB|GEOD|TABM|MEXP|AFMX|NASC|MIMR|MAXD|MHGU|MPSR|SMDB|BUGS|CBIL|MEXP|ERAD|GRAY|UCON|DKFZ)-\d+\b/g, repository: "ArrayExpress/BioStudies", type: "arrayexpress" },
  { pattern: /\bphs\d+(?:\.\w+)?\b/g, repository: "dbGaP", type: "dbgap" },
  { pattern: /\bEGAS\d+\b/g, repository: "EGA", type: "study" },
  { pattern: /\bEGAD\d+\b/g, repository: "EGA", type: "dataset" },
  { pattern: DOI_PATTERN, repository: "DOI", type: "doi" },
];

function extractBioAccessions(text: string): AccessionCandidate[] {
  const seen = new Set<string>();
  const results: AccessionCandidate[] = [];
  for (const { pattern, repository, type } of ACCESSION_PATTERNS) {
    const matches = text.match(new RegExp(pattern.source, pattern.flags));
    if (!matches) continue;
    for (const identifier of matches) {
      const key = repository === "DOI" ? cleanDoi(identifier) : identifier.trim();
      if (key && !seen.has(key)) {
        seen.add(key);
        results.push({ identifier: key, repository, type });
      }
    }
  }
  return results;
}

async function resolveNCBIGEO(identifier: string): Promise<Partial<ResolvedAccession>> {
  try {
    const db = "gds";
    const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=${db}&term=${identifier}&retmode=json&retmax=1`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return { resolved: false, accessStatus: "unknown", problems: [`NCBI API returned ${res.status}`] };
    const data = (await res.json()) as { esearchresult?: { count?: string; idlist?: string[] } };
    const count = parseInt(data?.esearchresult?.count ?? "0");
    if (count === 0) return { resolved: false, accessStatus: "not_found", problems: [`${identifier} not found in NCBI GEO`] };

    const uid = data?.esearchresult?.idlist?.[0];
    if (uid) {
      const sumUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=${db}&id=${uid}&retmode=json`;
      const sumRes = await fetchWithTimeout(sumUrl);
      if (sumRes.ok) {
        const sumData = (await sumRes.json()) as { result?: Record<string, { title?: string; n_samples?: number; organism?: string }> };
        const record = sumData?.result?.[uid];
        return {
          resolved: true,
          accessStatus: "public",
          title: record?.title ?? null,
          sampleCount: record?.n_samples ?? null,
          organism: record?.organism ?? null,
          apiUrl: `https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=${identifier}`,
          problems: [],
        };
      }
    }
    return { resolved: true, accessStatus: "public", problems: [] };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: ["NCBI GEO API unreachable"] };
  }
}

async function resolveNCBIBioProject(identifier: string): Promise<Partial<ResolvedAccession>> {
  try {
    const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=bioproject&term=${identifier}&retmode=json&retmax=1`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return { resolved: false, accessStatus: "unknown", problems: [`NCBI API returned ${res.status}`] };
    const data = (await res.json()) as { esearchresult?: { count?: string } };
    const count = parseInt(data?.esearchresult?.count ?? "0");
    if (count === 0) return { resolved: false, accessStatus: "not_found", problems: [`${identifier} not found in BioProject`] };
    return {
      resolved: true,
      accessStatus: "public",
      apiUrl: `https://www.ncbi.nlm.nih.gov/bioproject/${identifier}`,
      problems: [],
    };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: ["NCBI BioProject API unreachable"] };
  }
}

async function resolveEBIENA(identifier: string): Promise<Partial<ResolvedAccession>> {
  try {
    const url = `https://www.ebi.ac.uk/ena/browser/api/json/${identifier}`;
    const res = await fetchWithTimeout(url);
    if (res.status === 404) return { resolved: false, accessStatus: "not_found", problems: [`${identifier} not found in EBI ENA`] };
    if (!res.ok) return { resolved: false, accessStatus: "unknown", problems: [`EBI ENA returned ${res.status}`] };
    const data = (await res.json()) as { summaries?: Array<{ scientificName?: string; studyTitle?: string }> };
    const summary = data?.summaries?.[0];
    return {
      resolved: true,
      accessStatus: "public",
      organism: summary?.scientificName ?? null,
      title: summary?.studyTitle ?? null,
      apiUrl: `https://www.ebi.ac.uk/ena/browser/view/${identifier}`,
      problems: [],
    };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: ["EBI ENA API unreachable"] };
  }
}

async function resolveBioAccessions(candidates: AccessionCandidate[]): Promise<ResolvedAccession[]> {
  const limited = candidates.slice(0, 10);
  const resolveOne = async (c: AccessionCandidate): Promise<ResolvedAccession> => {
    const base: ResolvedAccession = {
      identifier: c.identifier,
      repository: c.repository,
      type: c.type,
      resolved: false,
      title: null,
      accessStatus: "unknown",
      organism: null,
      sampleCount: null,
      problems: [],
      apiUrl: null,
    };
    let partial: Partial<ResolvedAccession> = {};
    if (c.identifier.match(/^GSE|^GSM|^GDS|^GPL/)) {
      partial = await resolveNCBIGEO(c.identifier);
    } else if (c.identifier.match(/^PRJ(NA|EB|DB)/)) {
      partial = await resolveNCBIBioProject(c.identifier);
    } else if (c.identifier.match(/^(ERP|ERX|ERR|ERS|SRP|SRX|SRR|SRS)\d/)) {
      partial = await resolveEBIENA(c.identifier);
    } else if (c.identifier.match(/^10\.\d/)) {
      partial = await resolveDOI(c.identifier);
    } else {
      partial = {
        resolved: false,
        accessStatus: "unknown",
        problems: ["Automatic verification not supported for this identifier type; confirm manually"],
      };
    }
    return { ...base, ...partial };
  };
  return resolveInChunks(limited, resolveOne);
}

export const BIO_CONFIG: DomainConfig = {
  domainName: "bioinformatics",
  reviewerNoun: "bioinformatics peer reviewer",
  rubricVersion: RUBRIC_VERSION,
  extractionGuidance: `- Data Availability Statements
- Code/Software Availability Statements
- Dataset accession numbers and repository links
- Simulation parameter sources (cited, estimated, assumed, hard-coded)
- Missing dataset declarations (mention data but no accession/link)
- Missing code availability (describes analysis but no repo)
- Conflicting information (sample counts, dataset descriptions)
- Supplementary data mentions`,
  dimensions: [
    {
      key: "dataSourceScore",
      label: "Data Disclosure",
      weight: 0.15,
      guidepost:
        "100=all datasets listed with repo+accession+version+access+role; 75=most listed but some versions unclear; 50=Data Availability Statement exists but vague; 25=mentions data in prose only; 0=no disclosure. For simulation papers with no external datasets, score how completely the GENERATIVE inputs (rules, parameters, initial conditions, config files) are disclosed instead of penalizing for absent accessions.",
    },
    {
      key: "datasetScore",
      label: "Dataset Resolvability",
      weight: 0.12,
      guidepost:
        "100=all identifiers resolve and metadata match paper; 67=most resolve with minor mismatches; 33=some resolve but key datasets inaccessible; 0=identifiers missing/broken/private. IMPORTANT: For rule-based/agent simulations that legitimately use NO external datasets, do not floor this at 0 for lacking accessions — instead judge resolvability of the synthetic-data definition: are the generative rules, parameter tables, and config fully specified and reconstructable (high) vs. described only in prose (low)?",
    },
    {
      key: "reproducibilityScore",
      label: "Code Availability & Versioning",
      weight: 0.12,
      guidepost:
        "100=code public+versioned+archived (DOI/Zenodo)+documented; 67=code public but no release/commit/archive; 33=code exists but incomplete or stale; 0=no code or private. Interpolate within \"public\" based on: pinned commit/tag, license present, README depth, dependency manifest (requirements/package.json/Cargo.toml), tests/CI, issue activity. A bare public repo with no README ≈ 45-55; a public repo with pinned deps + thorough README + license but no archive ≈ 78-85.",
    },
    {
      key: "citationScore",
      label: "Code-to-Data Traceability",
      weight: 0.15,
      guidepost:
        "100=every data-loading/input step maps to declared sources; 75=main paths traceable, minor gaps; 50=some traceability but important preprocessing unexplained; 25=code loads undeclared files; 0=cannot connect code to inputs",
    },
    {
      key: "simulationClarityScore",
      label: "Simulation Derivation Clarity",
      weight: 0.14,
      guidepost:
        "100=every parameter, distribution, seed traceable; 75=main parameters traceable, some constants unclear; 50=some parameters explained, calibration incomplete; 25=many hard-coded unexplained values; 0=simulation behavior untraceable",
    },
    {
      key: "reproPackageScore",
      label: "Reproducibility Package Quality",
      weight: 0.07,
      guidepost:
        "100=environment+workflow+test data+instructions+checksums present; 70=mostly runnable with minor gaps; 40=significant manual reconstruction required; 0=not practically runnable",
    },
    {
      key: "informationTheoryScore",
      label: "Information-Theoretic Rigor",
      weight: 0.25,
      guidepost:
        "How rigorously does the paper FORMALIZE AND QUANTIFY the information content of the system it models? This measures scientific-content rigor, NOT transparency — score it independently of data/code availability. Many of these papers model communication/coordination systems (ant/ACO pheromone stigmergy, bee waggle-dance signaling, firefly/Kuramoto synchronization, termite stigmergic construction, flocking/swarming) where information flow IS the phenomenon. Guideposts: 100=defines and quantifies the relevant information-theoretic measures with derivations or measurements — e.g. Shannon entropy of agent state/signal distributions, mutual information or transfer entropy between agents (directed information flow), channel capacity / communication bit rate of the signaling mechanism (bits per pheromone deposit, bits per dance, bits/sec), and how these scale with colony/population size or signal-to-noise; 75=quantifies at least one such measure rigorously but leaves others informal; 50=discusses information flow / communication capacity conceptually but never quantifies it; 25=communication or coordination is central yet treated purely mechanistically with no information-theoretic framing where it would clearly apply; 0=no information-theoretic content and the system does not plausibly call for it. IMPORTANT CALIBRATION: do NOT penalize a paper whose subject genuinely has no information-theoretic dimension (e.g. a pure phylogenetics or sequence-alignment pipeline) — for those, this dimension is not applicable and should be scored at a neutral midpoint (≈50) rather than 0, so a non-applicable topic neither rewards nor punishes. Reserve low scores for papers where information/communication is clearly central but left unquantified, and high scores for papers that actually do the information-theoretic math.",
    },
  ],
  registry: {
    extract: extractBioAccessions,
    resolve: resolveBioAccessions,
  },
};
