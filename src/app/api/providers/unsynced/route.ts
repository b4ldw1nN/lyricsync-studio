import { connection, NextRequest, NextResponse } from "next/server";
import { Innertube } from "youtubei.js";

const USER_AGENT = "LyricSyncStudio/1.0 (https://github.com/lyrics-studio)";

const GENRE_QUERIES = [
  "Desi Hip Hop",
  "Indian Hip Hop",
  "Punjabi Hip Hop",
  "Haryanvi Hip Hop",
  "Hip Hop",
];

let innertubePromise: Promise<Innertube> | null = null;
function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      retrieve_player: false,
      generate_session_locally: true,
    }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

interface YtmCandidate {
  videoId: string;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  thumbnailUrl?: string;
}

function isAllowedScript(text: string): boolean {
  const disallowedRegex =
    /[\u0400-\u04FF\u0600-\u06FF\u0E00-\u0E7F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\u0370-\u03FF\u0590-\u05FF]/;
  return !disallowedRegex.test(text);
}

function parseDurationString(text?: string): number {
  if (!text) return 0;
  const parts = text.split(":").map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function extractCandidatesFromItems(items: unknown[]): YtmCandidate[] {
  const out: YtmCandidate[] = [];
  for (const raw of items) {
    const obj = raw as {
      id?: string;
      video_id?: string;
      title?: string | { text?: string };
      artists?: Array<{ name?: string }>;
      author?: string | { name?: string };
      long_byline?: { text?: string };
      album?: { name?: string };
      duration?: { seconds?: number; text?: string };
      thumbnail?: { contents?: Array<{ url?: string }> } | Array<{ url?: string }>;
      thumbnails?: Array<{ url?: string }>;
    };

    const videoId = obj.video_id ?? obj.id;
    if (!videoId || typeof videoId !== "string") continue;

    const trackName =
      typeof obj.title === "string"
        ? obj.title
        : obj.title?.text ?? "";
    if (!trackName) continue;

    const artistName =
      obj.artists && obj.artists.length > 0
        ? obj.artists
            .map((a) => a.name)
            .filter(Boolean)
            .join(", ")
        : typeof obj.author === "string"
          ? obj.author
          : obj.author?.name ??
            obj.long_byline?.text?.split("•")[0]?.trim() ??
            "";
    if (!artistName) continue;

    if (!isAllowedScript(`${trackName} ${artistName}`)) continue;

    const thumbList = Array.isArray(obj.thumbnail)
      ? obj.thumbnail
      : obj.thumbnail?.contents ?? obj.thumbnails;

    out.push({
      videoId,
      trackName,
      artistName,
      albumName: obj.album?.name ?? "",
      duration:
        obj.duration?.seconds ?? parseDurationString(obj.duration?.text),
      thumbnailUrl:
        thumbList?.[0]?.url ??
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    });
  }
  return out;
}

async function checkNeedsSync(
  yt: Innertube,
  track: YtmCandidate
): Promise<(YtmCandidate & { id: string; plainLyrics: string; language: string }) | null> {
  try {
    // 1. Check LRCLIB
    const params = new URLSearchParams({
      track_name: track.trackName,
      artist_name: track.artistName,
    });
    if (track.duration > 0) {
      params.set("duration", String(Math.round(track.duration)));
    }
    const lrclibRes = await fetch(
      `https://lrclib.net/api/${track.duration > 0 ? "get" : "search"}?${params.toString()}`,
      {
        headers: { "User-Agent": USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      }
    );

    if (lrclibRes.ok) {
      const data = await lrclibRes.json();
      const entry = Array.isArray(data) ? data[0] : data;
      if (entry?.syncedLyrics) {
        // Already synced on LRCLIB — skip
        return null;
      }
      if (entry?.plainLyrics?.trim() && isAllowedScript(entry.plainLyrics.slice(0, 300))) {
        return {
          ...track,
          id: track.videoId,
          plainLyrics: entry.plainLyrics.trim(),
          language: "YTM • Unsynced",
        };
      }
    }

    // 2. Fallback: pull plain lyrics directly from YouTube Music itself
    const shelf = await yt.music.getLyrics(track.videoId).catch(() => undefined);
    const ytmLyrics = shelf?.description?.toString()?.trim();
    if (ytmLyrics && isAllowedScript(ytmLyrics.slice(0, 300))) {
      return {
        ...track,
        id: track.videoId,
        plainLyrics: ytmLyrics,
        language: "YTM Lyrics",
      };
    }

    return null;
  } catch {
    return null;
  }
}

function extractPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{12,}$/.test(trimmed) && !trimmed.includes("http")) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    return url.searchParams.get("list");
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  await connection();

  const { searchParams } = new URL(request.url);
  const seedVideoId = searchParams.get("videoId")?.trim() ?? "";
  const seedVideoIdsParam = searchParams.get("seedVideoIds")?.trim() ?? "";
  const playlistParam = searchParams.get("playlist")?.trim() ?? "";
  const customArtistsParam = searchParams.get("artists")?.trim() ?? "";
  const customArtists = customArtistsParam
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

  const seedPool = Array.from(
    new Set(
      [seedVideoId, ...seedVideoIdsParam.split(",")]
        .map((id) => id.trim())
        .filter(Boolean)
    )
  );

  try {
    const yt = await getInnertube();
    const pool: YtmCandidate[] = [];

    // 0. If user pasted a YouTube Music playlist URL/ID, scan their own playlist
    const playlistId = extractPlaylistId(playlistParam);
    if (playlistId) {
      try {
        const playlist = await yt.music.getPlaylist(playlistId);
        const items =
          (playlist as unknown as { contents?: unknown[]; items?: unknown[] })
            .contents ??
          (playlist as unknown as { items?: unknown[] }).items ??
          [];
        pool.push(...extractCandidatesFromItems(items));
      } catch {
        // fall through if playlist is private or invalid
      }
    }

    // 1. If we have seed videoIds from what the user plays/syncs, use YTM Up Next radio
    if (pool.length < 6 && seedPool.length > 0 && customArtists.length === 0) {
      const chosenSeed = seedPool[Math.floor(Math.random() * seedPool.length)];
      try {
        const upNext = await yt.music.getUpNext(chosenSeed, true);
        const contents =
          (upNext as unknown as { contents?: unknown[] })?.contents ?? [];
        pool.push(...extractCandidatesFromItems(contents));
      } catch {
        // fall through to genre search
      }
    }

    // 2. If user specified favorite artists, search YTM for one of them + expand via Up Next
    if (customArtists.length > 0) {
      const picked =
        customArtists[Math.floor(Math.random() * customArtists.length)];
      const search = await yt.music.search(picked, { type: "song" });
      const items =
        (search as unknown as { songs?: { contents?: unknown[] } }).songs
          ?.contents ?? [];
      pool.push(...extractCandidatesFromItems(items));
    }

    // 3. Otherwise use YouTube Music genre search + Up Next radio from a random hit
    if (pool.length < 6) {
      const genre =
        GENRE_QUERIES[Math.floor(Math.random() * GENRE_QUERIES.length)];
      const search = await yt.music.search(genre, { type: "song" });
      const items =
        (search as unknown as { songs?: { contents?: unknown[] } }).songs
          ?.contents ?? [];
      const searched = extractCandidatesFromItems(items);
      pool.push(...searched);

      if (searched.length > 0) {
        const randomSeed =
          searched[Math.floor(Math.random() * Math.min(5, searched.length))];
        try {
          const upNext = await yt.music.getUpNext(randomSeed.videoId, true);
          const contents =
            (upNext as unknown as { contents?: unknown[] })?.contents ?? [];
          pool.push(...extractCandidatesFromItems(contents));
        } catch {
          // ignore upNext errors
        }
      }
    }

    // Deduplicate by videoId and exclude the currently playing seed track
    const deduped = Array.from(
      new Map(
        pool
          .filter((c) => c.videoId !== seedVideoId)
          .map((c) => [c.videoId, c])
      ).values()
    )
      .sort(() => Math.random() - 0.5)
      .slice(0, 12);

    const checked = await Promise.all(
      deduped.map((track) => checkNeedsSync(yt, track))
    );

    const results = checked
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .slice(0, 8);

    return NextResponse.json({ results });
  } catch (error) {
    console.error("YTM algorithm unsynced discovery error:", error);
    return NextResponse.json(
      { error: "Failed to fetch YouTube Music recommendations" },
      { status: 500 }
    );
  }
}
