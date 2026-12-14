// Bibliography for the BioHybridEval report. Entries were checked against
// Crossref / DataCite metadata for each DOI. Numbers are assigned in order of
// first citation by the report builder (see makeCiter).

export interface Ref {
  key: string;
  text: string; // ASCII-safe formatted reference, without the number
}

const REFS: Ref[] = [
  { key: "directory", text: "Biohybrids researcher directory. Bioelectricity.net. https://bioelectricity.net/api/biohybrids (data checked 2026-11-06; accessed 2026-12-12)." },
  { key: "fair", text: "Wilkinson MD, Dumontier M, Aalbersberg IJ, et al. The FAIR Guiding Principles for scientific data management and stewardship. Scientific Data. 2016;3:160018. doi:10.1038/sdata.2016.18" },
  { key: "fair4rs", text: "Barker M, Chue Hong NP, Katz DS, et al. Introducing the FAIR Principles for research software. Scientific Data. 2022;9:622. doi:10.1038/s41597-022-01710-x" },
  { key: "europepmc", text: "Europe PMC: search and full-text services. EMBL-EBI. https://europepmc.org (accessed 2026-12-12)." },
  { key: "eutils", text: "Entrez Programming Utilities (E-utilities), PubMed Central. National Center for Biotechnology Information. https://www.ncbi.nlm.nih.gov/books/NBK25501/ (accessed 2026-12-12)." },
  { key: "arxiv", text: "arXiv e-print repository. Cornell University. https://arxiv.org (accessed 2026-12-12)." },
  { key: "crossref", text: "Crossref REST API. Crossref. https://api.crossref.org (accessed 2026-12-12)." },
  { key: "datacite", text: "DataCite REST API. DataCite. https://api.datacite.org (accessed 2026-12-12)." },
  { key: "github", text: "GitHub REST API. GitHub, Inc. https://docs.github.com/rest (accessed 2026-12-12)." },
  { key: "claude", text: "Anthropic. Claude Sonnet 4.6 (model id claude-sonnet-4-6). Large language model, accessed via API, December 2026." },
  { key: "gpt", text: "OpenAI. GPT-5.4 (model id gpt-5.4). Large language model, accessed via API, December 2026." },
  { key: "pearson", text: "Pearson K. Note on regression and inheritance in the case of two parents. Proceedings of the Royal Society of London. 1895;58:240-242. doi:10.1098/rspl.1895.0041" },
  // Publications associated with evaluated repositories
  { key: "10.1126/scirobotics.adr6472", text: "Zimmerman JF, Drennan DJ, Ikeda J, Jin Q, Ardona HAM, Kim SL, Ishii R, Parker KK. Bioinspired design of a tissue-engineered ray with machine learning. Science Robotics. 2025;10(99):eadr6472. doi:10.1126/scirobotics.adr6472" },
  { key: "10.1126/science.abl6395", text: "Chang H, Liu Q, Zimmerman JF, et al. Recreating the heart's helical structure-function relationship with focused rotary jet spinning. Science. 2022;377(6602):180-185. doi:10.1126/science.abl6395" },
  { key: "10.1126/sciadv.aeg6317", text: "Yang H, Williamson AS, McGee D, et al. Modular assembly and repair of biohybrid machines using force-enhanced skeletal muscle actuators. Science Advances. 2026;12(49):eaeg6317. doi:10.1126/sciadv.aeg6317" },
  { key: "10.1007/s12021-026-09833-x", text: "Kim C, Kim M, Cao H, Hsieh TY, Zhang YJ, Cohen-Karni T, Webster-Wood VA. Predicting macroscopic axon topology from microscopic kinematics: an interactive tracking and random walk pipeline for substrate-dependent cortical neurospheres. Neuroinformatics. 2026;24(4):77. doi:10.1007/s12021-026-09833-x" },
  { key: "10.1016/j.isci.2026.117033", text: "Bennington MJ, Rogers SM, Neustadter DM, Quinn RD, Sutton GP, Chiel HJ, Webster-Wood VA. Context-dependent mechanical reconfiguration is necessary for multifunctional behavior in an intrinsically confined hydrostat. iScience. 2026;29(8):117033. doi:10.1016/j.isci.2026.117033" },
  { key: "10.48550/arXiv.2512.15994", text: "Mekkattu M, Michelis MY, Katzschmann RK. SORS: a modular, high-fidelity simulator for soft robots. arXiv:2512.15994. 2025. doi:10.48550/arXiv.2512.15994" },
  { key: "10.48550/arXiv.2308.02453", text: "Toshimitsu Y, Forrai B, Cangan BG, Steger U, Knecht M, Weirich S, Katzschmann RK. Getting the ball rolling: learning a dexterous policy for a biomimetic tendon-driven hand with rolling contact joints. arXiv:2308.02453. 2023. doi:10.48550/arXiv.2308.02453" },
  { key: "10.1109/LRA.2022.3154050", text: "Dubied M, Michelis MY, Spielberg A, Katzschmann RK. Sim-to-real for soft robots using differentiable FEM: recipes for meshing, damping, and actuation. IEEE Robotics and Automation Letters. 2022;7(2):5015-5022. doi:10.1109/LRA.2022.3154050 (full text read from arXiv:2201.12560)" },
  { key: "10.48550/arXiv.2605.13315", text: "Zhou J, Tanneberg D, Habibollahi F, et al. Embodied neurocomputation: a framework for interfacing biological neural cultures with scaled task-driven validation. arXiv:2605.13315. 2026. doi:10.48550/arXiv.2605.13315" },
  { key: "10.48550/arXiv.2007.15316", text: "Mestre R, Palacios LS, Miguel-Lopez A, Arque X, Pagonabarraga I, Sanchez S. Extraction of the propulsive speed of catalytic nano- and micro-motors under different motion dynamics. arXiv:2007.15316. 2020. doi:10.48550/arXiv.2007.15316" },
  { key: "10.1073/pnas.1910837117", text: "Kriegman S, Blackiston D, Levin M, Bongard J. A scalable pipeline for designing reconfigurable organisms. Proceedings of the National Academy of Sciences. 2020;117(4):1853-1859. doi:10.1073/pnas.1910837117" },
  { key: "10.1126/scirobotics.abf1571", text: "Blackiston D, Lederer E, Kriegman S, Garnier S, Bongard J, Levin M. A cellular platform for the development of synthetic living machines. Science Robotics. 2021;6(52):eabf1571. doi:10.1126/scirobotics.abf1571" },
  { key: "waveclus", text: "Chaure FJ, Rey HG, Quian Quiroga R. A novel and fully automatic spike-sorting implementation with variable number of features. Journal of Neurophysiology. 2018;120(4):1859-1871. doi:10.1152/jn.00339.2018" },
  { key: "xenobots-zenodo", text: "Garnier S. swarm-lab/xenobots: Original release. Zenodo. 2021. doi:10.5281/zenodo.4435617" },
];

const BY_KEY = new Map(REFS.map((r) => [r.key, r]));

/** Numbered citation helper: numbers are assigned in order of first use. */
export function makeCiter() {
  const order: string[] = [];
  const cite = (...keys: string[]): string => {
    const nums = keys.map((k) => {
      if (!BY_KEY.has(k)) throw new Error(`Unknown reference key: ${k}`);
      let i = order.indexOf(k);
      if (i === -1) { order.push(k); i = order.length - 1; }
      return i + 1;
    });
    return `[${nums.sort((a, b) => a - b).join(", ")}]`;
  };
  const list = (): Ref[] => order.map((k) => BY_KEY.get(k)!);
  return { cite, list };
}
