// BioHybridEval domain configuration for the shared eval-core pipeline.
//
// Same engine and process as NeuroEval: Agent A extracts evidence, GitHub repo
// signals are fetched, identifiers are resolved against live registries, then
// Agent C scores and Agent D critiques. Only the rubric differs. Subjects are
// biohybrid-robotics code repositories paired with their associated publication
// when one exists (muscle/cardiac actuators, xenobots, micromotors, living-neuron
// computing platforms, soft-robot simulators used for biohybrid design).
//
// Weights mirror NeuroEval (15/12/12/15/14/7/25) so the two reports split the
// same way: dims 1-6 = Reproducibility, dim 7 = content rigor.
//
// The registry is NeuroEval's (neuro + bio archives + DOI resolver), because
// biohybrid papers cite the same archives (GEO/SRA/DANDI/Zenodo DOIs, etc.).

import type { DomainConfig } from "@workspace/eval-core";
import { NEURO_CONFIG } from "@workspace/neuro-config";

export const BIOHYBRID_RUBRIC_VERSION = "0.1.0";

export const BIOHYBRID_CONFIG: DomainConfig = {
  domainName:
    "biohybrid robotics and living machines (engineered muscle/cardiac tissue actuators, xenobots and other designed organisms, cell-driven micro/nanomotors, living-neuron computing platforms, and the simulators, tracking and analysis software used to design or measure them)",
  reviewerNoun: "biohybrid robotics and tissue-engineering peer reviewer",
  rubricVersion: BIOHYBRID_RUBRIC_VERSION,
  extractionGuidance: `- The EVALUATION SUBJECT is a code repository pinned to a commit, together with its associated publication when one is supplied. Treat the repository README/file listing and the publication text as one body of evidence, and say which part each item came from in "section" (e.g. "Paper: Methods", "Repository README", "Repository file tree").
- Biological material disclosure: cell type/source/line and species (C2C12 myoblasts, primary cardiomyocytes, hiPSC-derived cells, Xenopus embryonic tissue, cortical neurons), passage/differentiation protocol, culture duration, number of constructs / organisms / cultures, batch counts
- Data availability statements and deposits: raw force traces, videos, trajectories, microscopy, recordings; repository + accession/DOI (Zenodo, Figshare, Dryad, GEO, DANDI, etc.)
- Code / simulation / design-file availability: analysis scripts, simulators, controllers, CAD/STL/mesh files, printer G-code, evolutionary-design pipelines; language/toolchain/simulator versions (MATLAB release, Python deps, Isaac Gym, Voxelyze, FEM solver)
- Fabrication and actuation protocol: scaffold/hydrogel composition, printing parameters, electrical/optical/chemical stimulation parameters (voltage, frequency, pulse width, light wavelength/intensity, fuel concentration), mechanical boundary conditions
- Performance measurements: force/stress, contraction strain, swimming/walking speed (absolute and body lengths per second), lifespan/longevity, controllability, sim-to-real error, learning/task performance — with N, controls and statistics
- Model/simulation specification: constitutive models, material parameters and their calibration sources, numerical integrator/time step, random seeds, optimizer settings
- Missing declarations (constructs or results described with no data, code, design files or counts) and conflicting values (different N, speeds, forces, parameters in different places)`,
  scoringNotes: `SUBJECT TYPE MATTERS. Classify the subject first: (a) paper-backed experimental/biohybrid study with code, (b) paper-backed simulator/design-pipeline, (c) standalone tool/SDK/documentation repository with NO associated study text supplied. For (c), score the transparency dimensions on what the repository itself provides (a tool can have excellent code availability and packaging even without a paper); do NOT penalize absent biological data disclosure for a pure tool beyond the neutral handling described in each guidepost, and treat dimension 7 as non-applicable (~50) unless the repository itself reports quantified performance. Never invent paper content that was not supplied. Repository GitHub signals reflect the live default branch at scoring time; the subject is pinned to the commit stated in the input header.`,
  dimensions: [
    {
      key: "materialDataScore",
      label: "Biological Material & Data Disclosure",
      weight: 0.15,
      guidepost:
        "How completely are the living materials AND the experimental data disclosed? 100=cell/tissue source, species, line/passage, differentiation and culture timeline, construct/organism counts, AND all raw measurement data (force traces, videos, trajectories, imaging, recordings) deposited with repository+accession/DOI and a stated role; 75=materials well described and most data deposited, one or two gaps (e.g. videos only on request, N per condition unclear); 50=availability statement exists but data are summary-only or materials loosely described; 25=materials or data mentioned only in prose; 0=no disclosure. For a simulator / pure software / tracking-tool subject with no living material, score how completely the INPUTS it needs (meshes, material parameters, example datasets, configs) are disclosed and shipped, rather than penalizing absent cell-line details; for a tool repository with no example data at all, ≈40-50.",
    },
    {
      key: "resolvabilityScore",
      label: "Dataset/Design Resolvability",
      weight: 0.12,
      guidepost:
        "Do the cited data, design files, archives and identifiers actually resolve and match? 100=all identifiers (Zenodo/Figshare/Dryad DOIs, GEO/SRA/DANDI accessions, CAD/STL/mesh links, external dataset downloads) resolve and match the described content; 67=most resolve, minor mismatches or one link requiring manual request; 33=some resolve but key datasets/designs inaccessible; 0=identifiers missing/broken/private. For data or designs shipped directly inside the repository (no accession), judge whether they are present, described and locatable (high) versus referenced but absent (low). Use the resolver results supplied; do not assume an identifier resolves.",
    },
    {
      key: "codeDesignScore",
      label: "Code, Simulation & Design-File Availability",
      weight: 0.12,
      guidepost:
        "Are the analysis code, simulators, controllers and physical design files public, versioned and documented, with the toolchain pinned? 100=public+tagged release or archived DOI (Zenodo)+license+README depth+dependency manifest with versions+named runtime/simulator versions (e.g. MATLAB r2024a, Isaac Gym Preview 4, Python package pins) AND design files (CAD/STL/G-code/meshes) needed to rebuild the device; 67=public code but no release/archive or unpinned toolchain, or design files missing; 33=code exists but incomplete/stale/unlicensed; 0=no code. Interpolate on: license, archived DOI, release tags, dependency manifest, tests/CI, design-file completeness.",
    },
    {
      key: "traceabilityScore",
      label: "Protocol/Design-to-Code Traceability",
      weight: 0.15,
      guidepost:
        "Can each figure/result, model component and experimental processing step be located in the shared code, and does the code load its declared inputs? 100=each figure or table maps to a named script/notebook/command, each processing step (tracking, segmentation, force extraction, fitting, optimization) is in code, and the code loads declared data/design inputs; 75=main paths traceable with minor gaps; 50=some traceability but key preprocessing, parameters or calibration wiring unexplained; 25=code loads undeclared files or differs from the text; 0=cannot connect code to the described results. For a standalone tool, judge whether each documented feature maps to code and whether a worked example reproduces documented output.",
    },
    {
      key: "constructSpecScore",
      label: "Construct, Fabrication & Model Spec Clarity",
      weight: 0.14,
      guidepost:
        "Are the physical construct and/or the computational model specified precisely enough to re-create? 100=for wet constructs, scaffold/hydrogel composition, geometry and dimensions, fabrication/printing parameters, cell seeding density, stimulation parameters (electrical/optical/chemical with amplitudes, frequencies, durations), media and timeline are all stated; for simulations/design pipelines, constitutive models, material parameters with calibration sources, geometry/mesh resolution, integrator and time step, optimizer settings and seeds are stated; 75=main parameters traceable, some constants or calibration unclear; 50=several key parameters missing; 25=many hard-coded unexplained values; 0=construct or model untraceable.",
    },
    {
      key: "reproPackageScore",
      label: "Reproducibility Package Quality",
      weight: 0.07,
      guidepost:
        "100=pinned environment (deps/toolchain/simulator), documented run commands or workflow per figure, example inputs, expected outputs, seeds/checksums so a reviewer can regenerate a reported figure or metric; 70=mostly runnable with minor gaps; 40=significant manual reconstruction required (e.g. GUI-only steps, missing data paths, proprietary hardware without simulator); 0=not practically runnable. Proprietary hardware or licensed software (MATLAB, Isaac Gym) is acceptable when versions are pinned; note it as a limitation rather than scoring 0.",
    },
    {
      key: "performanceRigorScore",
      label: "Biohybrid Function Quantification & Validation Rigor",
      weight: 0.25,
      guidepost:
        "How rigorously does the work QUANTIFY and VALIDATE the function of the biohybrid system or of the model used to design it? This is scientific-content rigor, NOT transparency — score it independently of data/code availability. VALID EVIDENCE: (a) actuation metrics — force, stress, strain, power, frequency response — with N, variance and statistics; (b) locomotion/behaviour — speed normalized by body length, trajectory statistics, steering/phototaxis accuracy — against controls (acellular, untreated, passive or sham); (c) durability — lifespan, fatigue, recovery after repair; (d) sim-to-real / model validation — quantitative error between simulated and measured behaviour, held-out validation, sensitivity analysis, calibration against independent data; (e) for living-neuron computing, controlled learning/performance changes with media/sham controls and appropriate statistics; (f) uncertainty quantification (confidence intervals, posterior distributions, bootstraps). ANTI-GAMING CAVEAT: videos, qualitative 'the robot swam', single demonstration runs, or a rendered simulation with no measured comparison EARN NOTHING on their own; a speed or force without N, variance or a control is weak (≤45). APPLICABILITY GATE — classify FIRST: (N/A) a standalone tool / SDK / documentation / tracking or spike-sorting utility / printer-control repository that reports NO quantified functional result of its own → NEUTRAL ≈50, neither rewarded nor punished. (Tool-validation track) a tool whose own text validates its accuracy (e.g. tracking error against ground truth, simulator error against analytic solutions or hardware) → can score ABOVE 50. (Study track) a biohybrid / design / sim-to-real study → scored on whether its functional claims are quantified with the evidence above. ANCHORED BANDS (single 0-100): ≈50 non-applicable or purely conceptual; 25-45 functional claims left qualitative or under-controlled where quantification clearly applies; 55-75 quantified with N, controls and reasonable statistics; 80-90 rigorous controls, uncertainty, independent validation and reusable analysis; 90-100 additionally sensitivity analysis, null models/ablations and archival reproducibility of every quantified claim. Reserve <50 only for subjects whose OWN claim is functional performance yet leave it unquantified.",
    },
  ],
  registry: NEURO_CONFIG.registry,
};

export const REPRO_KEYS = [
  "materialDataScore",
  "resolvabilityScore",
  "codeDesignScore",
  "traceabilityScore",
  "constructSpecScore",
  "reproPackageScore",
] as const;
export const CONTENT_KEY = "performanceRigorScore";
