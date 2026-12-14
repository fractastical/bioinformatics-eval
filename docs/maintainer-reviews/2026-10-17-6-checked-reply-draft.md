# Draft reply: BindsNET: A Machine Learning-Oriented Spiking Neural Networks Library in Python

https://github.com/BindsNET/bindsnet/issues/765

Thank you for pointing us to these resources. We have reassessed the paper alongside the current software, inspected at commit 45f6f487b537a9408fb279beded3a2844e524cb9.

Maintainer-feedback reassessment (2026-10-17): original paper plus current, commit-pinned software resources. This is not a reconstruction of the original publication package. Static source/documentation review only; simulations and CI were not independently executed. Published Zenodo results remain historical.

BindsNET's paper and current software resources are assessed together, with current repository content pinned separately from the archived v0.3.4 release. DATA.md, REPRODUCING.md, model equations/defaults, a dependency lockfile, CI configuration and a seeded smoke test are publicly available. Zenodo release metadata was verified. This is static review, not independently executed reproduction; upstream dataset mirrors and every paper citation were not individually checked. The Dockerfile Python version conflicts with the package's declared support range.

Provisional overall: 79/100. These are rubric judgments, not probabilities; this expanded evidence scope is not a controlled before/after comparison.

- Data, Stimulus & Recording Disclosure: 90/100 — DATA.md identifies the MNIST download and encoding pipeline, Atari resources and synthetic benchmark stimuli. REPRODUCING.md supplies commands and seeds. Generative inputs are substantially disclosed; repository data loaders must not be confused with datasets used in the original paper. No wetware or electrode requirements apply.
  Sources: https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/DATA.md, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/REPRODUCING.md

- Dataset/Model Resolvability: 90/100 — CITATION.cff declares concept DOI 10.5281/zenodo.20695115 and release DOI 10.5281/zenodo.20695116; the Zenodo API (status 200) confirms v0.3.4, publication 2026-06-15, and a 27.9 MB zip (md5:d441269f…). The paper DOI 10.3389/fninf.2018.00089 and upstream dataset URLs are declared. The model is defined inline (appropriate for a library); models_spec.rst gives equations and defaults sufficient to reconstruct every neuron and rule. No NeuroML/SONATA deposit is required for a Python library.
  Sources: https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/CITATION.cff, https://zenodo.org/api/records/20695116

- Simulator, Platform & Code Availability: 92/100 — Code is public and pinned (SHA 45f6f487…), archived on Zenodo (DOI 10.5281/zenodo.20695116, 2026-06-15) under AGPL-3.0. pyproject.toml bounds Python >=3.11,<3.14 and poetry.lock (401933 bytes, Poetry 2.5.1) exactly pins every dependency (e.g. ale-py==0.12.1), so dependency ranges are not a deduction. CI covers Python 3.11/3.12/3.13 with Poetry 2.4.3. BindsNET is itself the simulator, so no external simulator pin applies. Sole deduction: Dockerfile python:3.14-slim conflicts statically with requires-python <3.14.
  Sources: https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/pyproject.toml, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/poetry.lock, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/.github/workflows/python-app.yml, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/Dockerfile

- Model/Protocol-to-Code Traceability: 88/100 — The model-specification document links equations and defaults to source files and cited models, including documented deviations. REPRODUCING.md maps models to classes, commands and seeds. The inspected smoke-test source asserts an expected spike count. Test existence and documented mappings are credited; no test success or exact reproduction of every original paper result is claimed.
  Sources: https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/docs/source/models_spec.rst, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/REPRODUCING.md, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/test/repro/test_smoke_repro.py

- Neural Model & Culture Spec Clarity: 88/100 — models_spec.rst provides difference equations, unit-bearing defaults and documented deviations. Source-code defaults and CLI seeds count as disclosure rather than deficiencies because they are not repeated centrally. The review credits the substantial explicit model specification without claiming an independently validated implementation.
  Sources: https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/docs/source/models_spec.rst, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/REPRODUCING.md

- Reproducibility Package Quality: 82/100 — Package provides a pinned environment (poetry.lock exact versions, Python bounds, Dockerfile), REPRODUCING.md with per-model CLI commands and seeds, DATA.md with download/encoding details, CI on Python 3.11/3.12/3.13, a seeded smoke-reproduction test asserting EXPECTED_SPIKES=179, and a permanent Zenodo snapshot. Deductions: four MNIST rows marked 'not measured here'; the multi-simulator benchmark needs externally installed simulators; Dockerfile python:3.14-slim statically conflicts with requires-python <3.14.
  Sources: https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/REPRODUCING.md, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/test/repro/test_smoke_repro.py, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/Dockerfile, https://zenodo.org/api/records/20695116

- Neural Information Processing / Representation-Geometry Rigor: 50/100 — BindsNET is infrastructure: its research question is correct, efficient SNN simulation for ML, not how a network encodes information. The applicability gate classifies it N/A → neutral 50. Reported accuracies (95% MNIST, 85% Fashion-MNIST) are capability demonstrations, not information-theoretic claims; no MI, Fisher information, RDM, or manifold analysis is asserted, so none is a deficiency. The library does expose population-state observables (Monitor spikes/voltages/weights, encoders, Pipeline trial structure) but ships no worked coding/geometry example, so it stays at the neutral anchor without penalty.
  Sources: https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/REPRODUCING.md, https://github.com/BindsNET/bindsnet/blob/45f6f487b537a9408fb279beded3a2844e524cb9/DATA.md

## Verified remaining gaps
- Dockerfile base python:3.14-slim statically conflicts with pyproject.toml requires-python >=3.11,<3.14 — a confirmed static inconsistency.
- Four REPRODUCING.md rows (batched/supervised/convolutional/reservoir MNIST) carry 'not measured here' expected-output cells.
- The multi-simulator benchmark (paper Figure 11) requires external simulators (BRIAN2, PyNEST, ANNarchy, BRIAN2genn, Nengo) not bundled, so that figure is not single-command reproducible.

## Recommendations
- Resolve the Dockerfile python:3.14-slim vs. requires-python <3.14 conflict (use python:3.13-slim or broaden the upper bound) and re-test.
- Record expected numeric outputs for the four 'not measured here' MNIST rows, or document a hardware/compute-time caveat.
- Add a self-contained BindsNET-only benchmark timing script, or a BENCHMARK.md listing minimal external-simulator install steps.
- State deferred neuron defaults (e.g. tc_i_decay) directly in models_spec.rst for full reconstruction without reading source.
- Mirror Fashion-MNIST/CIFAR encoding settings into DATA.md to match the MNIST entry's completeness.

The workspace evaluation is updated; no public report revision has been released.
