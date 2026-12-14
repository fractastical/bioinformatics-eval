import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  ZenodoClient,
  validateForPublish,
  passesPublishGate,
  reviewMerit,
  type ZenodoDeposition,
} from "@workspace/zenodo";
import { extractPdfText, looksLikePdf } from "@workspace/eval-core";

const router = Router();

// Upper bound on the PDF we'll fetch + extract for the merit review, to avoid
// memory/latency spikes from an unexpectedly huge attachment.
const MAX_REVIEW_PDF_BYTES = 25 * 1024 * 1024;

// The publishing platform surfaces BOTH Zenodo worlds: the PRODUCTION account
// (where the real records live) and the SANDBOX account (staging/test records).
// These are separate token/host/id spaces — a deposition is only addressable by
// (environment, id), so by-id routes take an `env` query param (default prod).
type PaperEnv = "production" | "sandbox";

// Parse the ?env query param STRICTLY: absent defaults to production, but an
// invalid value is rejected (400) rather than silently falling back. Silent
// fallback is dangerous because sandbox/production ids can collide — a malformed
// env on the irreversible publish route could target the wrong world's record.
// Returns the env, or null after sending a 400 (caller must `return`).
function requireEnv(req: Request, res: Response): PaperEnv | null {
  const raw = req.query.env;
  if (raw === undefined) return "production";
  if (raw === "production" || raw === "sandbox") return raw;
  res
    .status(400)
    .json({ error: "Invalid env (must be 'production' or 'sandbox')." });
  return null;
}

// Build a Zenodo client for the requested world. Production uses
// ZENODO_TOKEN_PRODUCTION; sandbox uses ZENODO_TOKEN_SANDBOX. Both are read
// explicitly with no fallback so a misconfiguration can't silently hit the
// wrong account.
function getClient(env: PaperEnv): ZenodoClient {
  const token =
    env === "sandbox"
      ? process.env.ZENODO_TOKEN_SANDBOX
      : process.env.ZENODO_TOKEN_PRODUCTION;
  if (!token) {
    throw new Error(
      env === "sandbox"
        ? "Zenodo sandbox is not configured (missing ZENODO_TOKEN_SANDBOX)."
        : "Zenodo is not configured (missing ZENODO_TOKEN_PRODUCTION).",
    );
  }
  return new ZenodoClient({ token, sandbox: env === "sandbox" });
}

function serialize(d: ZenodoDeposition) {
  return d; // already a plain JSON-friendly shape
}

const idParam = z.coerce.number().int().positive();

// GET /api/papers — list every deposition (drafts + published) from BOTH the
// production and sandbox accounts, each tagged with its environment. Production
// is required; sandbox is best-effort (skipped if unconfigured, and a sandbox
// fetch failure never sinks the whole list).
router.get("/", async (req: Request, res: Response) => {
  let production: ZenodoDeposition[];
  try {
    production = await getClient("production").listDepositions();
  } catch (err) {
    req.log.error({ err }, "Failed to list production Zenodo papers");
    res
      .status(500)
      .json({ error: "Could not reach Zenodo or it is not configured." });
    return;
  }

  let sandbox: ZenodoDeposition[] = [];
  if (process.env.ZENODO_TOKEN_SANDBOX) {
    try {
      sandbox = await getClient("sandbox").listDepositions();
    } catch (err) {
      req.log.warn(
        { err },
        "Failed to list sandbox Zenodo papers; returning production only",
      );
    }
  }

  res.json([...production, ...sandbox].map(serialize));
});

// GET /api/papers/:id — single deposition with full metadata + files
router.get("/:id", async (req: Request, res: Response) => {
  const parsed = idParam.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid paper id" });
    return;
  }
  const env = requireEnv(req, res);
  if (env === null) return;
  try {
    const client = getClient(env);
    const paper = await client.getDeposition(parsed.data);
    res.json(serialize(paper));
  } catch (err) {
    req.log.error(
      { err, id: parsed.data, env },
      "Failed to fetch Zenodo paper",
    );
    res.status(404).json({ error: "Paper not found" });
  }
});

