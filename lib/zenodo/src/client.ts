import type {
  ZenodoDeposition,
  ZenodoEnvironment,
  ZenodoMetadata,
} from "./types";

export interface ZenodoClientConfig {
  token: string;
  /** When true, target sandbox.zenodo.org instead of zenodo.org. */
  sandbox?: boolean;
}

/**
 * Minimal Zenodo deposit-API client.
 *
 * Production and sandbox are separate token/host worlds — the caller selects
 * which via `sandbox`. Publishing is irreversible and is deliberately a single
 * explicit method; callers must gate it behind the Opus validator + human
 * confirmation (see `validateForPublish`).
 */
export class ZenodoClient {
  private readonly base: string;
  private readonly token: string;
  private readonly env: ZenodoEnvironment;

  constructor(config: ZenodoClientConfig) {
    if (!config.token) throw new Error("ZenodoClient requires a token.");
    this.token = config.token;
    this.env = config.sandbox ? "sandbox" : "production";
    this.base = config.sandbox
      ? "https://sandbox.zenodo.org"
      : "https://zenodo.org";
  }

  get baseUrl(): string {
    return this.base;
  }

  /** Which Zenodo world this client targets. Stamped onto every deposition. */
  get environment(): ZenodoEnvironment {
    return this.env;
  }

  private async req(path: string, init: RequestInit = {}): Promise<any> {
    const url = path.startsWith("http") ? path : `${this.base}${path}`;
    const resp = await fetch(url, {
      ...init,
      headers: {
        "User-Agent": "NeuroEval-BioEval/1.0 (+https://github.com/fractastical/bioinformatics-eval)",
        Authorization: `Bearer ${this.token}`,
        ...(init.headers ?? {}),
      },
    });
    const body = await resp.text();
    if (!resp.ok) {
      throw new Error(`Zenodo ${resp.status} ${resp.statusText}: ${body}`);
    }
    return body ? JSON.parse(body) : {};
  }

