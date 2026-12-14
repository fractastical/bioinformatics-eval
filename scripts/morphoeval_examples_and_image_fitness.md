# Worked examples: what the evaluations reveal

Counts alone do not explain what MorphoEval assesses. The following cases
illustrate improvement and disagreement using recorded graph scores and
the corresponding repository reports. They are selected examples, not a random
sample. The measurements and execution claims below are reported by those
assessments; this manuscript did not independently rerun the implementations.

## Leaf venation: from appearance to measured network structure

Runions-style leaf venation distinguishes an open branching tree from a closed,
reticulate network. A convincing leaf-shaped drawing is insufficient: the model
must reproduce the intended growth rules and the network's quantitative
properties. The recorded first and revised assessments show:

| Recorded criterion | Initial assessment | Revised assessment |
|:--|--:|--:|
| Specimen match | 20 | 89 |
| Morphometric validation | 30 | 91 |
| Overall | 40.9 | 91.3 |

The revised report describes segmenting two specimen photographs rather than
merely citing them. It records 168 enclosed areoles (spaces bounded by veins)
in the cleared-leaf specimen and 358 in the simulated network. Their recorded
loop-nesting indices are 0.6134 and 0.4462, respectively. These are meaningful
comparisons precisely because simulation and specimen are measured separately
and do not agree perfectly. They are not a claim of pixel-perfect reproduction.

The report also describes correcting growth topology through persistent source
tagging, exclusion of near genealogical connections, and rejection of crossing
segments. It reports a Strahler-order junction comparison with literature
measurements (r = 0.9679; MAE = 0.0208). This illustrates the distinction between
**implementation fidelity**, **image-derived morphology**, and **comparison with
external measurements**. The score change is a recorded reassessment after
remediation, not an isolated causal estimate of the value of any single fix.

Source: `2026-10-18-venation-audit` and its `-v2` successor, in
`morphoeval/kg/`; the revised report records checkpoint `c89d18d`.

## Conus shell pigmentation: outline agreement can hide pattern failure

Two assessments of the Conus implementation at recorded checkpoint `fb234bc`
disagree substantially:

| Recorded criterion | First assessor | Second assessor |
|:--|--:|--:|
| Specimen match | 84 | 35 |
| Morphometric validation | 88 | 45 |
| Overall | 87.3 | 50.5 |

The second assessor credits a silhouette intersection-over-union (IoU) of
0.835 against a fixture outline. IoU measures the shared area divided by the
union of two masks: it is evidence about the silhouette, not pigmentation or
developmental mechanism. The same report describes the rendered Rule 30 texture
as block-like rather than the thin dark reticulation and white tent patterns
of the specimen. It records pigment fractions of 0.50 for Rule 30 and 0.355
for the specimen reference. It also questions the extraction provenance of
fixture measurements and notes that the photographs were hashed but not
displayed or analyzed by that implementation.

This case shows why an overall rating, a high outline-overlap score, and a
reproducible animation cannot substitute for image inspection and
feature-specific comparisons. It also shows why nanopublications should retain
assessor disagreement instead of selecting only the larger score. Neither
assessment is declared correct solely because of its model-provider label.

Sources: `2026-10-18-conus-audit` and
`2026-10-19-conus-second-assessor-audit`, in `morphoeval/kg/`.

# Image fitness: comparison method, coverage and interpretation

Image fitness is a separate repository-level screening and ranking layer,
implemented in `morphoeval/verify_image_fitness.py`. It complements the rubric's
specimen-match and morphometric-validation dimensions; it is not an eighth
independently calibrated dimension or a probability of biological correctness.
This section describes the inspected code and stored summary at the methods
revision, not a new execution of the image pipeline.

## What is compared

For the direct-comparison branch, the verifier resolves a specimen image and
the simulation's animated GIF. It resizes the images, excludes fixed border
regions, compares the final rendered frame with the specimen, and checks
first-to-last frame change. Its visual component combines:

| Component | Weight | What it detects |
|:--|--:|:--|
| Sobel edge-orientation distributions | 30% | Directional texture structure |
| Radial Fourier-spectrum similarity | 30% | Spatial-frequency structure |
| Tensor coherency and edge density | 25% | Anisotropy and texture density |
| Simulated foreground occupancy | 15% | Sparse or near-empty rendering |

The occupancy term is a simulation-content check, not a registered specimen-mask
overlap. Resolution and frame-change multipliers, and penalties for sparse
images, adjust this component. The implementation returns 35 for single-frame
media; low-resolution or weakly changing animations receive soft penalties.
Thus the implementation is more nuanced than its introductory description of
strict animation and resolution gates.

For core entries with adequate direct comparison, the combined fitness is
55% visual component, 30% specimen-match rating and 15% morphometric-validation
rating, subject to clipping and penalties. The pass rule requires fitness at
least 70 and visual-component score at least 58. An image-measurement heuristic
can apply a 10-point penalty when measurements appear only self-referential.
This heuristic uses labels and equality of recorded values: it does not itself
verify independent empirical provenance.

## Stored coverage is not uniformly measured image agreement

The stored image-fitness summary contains 3,116 indexed models, with 2,116
reported as passing the threshold and 1,000 suppressed. Its labels comprise
86 `pass3_audited`, 30 `core_validated`, 2,000 `multiscale_verified`, and
1,000 `expansion_template` entries. These are repository tier labels, not
independent certifications. The summary reports 113 core models with
non-circular image metrics according to the verifier's heuristic.

These denominators describe the image index, not the 118 distinct claims in the
queried assessment graphs or the older 3,100-entry campaign inventory.
They must not be combined into one validated-experiment total.

Crucially, the branches do not all perform the same comparison. The unfitted
expansion branch derives a score from specimen coherency and suppresses those
entries. The multiscale branch can substitute
`76.5 + 14 * coherency + 0.6 * (slot modulo 7)` for an unavailable or low cached
visual score, then blend that value with the existing audit score. In the
inspected control flow, direct comparison is populated for the core branch,
not generally for multiscale entries. Consequently, the 2,116 reported passes
must **not** be described as 2,116 independently measured simulation-to-specimen
matches. The recorded summary is retained as a screening result with explicit
method qualification.

There are further implementation differences to reconcile before pooling this
ranking with the rubric. The verifier's audit-weight vector uses 15% for
parameter expressivity, 5% for code traceability and 10% for reproducibility
package, versus the canonical rubric's 10%, 8% and 12%. Its non-pass-3 core
branch can raise component values using existing overall scores. This manuscript
therefore preserves graph ratings and image-fitness results as separate outputs.

## What image fitness can and cannot establish

The method can flag empty frames, weak texture structure and broad morphological
differences. It does not establish correct equations, correct specimen identity,
measurement calibration or causal developmental fidelity. Reference-image
resolution must be checked: the inspected fallback map includes a Drosophila
gallery image for the C. elegans atlas and Odonata wing-cell entries. A resolvable
image path alone is not evidence that the reference organism or anatomical
feature is appropriate.

Likewise, first-to-last frame change is not a validated dynamical comparison:
a periodic animation may end where it began, while an unrelated animation may
change substantially. Resize and crop choices affect texture metrics. A
stronger validation protocol would retain original image attribution and hashes,
verify taxon and anatomical correspondence, register comparable regions, report
feature-specific residuals and evaluate a blinded held-out reference set.

For the present paper, report the specimen and output identities, comparison
branch, measured features, rubric scores and limitations together. The leaf
venation and Conus examples demonstrate why this detail is more informative
than a single image-fitness label.
