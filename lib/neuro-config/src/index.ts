// NeuroEval domain configuration for the shared eval-core pipeline.
//
// Unified computational-neuroscience + biohybrid/wetware rubric. NeuroEval now
// covers BOTH (a) simulation-based computational neuroscience (NEURON/NetPyNE,
// NEST, Brian2, Arbor, TVB, Nengo, spiking-NN) AND (b) biohybrid / in-vitro
// wetware computing (neural cultures, organoid intelligence, MEA recordings,
// closed-loop DishBrain/CL1 systems) — the former NeuroBio app was merged in.
//
// The registry is the UNION of the neuro standards ecosystem and the bio
// sequence/expression-archive ecosystem, because biohybrid papers cite BOTH:
//   neuro side  -> ModelDB, NeuroML-DB (NMLID), NeuroML/SONATA/PyNN standards
//                  (validated via PyPI), Open Source Brain, DANDI, BioModels
//   bio side    -> NCBI GEO/BioProject/BioSample/SRA, EBI ENA, PRIDE,
//                  ArrayExpress/BioStudies, dbGaP, EGA
//   shared      -> generic DOI via the Crossref/DataCite resolver
//
// Dimension `key`s map 1:1 onto the neuro_evaluations table columns.

import {
  DOI_PATTERN,
  cleanDoi,
  resolveDOI,
  fetchWithTimeout,
  safeFetch,
  resolveInChunks,
  type AccessionCandidate,
  type ResolvedAccession,
  type DomainConfig,
} from "@workspace/eval-core";

export const NEURO_RUBRIC_VERSION = "1.0.1";

