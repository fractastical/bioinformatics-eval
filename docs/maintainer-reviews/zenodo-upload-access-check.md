# NeuroEval upload access check — 2026-10-26

## Final publication — 2026-10-26

Following explicit owner approval, the existing production draft was published:
https://doi.org/10.5281/zenodo.23656098 (edition 1.0.2, rubric 1.0.1).
Both uploaded files were downloaded again and matched the SHA-256 values below.
The strict Opus gate returned `pass`, zero high, zero medium and two low issues
(optional affiliation and shared repository naming). Draft metadata and files
were unchanged between validation and publication.
The deposition subsequently reported `state: done`, `submitted: true`.
The unauthenticated public records endpoint returned HTTP 200 with version 1.0.2
and both files. The draft-stage status and approval requirement below are
historical, not the current publication status.

The initial access check was blocked. Subsequent research identified Zenodo's
documented requirement for identifiable automated clients. With a descriptive
User-Agent, public and authenticated requests succeeded, and edition 1.0.2 was
uploaded as an unpublished draft. The initial evidence below is retained for
diagnostic context, not as the current release status.

## Resolution and verified draft

- Draft: https://zenodo.org/deposit/23656098
- Concept DOI: 10.5281/zenodo.20622878
- Edition: 1.0.2; rubric: 1.0.1; state: unsubmitted; submitted: false.
- Before creation, the authenticated listing contained nine deposits, no
  NeuroEval draft, and no published 1.0.2. The latest-record endpoint returned
  edition 1.0.1, record 20787777. A single new version was created from it.
- Opus draft gate: **pass**, zero high, zero medium, two low issues:
  shared repository name may confuse readers; historical rubric 0.2.0 reference
  may confuse readers despite the explicit current edition/rubric distinction.
- All 32 result-table rows were compared with the downloaded published 1.0.1
  PDF. Only BindsNET (57.4 to 79.1 weighted overall) and Arbor (48.1 to 72.2)
  changed. All nine displayed score columns for the other 30 entries matched.
- Regenerated PDF title and results pages were visually inspected. The report
  distinguishes current software evidence from historical evidence and execution.
- Both uploaded files were downloaded with authentication and compared
  byte-for-byte with the local originals; both matched.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| NeuroEval-Reproducibility-Report.pdf | 244349 | 89a691d128e101aec5ae2c457b25f147070cbd3d92eeb61d6ba917682e245159 |
| neuroeval-source.zip | 15643482 | 8a576c3376be1ac3eb754f814f9546d4a23b525b62acc91108f368a43fd8c10e |

The source archive matches the report generator, final editorial script,
corrected review evidence, and Zenodo client used for this release.
No publication action was taken. Explicit approval of this verified draft is
still required before publication.

## Research and causal limits

Zenodo's September 15, 2026 announcement explicitly recommends identifiable
User-Agents and warns that high-volume generic clients may be blocked:
https://blog.zenodo.org/2026/09/15/2026-09-15-stability-and-performance-updates/

Its blocking FAQ describes network/IP restrictions and their remedy:
https://support.zenodo.org/help/en-gb/13-policies/29-why-is-my-ip-address-blocked

API documentation distinguishes JSON authorization errors and HTTP 429 rate
limits from the HTML restriction response seen here:
https://developers.zenodo.org/

The previous client omitted application identification. Requests using an honest
application User-Agent and JSON Accept header returned 200 on both the public
record and authenticated deposition endpoints. The production credential was
accepted. This supports automated-traffic filtering as the actionable cause;
the precise server-side rule was not disclosed. No proxy rotation, browser
impersonation, or token-in-URL workaround was used.

## Sanitized HTTP evidence

Production requests used the existing production credential in an Authorization
header; no credential was printed or saved.

| Request | Authentication | Status |
| --- | --- | --- |
| GET https://zenodo.org/api/records/20787777 | Production bearer credential | 403 |
| GET https://zenodo.org/api/deposit/depositions?size=100&page=1&all_versions=true | Production bearer credential | 403 |
| GET https://zenodo.org/ | None | 403 |
| GET https://zenodo.org/api/records/20787777 | None | 403 |

The authenticated responses were HTML headed “403 Forbidden” with the text:
“Access to this resource has been restricted due to unusual traffic from your network.”

Deposition-list response reference: `b63fadfd6c3056135b319df4df67ec8a`.
Response timestamp: `2026-10-26T05:03:36+01:00`.
Record response reference: `09c898dc59561cf6ce922e25183accad`.

This demonstrates an access restriction reported by Zenodo, not a verified cause
or specific IP-block diagnosis. Token validity and deposition permissions could
not be established. There were no mutation retries.

## Initial preserved preparation (before resolution)

The existing 49-page PDF in
`generated-artifacts/NeuroEval-Reproducibility-Report.pdf` was preserved.
Its title page was visually inspected: edition 1.0.2 and rubric 1.0.1 are
distinct. Extracted corpus-section text explicitly states Arbor 48 to 72,
BindsNET 57 to 79, unchanged other scores, current commit-pinned evidence,
and no independent simulation, container-build, or CI execution.

This is not a fresh verification of live corpus scores or uploaded file bytes.
No source archive was regenerated, no Opus draft gate was run, and no draft URL
was recovered. Published 1.0.2 status remains unknown.

## Initial recovery advice (superseded by successful upload above)

Use Zenodo's support link with the response reference above:
https://zenodo.org/support?ref=b63fadfd6c3056135b319df4df67ec8a&category=problem-report

After access is restored, first inspect the latest concept version and all
existing drafts under concept DOI 10.5281/zenodo.20622878. Stop if 1.0.2 is
already published. Otherwise verify preserved scores, regenerate the report and
matching archive, run the Opus draft gate, recover the existing draft (or create
one new version only if none exists), and verify uploaded bytes and metadata.
Publication still requires explicit user confirmation of the verified draft.
