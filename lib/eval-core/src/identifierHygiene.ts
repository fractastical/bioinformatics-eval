// Identifier hygiene: removes candidates that look like data identifiers but
// are not, before they reach the registry resolvers.
//
// 1. Crossref Funder Registry IDs (10.13039/...) are DOI-shaped but name a
//    funding body, not a deposit. PMC XML carries them in <funding-source>.
//    Left in, they are reported as "unresolved DOIs" and count against
//    resolvability.
// 2. Zenodo GitHub badges (zenodo.org/badge/<n>, zenodo.org/badge/latestdoi/<n>)
//    carry the GitHub REPOSITORY id, not a Zenodo record id. Extractors turn
//    them into a fake 10.5281/zenodo.<n> that never resolves. We drop the fake
//    DOI and, when possible, substitute the real archive DOI found by asking
//    Zenodo for records that are a supplement to the repository.

const FUNDER_PREFIX = /^10\.13039\//i;
const BADGE_RE = /zenodo\.org\/badge\/(?:latestdoi\/)?(\d+)/gi;
const UA = "eval-core identifier hygiene (research provenance evaluator)";

export function isFunderId(id: string): boolean {
  return FUNDER_PREFIX.test(id.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, ""));
}

export function zenodoBadgeIds(text: string): Set<string> {
  const ids = new Set<string>();
  for (const m of text.matchAll(BADGE_RE)) ids.add(m[1]);
  return ids;
}

function isBadgeDoi(id: string, badgeIds: Set<string>): boolean {
  const m = id.match(/^(?:https?:\/\/(?:dx\.)?doi\.org\/)?10\.5281\/zenodo\.(\d+)$/i);
  return !!m && badgeIds.has(m[1]);
}

// Find the Zenodo archive DOI for a GitHub repository via Zenodo's search API.
// Returns the latest version DOI whose related identifiers point at the repo.
export async function zenodoDoiForGithubRepo(repoUrl: string): Promise<string | null> {
  const m = repoUrl.match(/github\.com\/([^/\s]+)\/([^/\s#?]+)/i);
  if (!m) return null;
  const full = `${m[1]}/${m[2].replace(/\.git$/, "")}`.toLowerCase();
  try {
    const res = await fetch(
      `https://zenodo.org/api/records?q=${encodeURIComponent(`"${full}"`)}&size=10&sort=mostrecent`,
      { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15_000) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      hits?: { hits?: Array<{ doi?: string; metadata?: { related_identifiers?: Array<{ identifier?: string }> } }> };
    };
    for (const h of data.hits?.hits ?? []) {
      const linked = (h.metadata?.related_identifiers ?? []).some((r) =>
        (r.identifier ?? "").toLowerCase().includes(`github.com/${full}`),
      );
      if (linked && h.doi) return h.doi;
    }
  } catch {
    /* network failure: fall through */
  }
  return null;
}

// Clean a candidate id list. `text` is the evaluation text plus any repository
// README text the candidates came from; `repoUrl` is the code repository.
export async function cleanIdentifierCandidates(
  ids: string[],
  text: string,
  repoUrl: string | null,
): Promise<{ ids: string[]; dropped: string[] }> {
  const badgeIds = zenodoBadgeIds(text);
  const dropped: string[] = [];
  const kept: string[] = [];
  let hadBadgeDoi = false;
  for (const id of ids) {
    if (isFunderId(id)) { dropped.push(id); continue; }
    if (isBadgeDoi(id, badgeIds)) { dropped.push(id); hadBadgeDoi = true; continue; }
    kept.push(id);
  }
  if ((hadBadgeDoi || badgeIds.size > 0) && repoUrl) {
    const real = await zenodoDoiForGithubRepo(repoUrl);
    if (real && !kept.some((k) => k.toLowerCase().endsWith(real.toLowerCase()))) kept.push(real);
  }
  return { ids: kept, dropped };
}
