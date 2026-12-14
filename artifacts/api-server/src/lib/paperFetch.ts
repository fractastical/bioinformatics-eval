// Shared paper-text fetching used by both the bio and neuro evaluation routes.
// Handles PMC E-utilities (bypasses browser checks), SSRF-safe URL fetch, capped
// streaming download, and PDF text extraction. Throws on unrecoverable failures so
// the caller can mark the evaluation "error" rather than scoring placeholder text.

import { extractPdfText, looksLikePdf, safeFetch } from "@workspace/eval-core";

const MAX_REMOTE_PDF_BYTES = 30 * 1024 * 1024; // 30MB

const USER_AGENT = "PaperEval/1.0 (research provenance evaluator)";

// Read a response body into a Uint8Array, aborting if it exceeds `cap` bytes.
async function readCappedBytes(res: Response, cap: number, label: string): Promise<Uint8Array> {
  const declared = res.headers.get("content-length");
  if (declared && Number(declared) > cap) throw new Error(`${label} is too large to process.`);

  const reader = res.body?.getReader();
  if (!reader) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > cap) throw new Error(`${label} is too large to process.`);
    return new Uint8Array(ab);
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > cap) {
        await reader.cancel().catch(() => {});
        throw new Error(`${label} is too large to process.`);
      }
      chunks.push(value);
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

// Extract PMC ID from a PMC article URL, e.g. /pmc/articles/PMC3530905/
function extractPmcId(url: string): string | null {
  const m = url.match(/pmc\/articles\/PMC(\d+)/i);
  return m ? m[1] : null;
}

// Fetch text for a PMC article via NCBI E-utilities (bypasses browser checks / reCAPTCHA).
// Strategy: fetch PMC XML (full text for open-access papers); if the body is thin
// (publisher restricts full text), also pull the PubMed abstract via the PMID.
async function fetchPmcText(pmcId: string): Promise<string> {
  const headers = { "User-Agent": USER_AGENT };

  const pmcRes = await fetch(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=${pmcId}&retmode=xml`,
    { headers }
  );
  if (!pmcRes.ok) throw new Error(`PMC efetch HTTP ${pmcRes.status}`);
  const xml = await pmcRes.text();

  const pmcText = xml
    .replace(/<[^>]+>/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  let enriched = pmcText;
  if (pmcText.length < 5000) {
    const pmidMatch =
      xml.match(/<article-id[^>]+pub-id-type="pmid"[^>]*>(\d+)<\/article-id>/i) ??
      xml.match(/pub-id-type="pmid"[^>]*>(\d+)</i);
    if (pmidMatch) {
      const pmid = pmidMatch[1];
      try {
        const absRes = await fetch(
          `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${pmid}&rettype=abstract&retmode=text`,
          { headers }
        );
        if (absRes.ok) {
          const absText = (await absRes.text()).trim();
          enriched = `${pmcText}\n\n--- PubMed Abstract ---\n${absText}`;
        }
      } catch {
        // abstract fetch failed — use metadata-only text
      }
    }
  }

  return enriched.slice(0, 50000);
}

// Fetch and clean paper text from a URL. Throws on unrecoverable failures.
export async function fetchPaperText(url: string): Promise<string> {
  const pmcId = extractPmcId(url);
  if (pmcId) return await fetchPmcText(pmcId);

  const res = await safeFetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`Could not fetch paper (HTTP ${res.status})`);

  const finalUrl = new URL(res.url || url);
  const contentType = res.headers.get("content-type") ?? "";
  const isPdf =
    contentType.includes("application/pdf") || finalUrl.pathname.toLowerCase().endsWith(".pdf");

  if (isPdf) {
    const bytes = await readCappedBytes(res, MAX_REMOTE_PDF_BYTES, "Linked PDF");
    if (!looksLikePdf(bytes)) throw new Error("Linked file is not a valid PDF.");
    const { text } = await extractPdfText(bytes);
    if (text.length < 200) {
      throw new Error(
        "Could not extract readable text from the linked PDF (it may be scanned images without OCR).",
      );
    }
    return text.slice(0, 50000);
  }

  const bytes = await readCappedBytes(res, MAX_REMOTE_PDF_BYTES, "Linked page");
  const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const text = html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (text.length < 50) throw new Error("Fetched page contained no readable text.");
  return text.slice(0, 50000);
}