// Each entry: a regex over the paper text + a normalizer that turns a raw match
// into a canonical identifier. Order matters only for de-duplication.
const NEURO_PATTERNS: Array<{
  pattern: RegExp;
  repository: string;
  type: string;
  normalize: (raw: string) => string;
}> = [
  // ---- neuro standards ecosystem ----
  {
    pattern: /\bModelDB[\s:#]*\d{3,7}\b/gi,
    repository: "ModelDB",
    type: "model",
    normalize: (raw) => `ModelDB:${raw.match(/\d{3,7}/)?.[0] ?? raw}`,
  },
  // NeuroML-DB deposited models, e.g. NMLCL000086 / NMLCH001129 / NMLNT000123.
  {
    pattern: /\bNML[A-Z]{2}\d{6}\b/g,
    repository: "NeuroML-DB",
    type: "model",
    normalize: (raw) => raw.trim().toUpperCase(),
  },
  // Open Source Brain project URLs (resolved by SSRF-guarded reachability).
  {
    pattern: /\bhttps?:\/\/(?:v2\.|www\.)?opensourcebrain\.org\/[^\s"'`<>)\]]+/gi,
    repository: "Open Source Brain",
    type: "project",
    normalize: (raw) => raw.replace(/[.,);]+$/, "").trim(),
  },
  // Open Source Brain mentioned by name (validated against the OSB platform).
  {
    pattern: /\bOpen Source Brain\b/gi,
    repository: "Open Source Brain",
    type: "platform",
    normalize: () => "Open Source Brain",
  },
  // NeuroML model-description standard (validated via its official PyPI toolchain).
  {
    pattern: /\bNeuroML\b/g,
    repository: "NeuroML",
    type: "standard",
    normalize: () => "NeuroML",
  },
  // SONATA network/data format (validated via the official libsonata reader).
  {
    pattern: /\bSONATA\b/g,
    repository: "SONATA",
    type: "standard",
    normalize: () => "SONATA",
  },
  // PyNN simulator-independent network API (validated via its PyPI package).
  {
    pattern: /\bPyNN\b/g,
    repository: "PyNN",
    type: "standard",
    normalize: () => "PyNN",
  },
  // Bonus neuro data/model archives that also resolve against live APIs.
  {
    pattern: /\b(?:DANDI[:\s]*|dandiset\s+)0?\d{6}\b/gi,
    repository: "DANDI",
    type: "dandiset",
    normalize: (raw) => `DANDI:${(raw.match(/\d{6}/)?.[0] ?? raw).padStart(6, "0")}`,
  },
  {
    pattern: /\b(?:BIOMD|MODEL)\d{10}\b/g,
    repository: "BioModels",
    type: "model",
    normalize: (raw) => raw.trim(),
  },
  // ---- bio sequence / expression archives (biohybrid papers cite these) ----
  { pattern: /\bGSE\d+\b/g, repository: "NCBI GEO", type: "series", normalize: (r) => r.trim() },
  { pattern: /\bGSM\d+\b/g, repository: "NCBI GEO", type: "sample", normalize: (r) => r.trim() },
  { pattern: /\bGDS\d+\b/g, repository: "NCBI GEO", type: "dataset", normalize: (r) => r.trim() },
  { pattern: /\bGPL\d+\b/g, repository: "NCBI GEO", type: "platform", normalize: (r) => r.trim() },
  { pattern: /\bPRJ(?:NA|EB|DB)\d+\b/g, repository: "NCBI BioProject", type: "bioproject", normalize: (r) => r.trim() },
  { pattern: /\bSAMN\d+\b/g, repository: "NCBI BioSample", type: "biosample", normalize: (r) => r.trim() },
  { pattern: /\bSAMEA\d+\b/g, repository: "EBI BioSample", type: "biosample", normalize: (r) => r.trim() },
  { pattern: /\bSRP\d+\b/g, repository: "NCBI SRA", type: "study", normalize: (r) => r.trim() },
  { pattern: /\bSRX\d+\b/g, repository: "NCBI SRA", type: "experiment", normalize: (r) => r.trim() },
  { pattern: /\bSRR\d+\b/g, repository: "NCBI SRA", type: "run", normalize: (r) => r.trim() },
  { pattern: /\bSRS\d+\b/g, repository: "NCBI SRA", type: "sample", normalize: (r) => r.trim() },
  { pattern: /\bERP\d+\b/g, repository: "EBI ENA", type: "study", normalize: (r) => r.trim() },
  { pattern: /\bERX\d+\b/g, repository: "EBI ENA", type: "experiment", normalize: (r) => r.trim() },
  { pattern: /\bERR\d+\b/g, repository: "EBI ENA", type: "run", normalize: (r) => r.trim() },
  { pattern: /\bERS\d+\b/g, repository: "EBI ENA", type: "sample", normalize: (r) => r.trim() },
  { pattern: /\bPXD\d{6,}\b/g, repository: "PRIDE/ProteomeXchange", type: "proteomics", normalize: (r) => r.trim() },
  { pattern: /\bE-(?:MTAB|GEOD|TABM|MEXP|AFMX|NASC|MIMR|MAXD|MHGU|MPSR|SMDB|BUGS|CBIL|ERAD|GRAY|UCON|DKFZ)-\d+\b/g, repository: "ArrayExpress/BioStudies", type: "arrayexpress", normalize: (r) => r.trim() },
  { pattern: /\bphs\d+(?:\.\w+)?\b/g, repository: "dbGaP", type: "dbgap", normalize: (r) => r.trim() },
  { pattern: /\bEGAS\d+\b/g, repository: "EGA", type: "study", normalize: (r) => r.trim() },
  { pattern: /\bEGAD\d+\b/g, repository: "EGA", type: "dataset", normalize: (r) => r.trim() },
  // ---- shared ----
  {
    pattern: DOI_PATTERN,
    repository: "DOI",
    type: "doi",
    normalize: (raw) => cleanDoi(raw),
  },
];

function extractNeuroAccessions(text: string): AccessionCandidate[] {
  const seen = new Set<string>();
  const results: AccessionCandidate[] = [];
  for (const { pattern, repository, type, normalize } of NEURO_PATTERNS) {
    const matches = text.match(new RegExp(pattern.source, pattern.flags));
    if (!matches) continue;
    for (const m of matches) {
      const identifier = normalize(m);
      // De-dup on identifier+repository so the NeuroML *standard* mention and a
      // NeuroML-DB *deposited model* don't collapse into one entry.
      const key = `${repository}::${identifier}`;
      if (identifier && !seen.has(key)) {
        seen.add(key);
        results.push({ identifier, repository, type });
      }
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Resolvers — neuro side
// ---------------------------------------------------------------------------
async function resolveModelDB(numericId: string): Promise<Partial<ResolvedAccession>> {
  try {
    const res = await fetchWithTimeout(`https://modeldb.science/api/v1/models/${numericId}`);
    if (res.status === 404) return { resolved: false, accessStatus: "not_found", problems: [`ModelDB ${numericId} not found`] };
    if (!res.ok) return { resolved: false, accessStatus: "unknown", problems: [`ModelDB returned ${res.status}`] };
    const data = (await res.json()) as { name?: string };
    return {
      resolved: true,
      accessStatus: "public",
      title: data?.name ?? null,
      apiUrl: `https://modeldb.science/${numericId}`,
      problems: [],
    };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: ["ModelDB API unreachable"] };
  }
}

// NeuroML-DB deposited model lookup (real registry of NeuroML models).
async function resolveNeuroMLDB(id: string): Promise<Partial<ResolvedAccession>> {
  try {
    const res = await fetchWithTimeout(`https://neuroml-db.org/api/model?id=${encodeURIComponent(id)}`);
    if (res.status === 404) return { resolved: false, accessStatus: "not_found", problems: [`NeuroML-DB ${id} not found`] };
    if (!res.ok) return { resolved: false, accessStatus: "unknown", problems: [`NeuroML-DB returned ${res.status}`] };
    const data = (await res.json()) as { name?: string; Model_Title?: string };
    const title = data?.name ?? data?.Model_Title ?? null;
    if (!title) return { resolved: false, accessStatus: "not_found", problems: [`NeuroML-DB ${id} returned no model`] };
    return {
      resolved: true,
      accessStatus: "public",
      title,
      apiUrl: `https://neuroml-db.org/model_info?model_id=${encodeURIComponent(id)}`,
      problems: [],
    };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: ["NeuroML-DB API unreachable"] };
  }
}

async function resolveDANDI(dandisetId: string): Promise<Partial<ResolvedAccession>> {
  try {
    const res = await fetchWithTimeout(`https://api.dandiarchive.org/api/dandisets/${dandisetId}/`);
    if (res.status === 404) return { resolved: false, accessStatus: "not_found", problems: [`DANDI:${dandisetId} not found`] };
    if (!res.ok) return { resolved: false, accessStatus: "unknown", problems: [`DANDI returned ${res.status}`] };
    const data = (await res.json()) as {
      most_recent_published_version?: { name?: string };
      draft_version?: { name?: string };
    };
    const title = data?.most_recent_published_version?.name ?? data?.draft_version?.name ?? null;
    return {
      resolved: true,
      accessStatus: "public",
      title,
      apiUrl: `https://dandiarchive.org/dandiset/${dandisetId}`,
      problems: [],
    };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: ["DANDI API unreachable"] };
  }
}

async function resolveBioModels(id: string): Promise<Partial<ResolvedAccession>> {
  try {
    const res = await fetchWithTimeout(`https://www.ebi.ac.uk/biomodels/${id}?format=json`);
    if (res.status === 404) return { resolved: false, accessStatus: "not_found", problems: [`${id} not found in BioModels`] };
    if (!res.ok) return { resolved: false, accessStatus: "unknown", problems: [`BioModels returned ${res.status}`] };
    const data = (await res.json()) as { name?: string };
    return {
      resolved: true,
      accessStatus: "public",
      title: data?.name ?? null,
      apiUrl: `https://www.ebi.ac.uk/biomodels/${id}`,
      problems: [],
    };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: ["BioModels API unreachable"] };
  }
}

