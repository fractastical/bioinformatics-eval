# Formal verification with Lean: mathematical evidence and its scope

MorphoEval includes a formal-mathematical evidence layer alongside software
assessment and image fitness. Lean expresses definitions, assumptions and
theorems in a typed language; its kernel can check proof terms against those
statements. This can establish a mathematical invariant for all inputs in a
specified domain, rather than checking only a finite collection of simulation
runs. It does not automatically verify the Python implementation or demonstrate
that a biological organism follows the formal model.

The repository contains a shared `MathOfBiology.lean` module, a
`Ruliobiology.lean` formalization and model-specific modules under
`morphoeval/lean/loops/`. The examples below were inspected at the methods
revision. They describe the actual theorem statements and proof structure,
not just their biological names. **No fresh Lean compilation was performed for
this manuscript.** Statements about completed builds in existing assessments
remain source-reported, distinct from our source inspection.

## Example 1: leaf-vein conservation by structural induction

The leaf-venation formalization defines a `VeinTree` with terminal tips and binary
forks. Radii and the exponent gamma are natural numbers. Its predicate
`ObeysMurrayLaw` requires the following equality at every fork:

$$r_{\mathrm{parent}}^\gamma =
r_{\mathrm{left}}^\gamma + r_{\mathrm{right}}^\gamma.$$

The theorem `murray_1926_tree_conservation` states that, **if this local law
holds throughout the tree**, the root capacity equals the sum of capacities
at all terminal tips:

$$r_{\mathrm{root}}^\gamma =
\sum_{\mathrm{tips}\ i} r_i^\gamma.$$

The source supplies a proof by induction on the tree. The terminal case is
immediate; the fork case combines the local equality with the two subtree
induction hypotheses. This is a substantive conditional invariant: local
conservation entails global conservation for every tree represented by that
datatype, not merely for the tree used in one plotted example.

Its assumptions also delimit the result. It does not derive Murray's law
from fluid mechanics, establish that real leaf radii satisfy the law, or prove
that every floating-point network produced by the Python code satisfies the
natural-number formalization. Those connections require separately checked
implementation mappings and empirical measurements. The venation case study's
image segmentation and junction measurements therefore complement, rather
than duplicate, the Lean result.

## Example 2: Rule 30 has an exact local inverse

The Conus-related module defines the Boolean update
`rule30(p,q,r) = p XOR (q OR r)` and a left-inverse operation
`inverse(a,q,r) = a XOR (q OR r)`. The theorem
`jen_1990_left_bijective` asserts:

$$\operatorname{inverse}(\operatorname{rule30}(p,q,r),q,r)=p.$$

The proof enumerates the Boolean cases. It establishes exact recovery of the
left input when the output and the other two inputs are known. A companion
theorem, `rule30_anf_equiv`, checks equivalence with the implemented Boolean
algebraic-normal-form expression.

This is stronger than agreement on a few plotted trajectories but narrower
than a theorem about all long-term Rule 30 behavior. It does not establish
center-column aperiodicity, equidistribution or computational irreducibility,
and it does not prove that Rule 30 generates the pigment mechanism of
Conus textile. The shell example illustrates how correct local mathematics
can coexist with poor specimen resemblance.

## Example 3: symmetric cellular rules in Ruliobiology

`Ruliobiology.lean` defines five colors, local three-cell neighborhoods and a
genome assigning outputs to reflection-equivalent neighborhoods. Finite
enumeration establishes 125 neighborhood triples and 75 reflection orbits.
The declaration `ruleOf_symmetric` states that the rule encoded by any genome
is invariant to swapping its left and right inputs. Its proof uses the
symmetry of the canonical representative.

These statements expose a useful formal design contract: symmetry is enforced
by the encoding, rather than inferred from a visually symmetric animation.
The comments describe correspondence with the Python orbit indexing, but
that description is not itself a machine-checked equivalence between the
Lean and Python programs. Nor does reflection symmetry establish regeneration,
developmental competence or biological validity.

## What the knowledge graph records

Formal evidence is linked to model claims, rather than being an unrelated
collection of proof files. In the inspected venation graph, mathematical-law
nodes record `leanDeclaration`, `leanTheorem` and `leanVerified` properties.
For example, the first law links `MathOfBiology.ObeysMurrayLaw` to
`MathOfBiology.murray_1926_tree_conservation`; the second links the neighborhood
test to `MathOfBiology.runions_2005_rng_lune_iff`. Assessment records reference
these law nodes, making the connection between a criterion and a formal
declaration queryable.

The stored `leanVerified: true` value is a provenance assertion, not a compiler
invocation performed by the graph reader. A signed nanopublication can preserve
who asserted that verification and which evidence it cited. Its signature
cannot substitute for a reproducible Lean build or establish that the theorem
formalizes the intended biological claim.

## Distinguishing proof strength from proof-file counts

The corpus contains formalizations of different scope. The Murray induction
and Boolean inverse examples should not be conflated with expansion modules
whose biologically named comments accompany elementary integer identities.
Likewise, the Raup source includes both a definitional recurrence proved by
reflexivity and a conditional natural-number division identity for recovering
the translation parameter. Neither alone certifies continuous shell geometry
or a specimen fit.

An informative proof report should record the exact declaration, domain and
assumptions; proof dependencies and any admitted axioms; Lean version and source
hash; build command, result and retained log; and the mapping to the evaluated
code checkpoint. It should distinguish source-inspected proofs, repository-
reported kernel checks and independently repeated checks. Absence of a textual
`sorry` is not by itself a complete verification result.

Accordingly, this paper treats formal correctness, implementation fidelity
and empirical image agreement as complementary evidence. A theorem can
establish an invariant under stated assumptions; code inspection and execution
connect the invariant to an implementation; specimen measurements address
whether that implementation adequately describes the biological form.

Sources: `morphoeval/lean/MathOfBiology.lean`,
`morphoeval/lean/Ruliobiology.lean`, and the venation audit graph at the methods
revision. The two shared Lean source files are included in the evidence archive.
