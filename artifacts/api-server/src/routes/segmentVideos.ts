import { Router, type IRouter } from "express";
import {
  SearchSegmentVideosQueryParams,
  SearchSegmentVideosResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

interface YouTubeSearchItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    description?: string;
    thumbnails?: Record<string, { url?: string } | undefined>;
  };
}

const CACHE_TTL_MS = 1000 * 60 * 60; // 1 hour
const cache = new Map<string, { at: number; value: unknown }>();

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

router.get("/segment-videos", async (req, res): Promise<void> => {
  const parsed = SearchSegmentVideosQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (typeof apiKey !== "string" || apiKey.length === 0) {
    req.log.warn("YOUTUBE_API_KEY is not configured");
    res.status(503).json({ error: "Video search is not configured" });
    return;
  }

  const q = parsed.data.q.trim();
  const max = parsed.data.max ?? 3;
  const cacheKey = `${max}:${q.toLowerCase()}`;

  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    res.json(hit.value);
    return;
  }

  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.searchParams.set("part", "snippet");
  url.searchParams.set("type", "video");
  url.searchParams.set("maxResults", String(max));
  url.searchParams.set("q", q);
  url.searchParams.set("safeSearch", "moderate");
  url.searchParams.set("relevanceLanguage", "en");
  url.searchParams.set("key", apiKey);

  let upstream: Response;
  try {
    upstream = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch (err) {
    req.log.error({ err }, "YouTube search request failed");
    res.status(502).json({ error: "Video search request failed" });
    return;
  }

  if (!upstream.ok) {
    const body = await upstream.text().catch(() => "");
    req.log.error(
      { status: upstream.status, body: body.slice(0, 500) },
      "YouTube search returned an error",
    );
    res.status(502).json({ error: "Video search upstream error" });
    return;
  }

  const data = (await upstream.json().catch(() => null)) as {
    items?: YouTubeSearchItem[];
  } | null;

  const videos = (data?.items ?? [])
    .map((item) => {
      const videoId = item.id?.videoId;
      if (typeof videoId !== "string" || videoId.length === 0) return null;
      const snippet = item.snippet ?? {};
      const thumbs = snippet.thumbnails ?? {};
      const thumbnailUrl =
        thumbs.medium?.url ?? thumbs.high?.url ?? thumbs.default?.url ?? null;
      return {
        videoId,
        title: decodeEntities(snippet.title ?? "Untitled"),
        channelTitle: snippet.channelTitle
          ? decodeEntities(snippet.channelTitle)
          : null,
        description: snippet.description
          ? decodeEntities(snippet.description)
          : null,
        thumbnailUrl,
        url: `https://www.youtube.com/watch?v=${videoId}`,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const payload = SearchSegmentVideosResponse.parse({ query: q, videos });
  cache.set(cacheKey, { at: Date.now(), value: payload });
  res.json(payload);
});

export default router;
