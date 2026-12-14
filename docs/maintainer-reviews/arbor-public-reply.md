Thank you for pointing us to `nsuite` and for clarifying the distinction between the original paper and today's library. Our blanket claim that benchmark scripts were unavailable was too broad. We have corrected the workspace assessment.

We inspected `nsuite` at commit `5af75d193bae5d43fad3fc87912ab22b53bf41d6`, including the busyring implementation, ring/kway JSON configurations, `parameters.hpp`, benchmark documentation and CI configuration:
https://github.com/arbor-sim/nsuite/tree/5af75d193bae5d43fad3fc87912ab22b53bf41d6

The revised provisional scores are:

| Dimension | Score |
|---|---:|
| Data/stimulus disclosure | 80 |
| Dataset/model resolvability | 85 |
| Simulator/code availability | 78 |
| Model-to-code traceability | 80 |
| Model specification | 80 |
| Reproducibility package | 70 |
| Neural-coding rigor | 50 — neutral, not applicable to this infrastructure paper |
| Weighted overall | 72 |

The current implementation and configurations provide evidence for input disclosure, model specification and traceability that our earlier assessment overlooked. The paper's historical HPC setup and current suite are not assumed identical. The paper names Cray MPI without an exact version, which limits specificity of the historical toolchain.

This is a static reassessment of the paper **plus current software resources**, not independent reproduction of the original benchmarks. We did not run simulations or CI, establish whether the original raw benchmark outputs are available, or inspect the contents of the historical Arbor archive. Those are review limitations, not findings that resources are absent. The scores are rubric judgments, not probabilities.

The original evaluation is preserved. A Zenodo update is being prepared; no new report version has been published yet.