// Validate a named open standard / library against its registry of record (PyPI).
// Turns the paper's "we used PyNN/SONATA/NeuroML" claim into a verified external
// fact (the standard is real + currently versioned) and a portability signal.
async function resolveStandardViaPyPI(
  pkg: string,
  label: string,
): Promise<Partial<ResolvedAccession>> {
  try {
    const res = await fetchWithTimeout(`https://pypi.org/pypi/${encodeURIComponent(pkg)}/json`);
    if (res.status === 404) return { resolved: false, accessStatus: "not_found", problems: [`${label}: PyPI package "${pkg}" not found`] };
    if (!res.ok) return { resolved: false, accessStatus: "unknown", problems: [`PyPI returned ${res.status} for ${pkg}`] };
    const data = (await res.json()) as { info?: { version?: string; summary?: string } };
    const version = data?.info?.version ?? null;
    const summary = data?.info?.summary ?? "";
    return {
      resolved: true,
      accessStatus: "public",
      title: `${label}${version ? ` ${version}` : ""}${summary ? ` — ${summary}` : ""}`,
      apiUrl: `https://pypi.org/project/${pkg}/`,
      problems: [],
    };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: [`PyPI unreachable for ${pkg}`] };
  }
}

// Open Source Brain: resolve a concrete project URL via the SSRF-guarded fetcher,
// or validate the platform itself when OSB is only named.
async function resolveOpenSourceBrain(identifier: string): Promise<Partial<ResolvedAccession>> {
  const isUrl = /^https?:\/\//i.test(identifier);
  const target = isUrl ? identifier : "https://www.opensourcebrain.org/";
  try {
    const res = await safeFetch(target, { method: "GET" }, { timeoutMs: 12_000 });
    if (res.status === 404) return { resolved: false, accessStatus: "not_found", problems: [`OSB ${identifier} not found`] };
    if (!res.ok) return { resolved: false, accessStatus: "unknown", problems: [`OSB returned ${res.status}`] };
    return {
      resolved: true,
      accessStatus: "public",
      title: isUrl ? identifier : "Open Source Brain (platform)",
      apiUrl: target,
      problems: isUrl ? [] : ["OSB named but no specific project URL given; platform confirmed reachable"],
    };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: ["Open Source Brain unreachable"] };
  }
}

