# MorphoEval: framework and evaluation method

MorphoEval evaluates **simulation and analysis implementations**, rather than
scoring papers alone. It asks whether a script implements its cited source
faithfully, whether its outputs agree with biological observations, and whether
the implementation and assessment can be reproduced. BioEval and NeuroEval are
related paper-evaluation systems; MorphoEval applies a versioned rubric to
software checkpoints and publishes evidence-linked assessments as nanopublications.

This methods description follows the repository's MorphoEval README, rubric,
existing report manuscript and graph generator at revision
`11a5328e3b22` (full revision in the bundled framework source manifest).
The expanded-corpus results later in this paper use the separately frozen
revision `330ea96196e8` (full revision in the bundled corpus inventory).
The two snapshots serve different purposes: current framework documentation
versus a previously computed inventory. No counts from the older snapshot are
presented as a census of the newer one.

## Seven dimensions, two groups and three subcategories

Rubric version 0.1.0 separates **faithfulness (70%)** from
**reproducibility (30%)**. Faithfulness is further decomposed into
model implementation and biological validation. These three sub-axes should
be reported side by side, because faithful implementation of an equation does
not establish the equation's biological adequacy.

| Subcategory | Dimension | Weight |
|:--|:--|--:|
| Model implementation (30%) | Model fidelity to the source | 20 |
| Model implementation (30%) | Parameter expressivity | 10 |
| Biological validation (40%) | Specimen match | 25 |
| Biological validation (40%) | Morphometric validation | 15 |
| Reproducibility (30%) | Source and data traceability | 10 |
| Reproducibility (30%) | Code-to-model traceability | 8 |
| Reproducibility (30%) | Reproducibility package | 12 |

**Model fidelity** asks whether code implements the cited equations or formal
encoding rather than a loose analogy. **Parameter expressivity** asks whether
parameters control their intended features across their stated ranges.
**Specimen match** compares outputs with actual specimens or explicitly identified
source figures; those two reference types should not be conflated.
**Morphometric validation** requires quantitative output measurements compared
with specimen or literature values. **Source traceability** concerns resolvable
papers, repositories and data provenance. **Code traceability** links individual
modeling steps to equations, sections or figures. **Reproducibility package**
concerns dependency pins, seeds, documented commands and execution environment.

Dimensions receive criterion-referenced ratings from 0 to 100. These are
**uncalibrated ratings, not probabilities**. A rating of 76 does not mean a 76%
probability of scientific correctness. The weighted overall rating is a summary,
not a substitute for the three sub-axes and their supporting evidence.

For a structurally non-applicable dimension, MorphoEval reports both an
applicable-only score, renormalized over applicable weights, and a padded score
that assigns 50 to non-applicable weights. If the non-applicable weight fraction
is alpha, the padded score equals
`(1 - alpha) * applicable_score + 50 * alpha`.
Padding therefore shrinks toward 50; it is not mathematically neutral.
Unevaluated scripts should carry no scores, rather than fabricated zeroes or
assumed baseline ratings.

## From a source model to an auditable checkpoint

The documented workflow has two stages. In the construction stage a human
selects a paper, formal encoding, dataset or testable claim. A builder records
the sources, pins input fingerprints, implements or decodes the model, and
produces figures, animations and measurements. The implementation may reproduce
equations, decode an existing representation of form, or test a claim against
measurements; these are different tasks and should be identified explicitly.

In the evaluation stage, assessors inspect a recorded code checkpoint against
the seven dimensions. Audit records retain scores, justifications, code loci,
references and assessor provenance. The protocol distinguishes the builder
from the assessor and describes second-assessor review across model providers.
That is a protocol goal and a source-reported practice, not evidence that every
entry in the expanded campaigns has independently matched assessments.
Comparisons between assessors require the same code checkpoint, rubric and
available evidence; model labels alone do not establish independence or identity.

Output measurement adds artifact hashes and quantitative comparisons to the
audit. The repository distinguishes a specification fingerprint (parameters,
resolution and seed) from rendered artifact hashes and input dataset hashes.
These fingerprints identify the assessed inputs and outputs; they do not
establish empirical validity by themselves.

Structured claim boundaries distinguish what is **reported in the source**,
what is **reconstructed in the script**, the **transfer boundary**, and what the
implementation **does not claim**. Such boundaries prevent a visual
reconstruction, a mathematical theorem and an empirical biological test from
being presented as equivalent evidence.

## Nanopublications: assertion, provenance and publication information

The graph builder converts audit records and available measurement sidecars
into RDF nanopublications using governed ProbKnow templates. A nanopublication
separates an **assertion** from its **provenance** and **publication information**,
linked by a head graph. For MorphoEval this links the assessed claim, rubric
dimension, score, verdict and evidence to the source checkpoint and recorded
assessor, with attribution, creation information, licensing and template links.
Evidence items can identify code loci, generated artifacts and measurements
with their reference values.

In the current generator, dimension scores are serialized as `pk:hasScore`
using `score / 100`. This changes the numeric range, not the epistemic meaning:
the value remains an uncalibrated rubric rating. The older report manuscript's
discussion of `pk:hasProbability` describes a legacy representation and is not
the current implementation. The current generator also provides handling for
the overall claim's `pk:weightOfEvidence`; this remains a score rescaling when
included, not a calibrated probability.

The documented publication workflow validates graph/template conformance,
signs the nanopublication, checks its trusty identifier and signature, and
publishes to the test registry before production. A permanent content-addressed
identifier permits retrieval and integrity checks. The local publication
manifest records the identifier and publication stage. A valid signature
supports integrity and attribution, not the correctness of the scientific claim.
This paper has not independently repeated registry publication or verified all
historical signatures and remote availability.

## Remediation, supersession and queryable history

A human reviews the assessment and chooses changes; the builder revises the
implementation and regenerates outputs. A subsequent assessment records the
new checkpoint and evidence. Published nanopublications are immutable:
new assessments use `npx:supersedes` links rather than editing earlier claims.
The documented builder resolves the current chain head to avoid branching
version histories. Rubric definitions can be reused rather than duplicated for
each unrelated simulation.

This structure permits queries across claims, dimensions and assessment
histories while preserving disagreements and prior judgments. It supports
traceable correction; a higher later score alone does not demonstrate a causal
gain or independent replication. Ontology 2.0 support is documented as a
separate migration, with staged templates unsuitable for production signing
until published template identifiers are supplied.

## How the corpus audit relates to the framework

The following inventory tests reference traceability and inspects selected
evidence within the growing repository. It is **supporting analysis of the
framework's corpus**, not a replacement definition of MorphoEval and not a
complete execution of the seven-dimension protocol on every campaign entry.
Its proposed evidence tiers complement the existing rubric; they do not replace
its three subcategories or retrospectively assign new scores.

Framework sources, all pinned to the methods revision above:

1. `morphoeval/README.md`: evaluation cycle, graph structure and publication.
2. `morphoeval/rubric.yaml`: dimensions, weights, applicability and boundaries.
3. `morphoeval/report/report.md`: existing framework manuscript; historical
   counts and legacy serialization passages are not treated as current results.
4. `morphoeval/build_morphoeval_kg.py`: current score serialization.

