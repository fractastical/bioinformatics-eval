# Draft reply: Arbor: a morphologically-detailed neural network simulation library for HPC

https://github.com/arbor-sim/arbor/issues/2514

Thank you for pointing us to these resources. We have reassessed the paper alongside the current software, inspected at commit 5af75d193bae5d43fad3fc87912ab22b53bf41d6.

Maintainer-feedback reassessment (2026-10-17): original paper plus current, commit-pinned software resources. This is not a reconstruction of the original publication package. Static source/documentation review only; simulations and CI were not independently executed. Published Zenodo results remain historical.

Arbor's paper describes an HPC simulator; current nsuite provides public ring/kway benchmark implementations, JSON configurations, parameter definitions and a CI recipe. These resources correct the blanket claim that benchmark scripts are unavailable. The current suite has not been established as identical to the exact historical paper setup, and this review did not establish the availability or absence of the original raw benchmark outputs or a separate nsuite archive. No simulations or CI jobs were executed. The paper cites an Arbor software DOI; its archive contents were not inspected here.

Provisional overall: 72/100. These are rubric judgments, not probabilities; this expanded evidence scope is not a controlled before/after comparison.

- Data, Stimulus & Recording Disclosure: 80/100 — Pure simulation library: no empirical recordings or external datasets are expected. Generative inputs are well disclosed. The paper specifies both benchmark models (ring: ~130 compartments, HH soma, passive dendrites, 10k exp synapses; 10k-connectivity: 50 Hz synchronous, 10/20 ms min-delay) and dry-run params (87.5 Hz, 10 ms delay, 20 epochs). nsuite commits ring/kway JSON configs and parameters.hpp defaults (dt=0.025, duration=100, min_delay=10). ring.cpp encodes morphology rules and gid-seeded mt19937. Public params in code/CLI count as disclosure.
  Sources: https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/benchmarks/models/ring/medium.json, https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/benchmarks/engines/busyring/arbor/parameters.hpp, https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/benchmarks/engines/busyring/arbor/ring.cpp

- Dataset/Model Resolvability: 85/100 — The paper identifies Arbor v0.1 through a software DOI and GitHub; the current nsuite repository was verified public at a pinned commit. Software itself is the appropriate model artifact for this library; a separate model-registry deposit is not required. The cited Arbor archive was not inspected here, which is a review limitation rather than evidence of a broken identifier.
  Sources: https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/readme.md, https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/benchmarks/engines/busyring/arbor/ring.cpp

- Simulator, Platform & Code Availability: 78/100 — The paper names Arbor 0.1, NEURON 7.6.2 and compiler/CUDA versions. Current nsuite source is public at a pinned commit and its CI recipe specifies Ubuntu, GCC and CMake versions. The historical Cray MPI version is unstated. No claim is made that this exact nsuite commit has or lacks a separate DOI archive.
  Sources: https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/.github/workflows/main.yml, https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/systems/gh.sh

- Model/Protocol-to-Code Traceability: 80/100 — The inspected ring.cpp implements a ring recipe, morphology construction, channel/synapse references and event generation. parameters.hpp and ring/kway JSON files expose configuration. These establish traceability in the current suite, but do not establish that current scripts reproduce the exact original benchmark figures. Uninspected files and historical raw outputs are not described as absent.
  Sources: https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/benchmarks/engines/busyring/arbor/ring.cpp, https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/benchmarks/engines/busyring/arbor/parameters.hpp, https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/benchmarks/engines/busyring/neuron/run.py

- Neural Model & Culture Spec Clarity: 80/100 — The paper specifies numerical methods and model parameters; current nsuite exposes timestep, morphology-generation parameters and mechanism references in code/configuration. Public source-code parameters count as disclosure. Mechanism implementation contents in the cited historical Arbor archive were not inspected, so this review makes no claim about their completeness.
  Sources: https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/benchmarks/engines/busyring/arbor/ring.cpp, https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/benchmarks/engines/busyring/arbor/parameters.hpp

- Reproducibility Package Quality: 70/100 — The inspected documentation defines generated benchmark runners and output formats; a CI recipe installs Arbor and runs a small benchmark configuration. Historical performance results used specialized Cray HPC systems, so reproducing those performance comparisons entails platform-specific setup rather than a generic one-command commodity-hardware run. Raw-output availability and archive completeness remain review limitations, not confirmed omissions.
  Sources: https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/.github/workflows/main.yml, https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/run-bench.sh, https://github.com/arbor-sim/nsuite/blob/5af75d193bae5d43fad3fc87912ab22b53bf41d6/validation/rallpack1/README.md

- Neural Information Processing / Representation-Geometry Rigor: 50/100 — Arbor is a simulator/infrastructure paper making no neural-coding, encoding/decoding, information-theoretic, representation-geometry, or closed-loop learning claim. Its content is HPC performance (time-to-solution, scaling, energy, memory) and software engineering (vectorization, task scheduling, MPI overlap). Per the applicability gate this is non-applicable infrastructure and receives the neutral 50; absence of mutual-information or coding analysis is not a deficiency and never a gap.
  Sources: arXiv:1901.07454v1

## Verified remaining gaps
- The paper names Cray MPI but does not state its exact version; this limits toolchain specificity for the historical HPC benchmarks.

## Recommendations
- Document the exact historical toolchain, including Cray MPI, where recoverable.
- Link the original paper's benchmark configurations and output artifacts to specific source revisions, if available.
- Provide a clearly labelled current-suite reproduction recipe without implying it is identical to the original HPC experiment.

The workspace evaluation is updated; no public report revision has been released.