  /**
   * List all depositions on the account (drafts + published), newest first.
   * Requests every version of every record (`all_versions=true`) and paginates
   * to the end so larger accounts aren't silently truncated by the page size.
   */
  async listDepositions(pageSize = 100): Promise<ZenodoDeposition[]> {
    const all: ZenodoDeposition[] = [];
    // Hard cap on pages as a safety valve against an unexpected non-terminating
    // response (e.g. an API that ignores paging).
    const MAX_PAGES = 50;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const raw = await this.req(
        `/api/deposit/depositions?size=${pageSize}&page=${page}&sort=mostrecent&all_versions=true`,
      );
      if (!Array.isArray(raw) || raw.length === 0) break;
      for (const d of raw) all.push(this.normalize(d));
      if (raw.length < pageSize) break;
    }
    return all;
  }

  /** Get a single deposition by id. */
  async getDeposition(id: number): Promise<ZenodoDeposition> {
    const raw = await this.req(`/api/deposit/depositions/${id}`);
    return this.normalize(raw);
  }

  /** Get the raw deposition record (used to read metadata for the publish gate). */
  async getRawDeposition(id: number): Promise<any> {
    return this.req(`/api/deposit/depositions/${id}`);
  }

  /**
   * Open an authenticated download of a deposition file and return the raw
   * upstream `Response`. Draft files are not public, so this resolves the
   * authenticated download link from the deposition record first. Callers can
   * stream `response.body` straight through to a client to avoid buffering the
   * whole file in memory.
   */
  async fetchFileResponse(id: number, filename: string): Promise<Response> {
    const raw = await this.req(`/api/deposit/depositions/${id}`);
    const files: any[] = raw.files ?? [];
    const match = files.find(
      (f) => f.filename === filename || f.key === filename,
    );
    if (!match) {
      throw new Error(`File not found on deposition ${id}: ${filename}`);
    }
    // Candidate download URLs, tried in order. The deposit-API `links` point at
    // the draft bucket, which 404s once a record is published; the public
    // records content endpoint is the reliable path for published records, so we
    // fall back to it. We de-dupe and skip empties.
    const candidates = [
      match.links?.download,
      match.links?.self,
      match.links?.content,
      `${this.base}/api/records/${id}/files/${encodeURIComponent(filename)}/content`,
    ].filter((u, i, arr): u is string => !!u && arr.indexOf(u) === i);

    let lastStatus = 0;
    for (const link of candidates) {
      const resp = await fetch(link, {
        headers: {
          "User-Agent": "NeuroEval-BioEval/1.0 (+https://github.com/fractastical/bioinformatics-eval)",
          Authorization: `Bearer ${this.token}`,
        },
      });
      if (resp.ok) return resp;
      lastStatus = resp.status;
    }
    throw new Error(`Zenodo file download ${lastStatus} for ${filename}`);
  }

  /**
   * Download a deposition file's bytes into a Buffer. Prefer
   * `fetchFileResponse` when you can stream; this is for callers that need the
   * full bytes in memory.
   */
  async fetchFile(id: number, filename: string): Promise<Buffer> {
    const resp = await this.fetchFileResponse(id, filename);
    const ab = await resp.arrayBuffer();
    return Buffer.from(ab);
  }

  /** Create an empty draft deposition. Returns its id and bucket URL. */
  async createDraft(): Promise<{ id: number; bucketUrl: string }> {
    const draft = await this.req(`/api/deposit/depositions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    return { id: draft.id, bucketUrl: draft.links.bucket };
  }

  /**
   * Resolve the latest deposition id under a record's concept. Given any
   * record/deposition id in a concept, follows the published record's `latest`
   * link so a new version chains onto the newest version, not an older one.
   * Falls back to the seed id if the record or link is unavailable.
   */
  async resolveLatestDeposition(seedRecordId: number): Promise<number> {
    // Fail closed: a network/authentication error must not silently select an
    // old seed record as the parent of an irreversible new-version release.
    const rec = await this.req(`/api/records/${seedRecordId}`);
    const latestUrl: string | undefined = rec.links?.latest;
    if (!latestUrl) return seedRecordId;
    const latest = await this.req(latestUrl);
    return typeof latest.id === "number" ? latest.id : seedRecordId;
  }

  /**
   * Create a new DRAFT version under an existing record's concept so it shares
   * the concept DOI and groups under one Zenodo entry. A new version inherits
   * the previous version's files; those are deleted so the new file set is
   * exactly what the caller uploads. Returns the new draft's id + bucket URL.
   * Bump `metadata.version` before publishing — Zenodo rejects a reused version
   * string within a concept.
   */
  async newVersionDraft(
    parentDepId: number,
  ): Promise<{ id: number; bucketUrl: string }> {
    const res = await this.req(
      `/api/deposit/depositions/${parentDepId}/actions/newversion`,
      { method: "POST" },
    );
    const latestDraftUrl: string | undefined = res.links?.latest_draft;
    if (!latestDraftUrl) {
      throw new Error(
        "Zenodo newversion did not return a latest_draft link — cannot continue.",
      );
    }
    const draft = await this.req(latestDraftUrl);
    const id: number = draft.id;
    const bucketUrl: string | undefined = draft.links?.bucket;
    if (!bucketUrl) {
      throw new Error("New-version draft is missing a bucket URL.");
    }
    const inherited: Array<{ id?: string }> = draft.files || [];
    for (const f of inherited) {
      if (!f.id) continue;
      await this.req(`/api/deposit/depositions/${id}/files/${f.id}`, {
        method: "DELETE",
      });
    }
    return { id, bucketUrl };
  }

  /** Upload a file into a deposition's bucket (octet-stream only). */
  async uploadFile(
    bucketUrl: string,
    filename: string,
    body: Buffer,
  ): Promise<void> {
    await this.req(`${bucketUrl}/${encodeURIComponent(filename)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: body as unknown as Uint8Array,
    });
  }

  /** Set/replace a deposition's metadata. */
  async updateMetadata(id: number, metadata: ZenodoMetadata): Promise<any> {
    return this.req(`/api/deposit/depositions/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ metadata }),
    });
  }

  /** Publish a draft. IRREVERSIBLE — gate this behind the Opus validator. */
  async publish(
    id: number,
  ): Promise<{ doi: string; recordUrl: string | null }> {
    const published = await this.req(
      `/api/deposit/depositions/${id}/actions/publish`,
      { method: "POST" },
    );
    return {
      doi: published.doi,
      recordUrl:
        published.links?.record_html ?? published.links?.html ?? null,
    };
  }

  private normalize(d: any): ZenodoDeposition {
    const m = d.metadata ?? {};
    const files: any[] = d.files ?? [];
    return {
      id: d.id,
      environment: this.env,
      title: m.title ?? d.title ?? "(untitled)",
      description: m.description ?? null,
      state: d.state ?? "unsubmitted",
      submitted: Boolean(d.submitted),
      doi: d.doi ?? m.doi ?? null,
      reservedDoi: m.prereserve_doi?.doi ?? null,
      conceptDoi: d.conceptdoi ?? null,
      conceptRecid: d.conceptrecid != null ? String(d.conceptrecid) : null,
      version: m.version ?? null,
      publicationDate: m.publication_date ?? null,
      uploadType: m.upload_type ?? null,
      license:
        typeof m.license === "string"
          ? m.license
          : (m.license?.id ?? null),
      keywords: Array.isArray(m.keywords) ? m.keywords : [],
      creators: Array.isArray(m.creators)
        ? m.creators.map((c: any) => ({
            name: c.name ?? "",
            affiliation: c.affiliation,
            orcid: c.orcid,
          }))
        : [],
      htmlUrl: d.links?.html ?? null,
      recordUrl: d.links?.record_html ?? null,
      files: files.map((f) => ({
        filename: f.filename ?? f.key ?? "file",
        filesize: f.filesize ?? f.size ?? 0,
        downloadUrl: f.links?.download ?? f.links?.self ?? undefined,
      })),
      createdAt: d.created ?? null,
      modifiedAt: d.modified ?? null,
    };
  }
}
