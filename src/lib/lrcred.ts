/**
 * Client for lrc.red (https://lrc.red), a community lyrics catalog keyed by
 * ISRC. Reads are public:
 *   GET /search.json?q=<query>   -> { hits: [{ isrc, title, artist, album, duration, ... }] }
 *   GET /s/<isrc>.ttml           -> TTML lyrics
 *   GET /s/<isrc>.lrc            -> LRC (or plain) lyrics
 */

export interface LrcredHit {
  isrc: string;
  title?: string;
  artist?: string;
  album?: string;
  year?: number;
  duration?: number;
  cover?: string;
}

export interface LrcredResult {
  found: boolean;
  isrc?: string;
  format?: "ttml" | "lrc" | "plain";
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  coverUrl?: string;
}

const BASE_URL =
  process.env.LRC_RED_BASE_URL?.trim().replace(/\/$/, "") || "https://lrc.red";
const USER_AGENT = "LyricSyncStudio/1.0 (https://github.com/lyrics-studio)";

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function pickBestHit(
  hits: LrcredHit[],
  trackName: string,
  artistName: string,
  duration: number
): LrcredHit | null {
  const wantTitle = normalize(trackName);
  const wantArtist = normalize(artistName.split(",")[0] ?? artistName);

  let best: LrcredHit | null = null;
  let bestScore = -Infinity;

  for (const hit of hits) {
    const title = normalize(hit.title ?? "");
    const artist = normalize(hit.artist ?? "");
    let score = 0;

    if (wantTitle) {
      if (title === wantTitle) score += 5;
      else if (title.includes(wantTitle) || wantTitle.includes(title)) score += 3;
    }
    if (wantArtist) {
      if (artist.includes(wantArtist)) score += 4;
      else if (title.includes(wantArtist)) score += 2;
    }
    if (duration > 0 && hit.duration) {
      const diff = Math.abs(hit.duration - duration);
      if (diff <= 2) score += 4;
      else if (diff <= 5) score += 2;
      else if (diff > 20) score -= 3;
    }

    if (score > bestScore) {
      bestScore = score;
      best = hit;
    }
  }

  return bestScore >= 3 ? best : null;
}

async function fetchText(
  path: string,
  accept: string,
  timeoutMs: number
): Promise<string | null> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "User-Agent": USER_AGENT, Accept: accept },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return null;
  return res.text();
}

export async function fetchLrcredLyrics({
  trackName,
  artistName,
  duration = 0,
  isrc,
  timeoutMs = 8000,
}: {
  trackName: string;
  artistName: string;
  duration?: number;
  isrc?: string;
  timeoutMs?: number;
}): Promise<LrcredResult> {
  let hit: LrcredHit | null = null;
  let targetIsrc = isrc?.trim() ?? "";

  if (!targetIsrc) {
    const query = `${trackName} ${artistName}`.trim();
    if (!query) return { found: false };

    const searchRes = await fetch(
      `${BASE_URL}/search.json?q=${encodeURIComponent(query)}`,
      {
        headers: { "User-Agent": USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (!searchRes.ok) return { found: false };

    const json = (await searchRes.json()) as { hits?: LrcredHit[] };
    const hits = Array.isArray(json.hits) ? json.hits : [];
    hit = pickBestHit(hits, trackName, artistName, duration);
    if (!hit) return { found: false };
    targetIsrc = hit.isrc;
  }

  const common = {
    isrc: targetIsrc,
    trackName: hit?.title,
    artistName: hit?.artist,
    albumName: hit?.album,
    duration: hit?.duration,
    coverUrl: hit?.cover,
  };

  // Prefer TTML with real timings, then timestamped LRC, then plain text.
  const ttml = await fetchText(
    `/s/${targetIsrc}.ttml`,
    "application/ttml+xml",
    timeoutMs
  );
  if (ttml && /<p[^>]*\bbegin=/.test(ttml)) {
    return {
      found: true,
      ...common,
      format: "ttml",
      syncedLyrics: ttml,
      plainLyrics: null,
    };
  }

  const lrc = await fetchText(`/s/${targetIsrc}.lrc`, "text/plain", timeoutMs);
  const lrcText = lrc?.replace(/^\s*\[[a-z]+:.*\]\s*$/gim, "").trim() ?? "";
  if (lrc && /\[\d{1,3}:\d{2}/.test(lrc)) {
    return {
      found: true,
      ...common,
      format: "lrc",
      syncedLyrics: lrc,
      plainLyrics: null,
    };
  }

  const plain = lrcText || "";
  if (!plain) return { found: false };
  return {
    found: true,
    ...common,
    format: "plain",
    syncedLyrics: null,
    plainLyrics: plain,
  };
}
