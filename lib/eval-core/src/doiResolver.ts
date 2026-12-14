// Shared, domain-agnostic HTTP + DOI resolution helpers used by every registry
// adapter. DOIs are registered through different agencies: journal articles via
// Crossref, data/software deposits (Zenodo, figshare, Dryad) via DataCite — so we
// query BOTH before declaring a DOI unresolvable.

import type { ResolvedAccession } from "./types";

// Allow parentheses inside the match — they are legal DOI characters
// (e.g. 10.1002/(SICI)...). Only stop at characters that never occur in a DOI.
export const DOI_PATTERN = /\b10\.\d{4,9}\/[^\s"'`<>\]]+/g;

export async function fetchWithTimeout(
  url: string,
  timeoutMs = 8000,
  userAgent = "eval-core/1.0 (research provenance evaluator)",
): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": userAgent },
    });
  } finally {
    clearTimeout(id);
  }
}

// Retry on transient rate-limit / unavailable responses so a 429 burst from
// Crossref does not get mis-reported as "DOI not found" (a false defect).
export async function fetchWithRetry(
  url: string,
  retries = 2,
  timeoutMs = 8000,
  userAgent?: string,
): Promise<Response> {
  let last: Response | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetchWithTimeout(url, timeoutMs, userAgent);
    if (res.status !== 429 && res.status !== 503) return res;
    last = res;
    const retryAfter = parseInt(res.headers.get("retry-after") ?? "", 10);
    const waitMs = Number.isFinite(retryAfter) ? retryAfter * 1000 : 600 * Math.pow(2, attempt);
    await new Promise((r) => setTimeout(r, Math.min(waitMs, 4000)));
  }
  return last as Response;
}

// DOIs extracted from source files / markdown often carry trailing markup
// (badge image suffixes, backticks, quotes, markdown link wrappers, trailing
// punctuation, or an UNBALANCED closing paren from a wrapping "(...)"). Strip
// only those so the DOI resolves, while PRESERVING balanced internal parens.
export function cleanDoi(raw: string): string {
  let d = raw.trim().split(/[\s"'`<>]/)[0]; // stop at chars that never appear in a DOI
  d = d.replace(/\].*$/, ""); // drop a markdown "]" and anything after it
  let prev: string;
  do {
    prev = d;
    d = d.replace(/[.,;:]+$/, ""); // trailing punctuation
    d = d.replace(/\.svg$/i, ""); // shields/Zenodo badge image suffix
    if (d.endsWith(")")) {
      const opens = (d.match(/\(/g) ?? []).length;
      const closes = (d.match(/\)/g) ?? []).length;
      if (closes > opens) d = d.slice(0, -1); // strip only an unbalanced wrapper paren
    }
  } while (d !== prev);
  return d;
}

export async function resolveDOI(identifier: string): Promise<Partial<ResolvedAccession>> {
  const doi = identifier.replace(/[.,;)\]]+$/, ""); // strip trailing punctuation
  let crossrefStatus = 0;
  try {
    const crUrl = `https://api.crossref.org/works/${encodeURIComponent(doi)}?mailto=eval-core@replit.app`;
    const crRes = await fetchWithRetry(crUrl);
    crossrefStatus = crRes.status;
    if (crRes.ok) {
      const data = (await crRes.json()) as { message?: { title?: string[]; publisher?: string } };
      const msg = data?.message;
      return {
        resolved: true,
        accessStatus: "public",
        title: msg?.title?.[0] ?? null,
        apiUrl: `https://doi.org/${doi}`,
        problems: [],
      };
    }
  } catch {
    // fall through to DataCite
  }

  try {
    const dcRes = await fetchWithRetry(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`);
    if (dcRes.ok) {
      const dc = (await dcRes.json()) as {
        data?: { attributes?: { titles?: Array<{ title?: string }>; publisher?: string } };
      };
      const attrs = dc?.data?.attributes;
      const publisher = attrs?.publisher ? ` (${attrs.publisher})` : "";
      return {
        resolved: true,
        accessStatus: "public",
        title: attrs?.titles?.[0]?.title ?? null,
        apiUrl: `https://doi.org/${doi}`,
        problems: publisher ? [`Resolved via DataCite${publisher}`] : [],
      };
    }
    if (dcRes.status === 404 && (crossrefStatus === 404 || crossrefStatus === 0)) {
      return { resolved: false, accessStatus: "not_found", problems: [`DOI ${doi} not found in Crossref or DataCite`] };
    }
    if (crossrefStatus === 429 || dcRes.status === 429 || crossrefStatus === 503 || dcRes.status === 503) {
      return { resolved: false, accessStatus: "unknown", problems: ["Verification rate-limited — NOT a paper defect; could not confirm in this run"] };
    }
    return { resolved: false, accessStatus: "unknown", problems: [`DOI lookup inconclusive (Crossref ${crossrefStatus || "err"}, DataCite ${dcRes.status})`] };
  } catch {
    return { resolved: false, accessStatus: "unknown", problems: ["DOI resolution APIs unreachable"] };
  }
}

// Helper to run a heterogeneous set of resolvers in small chunks so we don't
// burst public APIs (Crossref 429s under parallel load → false "not found").
export async function resolveInChunks(
  candidates: AccessionLike[],
  resolveOne: (c: AccessionLike) => Promise<ResolvedAccession>,
  chunk = 3,
): Promise<ResolvedAccession[]> {
  const results: ResolvedAccession[] = [];
  for (let i = 0; i < candidates.length; i += chunk) {
    const slice = candidates.slice(i, i + chunk);
    const settled = await Promise.allSettled(slice.map(resolveOne));
    settled.forEach((r, j) => {
      if (r.status === "fulfilled") {
        results.push(r.value);
      } else {
        results.push({
          identifier: slice[j].identifier,
          repository: slice[j].repository,
          type: slice[j].type,
          resolved: false,
          title: null,
          accessStatus: "unknown",
          organism: null,
          sampleCount: null,
          problems: [`Resolution failed: ${r.reason}`],
          apiUrl: null,
        });
      }
    });
  }
  return results;
}

type AccessionLike = { identifier: string; repository: string; type: string };