// GET /api/papers/:id/files/:filename — stream a deposition file (binary).
// Handled outside Orval like the upload endpoint (generated File/Blob types are broken).
router.get("/:id/files/:filename", async (req: Request, res: Response) => {
  const parsed = idParam.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid paper id" });
    return;
  }
  const filename = String((req.params as Record<string, string>).filename);
  const env = requireEnv(req, res);
  if (env === null) return;
  try {
    const client = getClient(env);
    const upstream = await client.fetchFileResponse(parsed.data, filename);
    const isPdf = filename.toLowerCase().endsWith(".pdf");
    const upstreamType = upstream.headers.get("content-type");
    res.setHeader(
      "Content-Type",
      isPdf
        ? "application/pdf"
        : (upstreamType ?? "application/octet-stream"),
    );
    const len = upstream.headers.get("content-length");
    if (len) res.setHeader("Content-Length", len);
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${filename.replace(/[\r\n"]/g, "")}"`,
    );
    if (!upstream.body) {
      res.status(502).json({ error: "Empty upstream response" });
      return;
    }
    // Stream the upstream body straight through without buffering it in memory.
    const { Readable } = await import("node:stream");
    const nodeStream = Readable.fromWeb(
      upstream.body as Parameters<typeof Readable.fromWeb>[0],
    );
    nodeStream.on("error", (streamErr) => {
      req.log.error(
        { err: streamErr, id: parsed.data, filename },
        "Error while streaming Zenodo file",
      );
      if (!res.headersSent) res.status(502).end();
      else res.destroy(streamErr);
    });
    nodeStream.pipe(res);
  } catch (err) {
    req.log.error(
      { err, id: parsed.data, filename },
      "Failed to fetch Zenodo file",
    );
    res.status(404).json({ error: "File not found" });
  }
});

// POST /api/papers/:id/validate — run the Opus publish-readiness gate (no side effects)
router.post("/:id/validate", async (req: Request, res: Response) => {
  const parsed = idParam.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid paper id" });
    return;
  }
  const env = requireEnv(req, res);
  if (env === null) return;
  try {
    const client = getClient(env);
    const raw = await client.getRawDeposition(parsed.data);
    const metadata = raw.metadata ?? {};
    const verdict = await validateForPublish(metadata);
    res.json(verdict);
  } catch (err) {
    req.log.error(
      { err, id: parsed.data, env },
      "Failed to validate Zenodo paper",
    );
    res.status(404).json({ error: "Paper not found" });
  }
});

// POST /api/papers/:id/review — internal Opus scientific-merit review (no side effects).
// Fetches the paper's PDF, extracts its text, and runs the merit checklist.
router.post("/:id/review", async (req: Request, res: Response) => {
  const parsed = idParam.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid paper id" });
    return;
  }
  const env = requireEnv(req, res);
  if (env === null) return;

  // Build the client inside a guard — a missing token for the requested world is
  // a server config error (503), not a "paper not found".
  let client: ReturnType<typeof getClient>;
  try {
    client = getClient(env);
  } catch (err) {
    req.log.error({ err, env }, "Zenodo not configured for review");
    res
      .status(503)
      .json({ error: "Zenodo is not configured for this environment." });
    return;
  }

  // Resolve the deposition first — a failure here means the paper is missing (404).
  let deposition: ZenodoDeposition;
  try {
    deposition = await client.getDeposition(parsed.data);
  } catch (err) {
    req.log.error({ err, id: parsed.data, env }, "Paper not found for review");
    res.status(404).json({ error: "Paper not found" });
    return;
  }

  const pdf = deposition.files.find((f) =>
    f.filename.toLowerCase().endsWith(".pdf"),
  );
  if (!pdf) {
    res.status(422).json({ error: "This paper has no PDF to review." });
    return;
  }
  // Guard against fetching/extracting an unreasonably large PDF (memory/latency).
  if (pdf.filesize && pdf.filesize > MAX_REVIEW_PDF_BYTES) {
    res.status(422).json({
      error: `This PDF is too large to review (limit ${MAX_REVIEW_PDF_BYTES / (1024 * 1024)}MB).`,
    });
    return;
  }

  // Everything below depends on upstream Zenodo / Opus — those are 502, not 404.
  try {
    const bytes = await client.fetchFile(parsed.data, pdf.filename);
    const buf = new Uint8Array(bytes);
    if (!looksLikePdf(buf)) {
      res
        .status(422)
        .json({ error: "The attached file is not a readable PDF." });
      return;
    }

    const { text } = await extractPdfText(buf);
    if (text.trim().length < 200) {
      res.status(422).json({
        error:
          "Could not extract enough text from this paper to review (it may be a scanned image).",
      });
      return;
    }

    const review = await reviewMerit(text, deposition.title);
    res.json(review);
  } catch (err) {
    req.log.error({ err, id: parsed.data }, "Failed to review Zenodo paper");
    res
      .status(502)
      .json({ error: "Could not review this paper (upstream fetch or model failure)." });
  }
});

const publishBody = z.object({ confirm: z.boolean() });

// POST /api/papers/:id/publish — IRREVERSIBLE publish behind a strict Opus gate.
router.post("/:id/publish", async (req: Request, res: Response) => {
  const idParsed = idParam.safeParse(req.params.id);
  if (!idParsed.success) {
    res.status(400).json({ error: "Invalid paper id" });
    return;
  }
  const bodyParsed = publishBody.safeParse(req.body);
  if (!bodyParsed.success || bodyParsed.data.confirm !== true) {
    res
      .status(400)
      .json({ error: "Publishing requires explicit confirmation (confirm: true)." });
    return;
  }

  const env = requireEnv(req, res);
  if (env === null) return;
  try {
    const client = getClient(env);
    const raw = await client.getRawDeposition(idParsed.data);

    if (raw.submitted || raw.state === "done") {
      res.status(400).json({ error: "This paper is already published." });
      return;
    }

    const metadata = raw.metadata ?? {};
    const verdict = await validateForPublish(metadata);

    // Strict gate: only an Opus `pass` with zero high-severity issues may publish.
    if (!passesPublishGate(verdict)) {
      res.status(422).json({ published: false, doi: null, recordUrl: null, verdict });
      return;
    }

    const { doi, recordUrl } = await client.publish(idParsed.data);
    res.json({ published: true, doi, recordUrl, verdict });
  } catch (err) {
    req.log.error(
      { err, id: idParsed.data, env },
      "Failed to publish Zenodo paper",
    );
    res.status(500).json({ error: "Publish failed. The draft was not published." });
  }
});

export default router;
