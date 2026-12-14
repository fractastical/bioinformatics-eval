# Arbor and BindsNET maintainer reassessments

These reviews distinguish the original paper from later software resources.
They concern workspace evaluations, not a new published Zenodo edition.

- `*-evidence.json`: fetched source files, pinned repository commits, and archive metadata.
- `*-checked-before.json`: complete original database record, saved before replacement.
- `*-checked-final.json`: final Opus editorial reassessment and locally computed weighted total.
- `*-checked-reply-draft.md`: final proposed maintainer reply; not posted.
- Other `*-review.json` files: intermediate model output retained for audit, **not the final assessment**.

Method: static source/documentation inspection, initial Sonnet scoring, Opus review,
then a final Opus editorial correction prompted by independently identified
unsupported deductions. No simulations, container builds, or upstream CI runs were
performed. Scores are provisional rubric judgments, not probabilities or an
independent reproduction certificate. Different evidence scope prevents interpreting
the score differences as a controlled experiment.

The targeted scripts only address the two evaluations. They preserve the old rows,
check concurrent updates, and do not publish GitHub replies or Zenodo records.
Run the initial review and then its editorial correction:

```sh
pnpm --filter @workspace/scripts exec tsx src/neuroMaintainerReview.ts --apply
pnpm --filter @workspace/scripts exec tsx src/neuroFinalizeMaintainerReview.ts --apply
```

Do not regenerate or publish an existing report edition from the changed workspace
scores while representing them as the original corpus. A report update needs a
separately reviewed, approved new edition and a clear methods/scope explanation.