// Maps a named standard to the PyPI package that is its canonical reference impl.
const STANDARD_PYPI: Record<string, { pkg: string; label: string }> = {
  NeuroML: { pkg: "pyNeuroML", label: "NeuroML (model-description standard)" },
  SONATA: { pkg: "libsonata", label: "SONATA (network/data format)" },
  PyNN: { pkg: "PyNN", label: "PyNN (simulator-independent network API)" },
};

// ---------------------------------------------------------------------------
// Resolvers — bio side (biohybrid papers cite sequence/expression archives)
// ---------------------------------------------------------------------------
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

async function resolveNeuroAccessions(candidates: AccessionCandidate[]): Promise<ResolvedAccession[]> {
  const limited = candidates.slice(0, 14);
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
    // neuro side
    if (c.repository === "ModelDB") {
      partial = await resolveModelDB(c.identifier.replace(/^ModelDB:/, ""));
    } else if (c.repository === "NeuroML-DB") {
      partial = await resolveNeuroMLDB(c.identifier);
    } else if (c.repository === "Open Source Brain") {
      partial = await resolveOpenSourceBrain(c.identifier);
    } else if (STANDARD_PYPI[c.repository]) {
      const { pkg, label } = STANDARD_PYPI[c.repository];
      partial = await resolveStandardViaPyPI(pkg, label);
    } else if (c.repository === "DANDI") {
      partial = await resolveDANDI(c.identifier.replace(/^DANDI:/, ""));
    } else if (c.repository === "BioModels") {
      partial = await resolveBioModels(c.identifier);
    // bio side
    } else if (/^GSE|^GSM|^GDS|^GPL/.test(c.identifier)) {
      partial = await resolveNCBIGEO(c.identifier);
    } else if (/^PRJ(NA|EB|DB)/.test(c.identifier)) {
      partial = await resolveNCBIBioProject(c.identifier);
    } else if (/^(ERP|ERX|ERR|ERS|SRP|SRX|SRR|SRS)\d/.test(c.identifier)) {
      partial = await resolveEBIENA(c.identifier);
    // shared
    } else if (c.repository === "DOI") {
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

export const NEURO_CONFIG: DomainConfig = {
  domainName:
    "computational and biohybrid neuroscience (neural simulation as well as in-vitro neural cultures, organoid intelligence, MEA / wetware computing)",
  reviewerNoun: "computational and biohybrid neuroscience peer reviewer",
  rubricVersion: NEURO_RUBRIC_VERSION,
  extractionGuidance: `- Data, Stimulus & Recording Availability Statements (experimental recordings, spike trains, imaging, electrophysiology / MEA recordings, stimulation logs, behavioural / closed-loop traces, stimulus protocols)
- Model/Code Availability Statements (simulator scripts, model definitions, closed-loop controllers, spike-sorting, analysis scripts)
- The simulator(s) used (NEURON/NetPyNE, NEST, Brian2, Arbor, The Virtual Brain, Nengo, GENESIS, spiking-NN frameworks) and their versions, AND/OR the wetware recording substrate / platform (MEA device or chip — e.g. Maxwell Biosystems MaxOne/MaxTwo, MEA2100, Cortical Labs DishBrain/CL1, custom CMOS array). For wetware, CRITICALLY disambiguate the electrode breakdown — (a) total PHYSICAL electrodes on the array, (b) channels actually ROUTED / simultaneously recorded, (c) electrodes used for STIMULATION — and flag any single conflated "N electrodes" figure
- Neural model specification: morphologies, channel/synapse models, connectivity rules, network parameters, numerical integrator + time step (for simulation); and/or biological source — cell source / line (primary cortical, hiPSC-derived, organoid), differentiation protocol, number of cultures / wells / chips, sessions, days in vitro (DIV), sampling rate, recording duration (for wetware)
- Stimulus / input / closed-loop protocols and how they are derived (cited, measured, assumed, hard-coded)
- Repository / standards-ecosystem identifiers: ModelDB models, NeuroML-DB models (NMLID), Open Source Brain project URLs, NeuroML / SONATA / PyNN standards usage, DANDI dandisets, BioModels, AND bio archives (GEO/BioProject/BioSample/SRA, ENA, PRIDE, ArrayExpress, dbGaP, EGA), generic DOIs
- Missing model/data declarations (describes a model, recordings, or cultures but no shared code/definition, accession, link, or count)
- Conflicting information (cell/electrode/culture counts, parameter values, sampling rates, DIV, model versions)`,
  sourceDataGuidance: `Capture an experimental "source-data sheet" when the paper involves a biohybrid / wetware preparation (in-vitro neural culture, organoid, MEA, closed-loop DishBrain/CL1 system). If the paper is a pure simulation / software / tool / theory study with NO physical neural culture, leave ALL fields null. When applicable, the single most important job is to DISAMBIGUATE the electrode counts into THREE separate numbers and never conflate them:
- electrodesPhysical: total electrodes physically present on the array/chip (e.g. 26,400 on a Maxwell MaxOne HD-MEA).
- channelsRouted: how many channels are actually routed / simultaneously recorded (e.g. 1,024 on MaxOne) — this is usually MUCH smaller than the physical count.
- stimulationElectrodes: how many electrodes are used to deliver stimulation (often a small handful).
If the paper gives only one ambiguous "N electrodes" figure, put it in whichever field its context best fits, set a LOW/medium confidence, and explain the ambiguity in "caveat" — do NOT fabricate the other two.
Also capture: platform (device/chip name + vendor), samplingRateHz, cellSource (primary cortical / hiPSC-derived / organoid + species), cellsPlated (count), cultures (number of cultures/wells/chips), sessions (number of recording sessions), recordingDuration. Use "extras" for anything else materially relevant (days in vitro / DIV, electrode pitch, well count, stimulation amplitude, etc.).
For EVERY value, record the exact "sourceSpan" it came from and a "confidence". If a number is NOT in the paper but is known from the device's API or vendor datasheet, you MAY fill it but you MUST say so in "caveat" and set confidence to "low".`,
  modelSheetGuidance: `Capture a structured single-neuron MODEL SHEET when the paper builds or uses a biophysically/morphologically detailed neuron model (e.g. a multicompartment NEURON/Arbor/GENESIS model). Capture:
- cellType: the modeled cell (species + type + layer, e.g. "rat layer-5 cortical pyramidal cell (L5PC)").
- morphologySource: where the dendritic morphology comes from — a reconstruction, a NeuroMorpho.org ID, a cited prior model, or "abstract/stylized" if not anatomically detailed.
- compartments: number of compartments/sections/segments (the spatial discretization of the dendritic tree); use a number when stated.
- ionChannels: the active membrane conductances / channel mechanisms included (e.g. Na, Kv, Ca, Ih, NMDA-dependent) — summarize the set; put the full list or per-channel detail in "extras".
- synapseModel: the synaptic model and plasticity (e.g. AMPA+NMDA conductance synapses, number/placement of synapses).
- passiveProperties: passive cable parameters (Rm, Cm, Ra, resting potential) — put the individual values in "extras" if several are given.
- simulator: the simulator + version used to run the model (e.g. NEURON 8.2, Arbor 0.9).
- integratorTimeStep: numerical integration method and time step (e.g. backward-Euler, dt=0.025 ms).
- fittingTarget: what the model parameters were fit to or validated against (e.g. in-vitro f-I curves, specific recordings/dataset) — the empirical anchor that justifies the model.
- modelRepository: where the model code/definition is deposited (ModelDB id, NeuroML-DB NMLID, GitHub, etc.) or null if not shared.
Use "extras" for anything else materially relevant (per-channel conductance densities, individual passive constants, number of synapses, spatial seed, training/optimization details).
For EVERY value, record the exact "sourceSpan" it came from and a "confidence". If a value is NOT in the paper but is known from a cited model/database, you MAY fill it but you MUST say so in "caveat" and set confidence to "low". If the paper is NOT a detailed single-neuron modeling study (e.g. a point-neuron network, a pure software/tool paper, a wetware-only study, or analysis-only), leave all fields null.`,
  recordingMetricsGuidance: `Capture a structured RECORDING & METRICS SHEET whenever the paper records, simulates, or analyzes neural activity (computational OR wetware). This sheet documents (a) how specific the data capture is, (b) what was measured per neuron, and (c) the quantitative computation/information results behind the content-rigor axis. Capture:
- recordingModality: how the activity was obtained — e.g. "extracellular Neuropixels", "patch-clamp", "two-photon Ca2+ imaging", "EEG/MEG", "MEA / HD-MEA", or "simulation only" if there is no physical recording.
- electrodeCount: HOW MANY electrodes / channels / probes / contacts were used to capture the data; put the exact number under "value" with the unit ("channels", "electrodes", "probes"). If the paper distinguishes physical electrodes from routed channels, record the headline count here and the other in "extras".
- electrodeType: the probe/array hardware (e.g. "Neuropixels 1.0", "Utah array", "tetrodes", "Maxwell MaxOne HD-MEA"), or null for imaging/simulation.
- neuronCount: the number of neurons / units / cells recorded, sorted, simulated, or analyzed; record what the number refers to in "caveat" (e.g. "well-isolated single units", "simulated compartmental models").
- brainRegion: the recorded/modeled brain area(s) (or "in-vitro culture" for dissociated/organoid preparations).
- species: the organism (and preparation, e.g. "mouse, acute slice"; "human hiPSC-derived").
- subjectCount: number of animals / subjects / cultures / preparations.
- sessions: number of recording sessions / experiments.
- recordingDuration: duration per session or total (with unit).
- perNeuronStats: a list of statistics gathered PER NEURON / PER UNIT — each entry { "label": "<stat name, e.g. mean firing rate, ISI CV, selectivity index, SNR, response latency, tuning width>", "value": <datum> }. In the datum's "caveat" note how it was summarized across the population (e.g. "mean +/- SD over 248 units", "median", "range") and the N. Capture every per-neuron statistic the paper actually reports.
- computeMetrics: a list of the QUANTITATIVE computation / information metrics that earn content-rigor credit — each entry is a FLAT object { "name", "task", "value", "unit", "baseline", "ceiling", "method", "sourceSpan", "confidence", "caveat" }. Cover ALL families: classical information theory (Shannon entropy, mutual/transfer information, channel capacity, bits/spike, coding efficiency); decoding/representation geometry (decoding accuracy, Fisher information, KL/manifold distance, representational dissimilarity/RDM, decoder discriminability, manifold dimensionality/capacity, separability); and closed-loop learning/adaptation performance (measured behavioural/task-performance change under training, with controls). For a decoding result, put the model's score in "value" (with unit, e.g. "%" or "bits"), the chance/comparison level in "baseline", and any upper bound (e.g. an ANN ceiling) in "ceiling". Set "method" to the estimator/decoder when stated. A bare PCA/UMAP/t-SNE plot, a raw firing-rate change, or "low-dimensional manifold" / "the culture learned" with NO quantity is NOT a computeMetric — only include metrics tied to a number.
Use "extras" for any other materially relevant acquisition detail (sampling rate, filtering, spike-sorting method, stimulus set size, days in vitro). For EVERY value record the exact "sourceSpan" and a "confidence"; use null / omit entries the paper does not report — do NOT guess. If the paper performs no recording, simulation, or neural-activity analysis at all (e.g. a pure software/tool or morphology-only paper), leave the canonical fields null and the lists empty.`,
  dimensions: [
    {
      key: "dataStimulusScore",
      label: "Data, Stimulus & Recording Disclosure",
      weight: 0.15,
      guidepost:
        "How completely are the empirical data, the recording substrate (for wetware), AND the stimulus/input protocols that drive or constrain the work disclosed? 100=all experimental datasets (recordings, imaging, spike data) listed with repo+accession+access+role AND every stimulus/input protocol fully specified; for biohybrid/MEA/wetware work, FULL disclosure ALSO REQUIRES disambiguating the electrode counts into THREE distinct quantities — (a) physical electrodes on the array, (b) channels actually routed/recorded, (c) electrodes used for stimulation — PLUS sampling rate, cell source/line, cells plated, number of cultures/chips, sessions, days in vitro, and total recording duration. 75=most disclosed but one or two source-data fields missing OR a SINGLE ambiguous 'N electrodes' figure that does not separate physical vs routed vs stimulation (treat a conflated electrode count as PARTIAL — cap ~75, never full); 50=availability statement exists but substrate/protocol/culture details vague; 25=mentions data/stimuli/cultures only in prose; 0=no disclosure. For purely theoretical/simulation models with no external data, score how completely the GENERATIVE inputs (driving currents, spike inputs, parameter tables, initial conditions, config) are disclosed rather than penalizing for absent accessions. Values taken from a device API or vendor datasheet rather than the paper text are NOT full paper-level disclosure — they cap the affected field's contribution and must be flagged.",
    },
    {
      key: "modelResolvabilityScore",
      label: "Dataset/Model Resolvability",
      weight: 0.12,
      guidepost:
        "Do the cited data AND model/standard identifiers actually resolve and match the paper? 100=all identifiers (ModelDB/NeuroML-DB/Open Source Brain/NeuroML/SONATA/PyNN/DANDI/BioModels on the neuro side; GEO/BioProject/SRA/ENA/PRIDE/dbGaP/EGA on the bio side; DOIs) resolve and metadata match; 67=most resolve with minor mismatches; 33=some resolve but key models/datasets inaccessible; 0=identifiers missing/broken/private. For models defined inline rather than deposited, OR for raw electrophysiology deposited as files / a culture protocol described inline rather than via an accession, do not floor at 0 — judge whether the model definition (equations, parameters, connectivity) or the recordings/protocol are specified well enough to be reconstructed/located and reused (high) vs. described only in prose (low).",
    },
    {
      key: "simulatorCodeScore",
      label: "Simulator, Platform & Code Availability",
      weight: 0.12,
      guidepost:
        "Is the simulation / analysis / closed-loop / acquisition code public, versioned, and is the simulator and/or recording platform + toolchain pinned? 100=code public+versioned+archived (DOI/Zenodo/ModelDB)+documented AND the simulator named with exact version (e.g. NEURON 8.2, NEST 3.x, Brian2 2.x) AND/OR the MEA platform/firmware/SDK and any spike-sorting tool named with exact versions (e.g. MaxLab Live x.y, Cortical Labs SDK x.y, Kilosort 3); 67=code public but no release/commit/archive or simulator/platform/tool versions unstated; 33=code exists but incomplete/stale; 0=no code or private. Interpolate within \"public\" on: pinned commit/tag, license, README depth, dependency manifest, NeuroML/PyNN portability, hardware/firmware version pinning, tests/CI.",
    },
    {
      key: "modelTraceabilityScore",
      label: "Model/Protocol-to-Code Traceability",
      weight: 0.15,
      guidepost:
        "Can every model component AND experimental step described in the text be located in the shared code/protocol, and does the code load its declared inputs? 100=each cell/channel/synapse/connectivity rule, each acquisition setting / stimulation rule / spike-sorting / analysis step, and each data-loading step maps to a declared source, and code loads its declared inputs/recordings; 75=main paths traceable, minor gaps; 50=some traceability but important preprocessing/parameter wiring or closed-loop logic unexplained; 25=code loads undeclared files or model/analysis differs from text; 0=cannot connect code/protocol to the described model or experiment.",
    },
    {
      key: "modelSpecScore",
      label: "Neural Model & Culture Spec Clarity",
      weight: 0.14,
      guidepost:
        "Is the neural model and/or the wetware preparation specified precisely enough to re-create? 100=for simulation, every morphology, ion-channel/synapse model, connectivity rule, network size, parameter, random seed, integrator and time step is traceable; for wetware, cell source/line, differentiation/plating protocol, media, DIV at recording, electrode configuration, stimulation parameters, sampling/filter settings, and seeds are traceable; 75=main parameters traceable, some constants/calibration unclear; 50=some parameters explained, integration scheme/seeds or key protocol settings missing; 25=many hard-coded unexplained values or unstated numerics/culture details; 0=model behavior or preparation untraceable.",
    },
    {
      key: "reproPackageScore",
      label: "Reproducibility Package Quality",
      weight: 0.07,
      guidepost:
        "100=environment (simulator/platform SDK + deps pinned)+run/acquisition workflow+expected outputs+instructions+seeds/checksums present so a reviewer can reproduce a figure from the deposited recordings/simulation; 70=mostly runnable with minor gaps; 40=significant manual reconstruction required; 0=not practically runnable.",
    },
    {
      key: "neuralCodingScore",
      label: "Neural Information Processing / Representation-Geometry Rigor",
      weight: 0.25,
      guidepost:
        "How rigorously does the work connect simulated, recorded, or biohybrid/wetware neural activity to encoded stimuli, task variables, behavior, closed-loop performance, or inter-regional communication? This measures scientific-content rigor, NOT transparency — score it independently of data/code availability. VALID EVIDENCE is BROAD and includes (a) classical information theory — Shannon entropy of spike trains, mutual/transfer information between stimulus and response or between regions/electrodes, channel capacity, bits/spike, coding efficiency, decoding accuracy tied to an information bound; (b) neural population geometry / information geometry — Fisher information, KL / statistical-manifold distance between response distributions, representational dissimilarity (RDM), decoder discriminability, neural-manifold dimensionality, manifold capacity, curvature, separability, or topology; (c) for biohybrid/wetware systems, learning/adaptation quantification — measured changes in performance/behaviour under closed-loop training with proper controls and statistics; and (d) criticality/dynamics measures (avalanche statistics, branching ratio) ONLY when tied to a functional/information claim. ANTI-GAMING CAVEAT (load-bearing): a bare dimensionality-reduction plot (PCA / UMAP / t-SNE), a raw firing-rate change, or the words 'low-dimensional manifold' / 'the culture learned' EARN NOTHING on their own. They count ONLY when tied to something quantitative — discriminability, decoding accuracy, Fisher information, KL/MI/transfer entropy, channel capacity, manifold separability/capacity, or a properly-controlled behavioral/performance metric. APPLICABILITY GATE — classify the paper FIRST, then score: (N/A — infrastructure only) a simulator / API / framework / library / language / code-generation / benchmark / device / SDK / platform paper that makes NO neural-coding, learning, or representation claim is NON-APPLICABLE → score a NEUTRAL ≈50, neither rewarded nor punished, EVEN THOUGH it simulates or records neurons; a missing entropy/MI analysis in such a paper is NOT a deficiency. (Simulator/platform-support track) a simulator/tool/platform paper that DOES claim to support neural computation / coding / learning / population-dynamics analysis is scored on whether it ENABLES reproducible representation/information analysis — clean population-state observability (exportable spikes/rates/voltages/synaptic events/latent variables with units + time base), stimulus/task/trial metadata, repeated-trial/seed/noise structure, closed-loop hooks, and ideally a worked, runnable example computing a geometry or information metric; such a paper CAN and SHOULD score ABOVE 50 when it provides these, and is NOT capped at neutral. (Scientific-claim track) a model/science/wetware study that claims encoding, decoding, representation, learning, communication, efficient coding, capacity, attractor/manifold computation, or information flow is scored on whether those claims are actually QUANTIFIED with the evidence above. (Mixed track) a simulator/platform paper containing biological case studies is scored on the coding-relevant case studies, not the mere existence of the tool. ANCHORED SCORE BANDS (emit a SINGLE 0–100): ≈50 = non-applicable infrastructure OR claims discussed only conceptually/qualitatively (neutral); 25–45 = makes coding/representation/learning/information claims but leaves them qualitative or hand-wavy where quantification clearly applies; 55–75 = provides a worked, reproducible representation-geometry, learning, or information analysis with clear variables and reasonable statistics (or a simulator/platform that ships population-state exports + trial structure + a worked geometry/information example); 80–90 = formal information-theoretic or information-geometric treatment with estimator/binning details, controls, uncertainty, and reusable code/data; 90–100 = strong formal theory PLUS validated implementation, sensitivity analysis, null models, benchmark outputs, and archival reproducibility. KEY RULE: do NOT assign a low score merely because a tool/simulator/platform paper does not compute mutual information; reserve scores below 50 ONLY for papers whose OWN research question is neural coding / information processing / learning yet leave it unquantified. When unsure whether a paper is a tool/methods contribution or a coding study, default to ≈50. (Historical alias: this dimension was 'Neural-Coding / Information-Theoretic Rigor' through rubric 0.1.x; 0.2.0 broadened the admissible evidence to population/representation geometry; 0.3.0 unified the computational and biohybrid/wetware rubrics, adding closed-loop learning/adaptation and criticality evidence — without changing its weight or its applicability-first stance.)",
    },
  ],
  registry: {
    extract: extractNeuroAccessions,
    resolve: resolveNeuroAccessions,
  },
};
