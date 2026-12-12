// BioHybridEval pilot corpus: every distinct repository in the Biohybrids
// directory (bioelectricity.net/api/biohybrids, checkedAt 2026-11-06), pinned to
// the default-branch HEAD commit observed on 2026-12-12 and paired with its
// associated publication where one could be identified.
//
// textSource:
//   "pmc"   — full text via NCBI E-utilities (PMC id)
//   "arxiv" — full text from the arXiv PDF
//   "repo"  — no open full text supplied; evaluated on pinned repository
//             evidence (README, file tree, leading source files) plus the
//             Europe PMC abstract when a paywalled paper is known.

export type TextSource = "pmc" | "arxiv" | "repo";

export interface Subject {
  slug: string;
  repo: string; // owner/name
  commit: string;
  lab: string;
  researchers: string[];
  textSource: TextSource;
  paperTitle: string | null;
  paperDoi: string | null;
  pmcId?: string;
  arxivId?: string;
  // How the paper was linked to the repository.
  linkBasis: string;
}

export const DIRECTORY_URL = "https://bioelectricity.net/api/biohybrids";
export const DIRECTORY_CHECKED_AT = "2026-11-06";
export const PINNED_ON = "2026-12-12";

export const CORPUS: Subject[] = [
  {
    slug: "seasdbg-biohybridrays", repo: "SeasDBG/BiohybridRays", commit: "54276d679a66f1d03874a383a17e2d321bf99777",
    lab: "Disease Biophysics Group (Harvard)", researchers: ["Kevin Kit Parker"], textSource: "repo",
    paperTitle: "Bioinspired design of a tissue-engineered ray with machine learning", paperDoi: "10.1126/scirobotics.adr6472",
    linkBasis: "README names the paper by title (Science Robotics 2025); it is not open access, so only its abstract is supplied with the repository evidence. (The repository does not cover the group's earlier 2016 phototactic-ray paper.)",
  },
  {
    slug: "seasdbg-calciumsparks", repo: "SeasDBG/calciumsparks", commit: "55a38f97973c49160ab6af36a24cbdb8c2a4e8d9",
    lab: "Disease Biophysics Group (Harvard)", researchers: ["Kevin Kit Parker"], textSource: "repo",
    paperTitle: null, paperDoi: null, linkBasis: "No associated publication named in the repository.",
  },
  {
    slug: "seasdbg-frjs", repo: "SeasDBG/FRJS", commit: "18e38f1413a64874dfb7157afd9d222b54dd252b",
    lab: "Disease Biophysics Group (Harvard)", researchers: ["Kevin Kit Parker"], textSource: "pmc",
    paperTitle: "Recreating the heart's helical structure-function relationship with focused rotary jet spinning", paperDoi: "10.1126/science.abl6395", pmcId: "10077766",
    linkBasis: "Repository description: 'Codebase for the Focused Rotary Jet Spinning paper'; matched by title (author manuscript).",
  },
  {
    slug: "cmu-borg-skeletal-muscle-actuator", repo: "CMU-BORG/compliant-skeleton-muscle-actuator", commit: "9aba2d230e403335c11422139d3cde1a3074579e",
    lab: "Biohybrid and Organic Robotics Group (CMU)", researchers: ["Victoria Webster-Wood"], textSource: "pmc",
    paperTitle: "Modular assembly and repair of biohybrid machines using force-enhanced skeletal muscle actuators", paperDoi: "10.1126/sciadv.aeg6317", pmcId: "13826969",
    linkBasis: "Repository description ('modular biohybrid machines using force-enhanced skeletal muscle') matches the paper title; README is empty, so the link is inferred, not stated by the repository.",
  },
  {
    slug: "cmu-borg-hydrogel-framework", repo: "CMU-BORG/Hydrogel-Characterization-Framework", commit: "b79f750df20aa1d80c64506fd6901396b1d3961b",
    lab: "Biohybrid and Organic Robotics Group (CMU)", researchers: ["Victoria Webster-Wood"], textSource: "repo",
    paperTitle: null, paperDoi: null, linkBasis: "README describes the framework but names no publication.",
  },
  {
    slug: "cmu-borg-neurosphere-tracking", repo: "CMU-BORG/CBET_Neurosphere_Tracking-and-Analysis", commit: "06ebde15fc5cbafa945e092ac80902f458f9fa8c",
    lab: "Biohybrid and Organic Robotics Group (CMU)", researchers: ["Victoria Webster-Wood"], textSource: "pmc",
    paperTitle: "Predicting Macroscopic Axon Topology from Microscopic Kinematics: An Interactive Tracking and Random Walk Pipeline for Substrate-Dependent Cortical Neurospheres", paperDoi: "10.1007/s12021-026-09833-x", pmcId: "13823826",
    linkBasis: "README cites the paper by title (Kim et al. 2026); published version found in Europe PMC.",
  },
  {
    slug: "cmu-borg-buccal-mass", repo: "CMU-BORG/BuccalMassReconfiguration", commit: "da5328de2e3177ebbb347bbd9debd758c1f9c65f",
    lab: "Biohybrid and Organic Robotics Group (CMU)", researchers: ["Victoria Webster-Wood"], textSource: "pmc",
    paperTitle: "Context-dependent mechanical reconfiguration is necessary for multifunctional behavior in an intrinsically confined hydrostat", paperDoi: "10.1016/j.isci.2026.117033", pmcId: "13487284",
    linkBasis: "README names the paper by title; published version found in Europe PMC.",
  },
  {
    slug: "srl-ethz-sors", repo: "srl-ethz/sors", commit: "5355490a3a51bb60e41e393259b372403415b892",
    lab: "Soft Robotics Lab (ETH Zurich)", researchers: ["Robert Katzschmann", "Manuel Mekkattu"], textSource: "arxiv",
    paperTitle: "SORS: A Modular, High-Fidelity Simulator for Soft Robots", paperDoi: "10.48550/arXiv.2512.15994", arxivId: "2512.15994",
    linkBasis: "README links the arXiv paper.",
  },
  {
    slug: "srl-ethz-faive-gym", repo: "srl-ethz/faive_gym_oss", commit: "e46ae11fe3f52619ba52284adf8a34e92ed73a14",
    lab: "Soft Robotics Lab (ETH Zurich)", researchers: ["Robert Katzschmann", "Manuel Mekkattu"], textSource: "arxiv",
    paperTitle: "Getting the Ball Rolling: Learning a Dexterous Policy for a Biomimetic Tendon-Driven Hand with Rolling Contact Joints", paperDoi: "10.48550/arXiv.2308.02453", arxivId: "2308.02453",
    linkBasis: "README links the arXiv preprint of the Humanoids 2023 paper.",
  },
  {
    slug: "srl-ethz-diffpd-sim2real", repo: "srl-ethz/diffPD_sim2real", commit: "825e7b7c4638d18f0b35707eb192bedf955a7157",
    lab: "Soft Robotics Lab (ETH Zurich)", researchers: ["Robert Katzschmann", "Manuel Mekkattu"], textSource: "arxiv",
    paperTitle: "Sim-to-Real for Soft Robots using Differentiable FEM: Recipes for Meshing, Damping, and Actuation", paperDoi: "10.1109/LRA.2022.3154050", arxivId: "2201.12560",
    linkBasis: "README names the paper (earlier working title); matched through Crossref and arXiv.",
  },
  {
    slug: "cortical-labs-cl-sdk", repo: "Cortical-Labs/cl-sdk", commit: "8ca25a7c5fb5c71d0098eda1a970f26ebd32c76b",
    lab: "Cortical Labs", researchers: ["Brett Kagan"], textSource: "repo",
    paperTitle: null, paperDoi: null, linkBasis: "SDK/simulator repository; no associated publication named.",
  },
  {
    slug: "cortical-labs-cl-api-doc", repo: "Cortical-Labs/cl-api-doc", commit: "a6726472cb3375ebcd836ec2dd239ebff7a1624a",
    lab: "Cortical Labs", researchers: ["Brett Kagan"], textSource: "repo",
    paperTitle: null, paperDoi: null, linkBasis: "Documentation repository; no associated publication.",
  },
  {
    slug: "cortical-labs-embodied-neurocomputation", repo: "Cortical-Labs/embodied-neurocomputation", commit: "6315299ece5e63d827107cf61c1ad63137d550d0",
    lab: "Cortical Labs", researchers: ["Brett Kagan"], textSource: "arxiv",
    paperTitle: "Embodied Neurocomputation: A Framework for Interfacing Biological Neural Cultures with Scaled Task-Driven Validation", paperDoi: "10.48550/arXiv.2605.13315", arxivId: "2605.13315",
    linkBasis: "README cites the arXiv DOI.",
  },
  {
    slug: "cortical-labs-pywaveclus", repo: "Cortical-Labs/PyWaveClus", commit: "cd9c14b532fc47a3bcb13a5f931c6b412a3e99f0",
    lab: "Cortical Labs", researchers: ["Brett Kagan"], textSource: "repo",
    paperTitle: null, paperDoi: null, linkBasis: "Python port of WaveClus3; the cited Chaure et al. 2018 paper describes the original MATLAB tool, not this port.",
  },
  {
    slug: "mestre-nmat", repo: "rafamestre/NMAT-nanomicromotor-analysis-tool", commit: "e6d30dd01be5e8f3bdf4a0ad4a107fe113fcdb5c",
    lab: "Biohybrid Futures / Smart Nano-Bio-Devices", researchers: ["Rafael Mestre", "Florencia Lezcano"], textSource: "arxiv",
    paperTitle: "Extraction of the propulsive speed of catalytic nano- and micro-motors under different motion dynamics", paperDoi: "10.48550/arXiv.2007.15316", arxivId: "2007.15316",
    linkBasis: "README names this preprint as the publication presenting the tool.",
  },
  {
    slug: "mestre-nmtt", repo: "rafamestre/NMTT-nanomicromotor-tracking-tool", commit: "6f4f0fa28d9c5c51db7d8bcfb7a10c4593d2d924",
    lab: "Biohybrid Futures", researchers: ["Rafael Mestre"], textSource: "repo",
    paperTitle: null, paperDoi: null, linkBasis: "Tool repository with a Zenodo software DOI; cites application papers but no paper presenting the tool.",
  },
  {
    slug: "mestre-cell-counter", repo: "rafamestre/cell-counter", commit: "e10a44178c4a9e6ef4d33c95f7600c223c3ae603",
    lab: "Biohybrid Futures", researchers: ["Rafael Mestre"], textSource: "repo",
    paperTitle: null, paperDoi: null, linkBasis: "No README and no associated publication.",
  },
  {
    slug: "brl-openabb-fdm", repo: "bristolroboticslab/OpenABB-FDM", commit: "97fa80a4690a9b7d9fd83ab0fcc891a16cf0646e",
    lab: "Soft Robotics Group, Bristol Robotics Laboratory", researchers: ["Jonathan Rossiter"], textSource: "repo",
    paperTitle: null, paperDoi: null, linkBasis: "Robotic additive-manufacturing code; no associated publication named.",
  },
  {
    slug: "kriegman-reconfigurable-organisms", repo: "skriegman/reconfigurable_organisms", commit: "9a5d685c2f26259122683d304e1ac98d54bac805",
    lab: "Blackiston Lab", researchers: ["Douglas Blackiston"], textSource: "pmc",
    paperTitle: "A scalable pipeline for designing reconfigurable organisms", paperDoi: "10.1073/pnas.1910837117", pmcId: "6994979",
    linkBasis: "Directory description names Kriegman, Blackiston et al.; matched by title in Europe PMC (open access).",
  },
  {
    slug: "swarm-lab-xenobots", repo: "swarm-lab/xenobots", commit: "3d8e4c3f460578700039a1c111d14adc6b1ccb52",
    lab: "Blackiston Lab", researchers: ["Douglas Blackiston"], textSource: "repo",
    paperTitle: "A cellular platform for the development of synthetic living machines", paperDoi: "10.1126/scirobotics.abf1571",
    linkBasis: "README names the paper; it is not open access (no PMC full text), so only its abstract is supplied with the repository evidence.",
  },
];
