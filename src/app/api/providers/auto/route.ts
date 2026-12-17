import { NextRequest, NextResponse } from "next/server";
import { Innertube } from "youtubei.js";
import { fetchLrcredLyrics } from "@/lib/lrcred";

const USER_AGENT = "LyricSyncStudio/1.0 (https://github.com/lyrics-studio)";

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

interface AutoFetchResult {
  found: boolean;
  source?:
    | "unison"
    | "lrclib"
    | "lrc.red"
    | "ytmusic"
    | "netease"
    | "lyrics.ovh"
    | "lyrist";
  format?: "lrc" | "ttml" | "plain";
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

async function tryUnison(videoId: string): Promise<AutoFetchResult | null> {
  if (!videoId) return null;
  try {
    const res = await fetch(
      `https://unison.betterlyrics.org/lyrics?v=${encodeURIComponent(videoId)}`,
      { cache: "no-store", signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      success?: boolean;
      data?: { lyrics?: string; format?: "ttml" | "lrc" | "plain" };
    };
    if (!json.success || !json.data?.lyrics) return null;
    const format = json.data.format ?? "lrc";
    return {
      found: true,
      source: "unison",
      format,
      syncedLyrics: format === "lrc" || format === "ttml" ? json.data.lyrics : null,
      plainLyrics: format === "plain" ? json.data.lyrics : null,
    };
  } catch {
    return null;
  }
}

async function tryLrclib(
  trackName: string,
  artistName: string,
  albumName: string,
  duration: number
): Promise<AutoFetchResult | null> {
  if (!trackName || !artistName) return null;
  try {
    if (duration > 0) {
      const params = new URLSearchParams({
        track_name: trackName,
        artist_name: artistName,
        duration: String(Math.round(duration)),
      });
      if (albumName) params.set("album_name", albumName);

      const getRes = await fetch(
        `https://lrclib.net/api/get?${params.toString()}`,
        { headers: { "User-Agent": USER_AGENT }, cache: "no-store", signal: AbortSignal.timeout(4000) }
      );
      if (getRes.ok) {
        const data = await getRes.json();
        if (data.syncedLyrics || data.plainLyrics) {
          return {
            found: true,
            source: "lrclib",
            format: data.syncedLyrics ? "lrc" : "plain",
            syncedLyrics: data.syncedLyrics ?? null,
            plainLyrics: data.plainLyrics ?? null,
          };
        }
      }
    }

    const searchParams = new URLSearchParams({
      track_name: trackName,
      artist_name: artistName,
    });
    const searchRes = await fetch(
      `https://lrclib.net/api/search?${searchParams.toString()}`,
      { headers: { "User-Agent": USER_AGENT }, cache: "no-store", signal: AbortSignal.timeout(4000) }
    );
    if (!searchRes.ok) return null;
    const list = (await searchRes.json()) as Array<{
      syncedLyrics?: string | null;
      plainLyrics?: string | null;
    }>;
    if (!Array.isArray(list) || list.length === 0) return null;

    const best =
      list.find((i) => Boolean(i.syncedLyrics)) ??
      list.find((i) => Boolean(i.plainLyrics));
    if (!best) return null;

    return {
      found: true,
      source: "lrclib",
      format: best.syncedLyrics ? "lrc" : "plain",
      syncedLyrics: best.syncedLyrics ?? null,
      plainLyrics: best.plainLyrics ?? null,
    };
  } catch {
    return null;
  }
}

async function tryLrcRed(
  trackName: string,
  artistName: string,
  duration: number
): Promise<AutoFetchResult | null> {
  if (!trackName && !artistName) return null;
  try {
    const result = await fetchLrcredLyrics({
      trackName,
      artistName,
      duration,
      timeoutMs: 4000,
    });
    if (!result.found) return null;
    return {
      found: true,
      source: "lrc.red",
      format: result.format,
      syncedLyrics: result.syncedLyrics ?? null,
      plainLyrics: result.plainLyrics ?? null,
    };
  } catch {
    return null;
  }
}

async function tryNetease(
  trackName: string,
  artistName: string
): Promise<AutoFetchResult | null> {
  if (!trackName) return null;
  try {
    const q = `${trackName} ${artistName}`.trim();
    const searchRes = await fetch(
      `https://music.163.com/api/search/get/web?s=${encodeURIComponent(q)}&type=1&limit=3`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0",
          Referer: "https://music.163.com/",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!searchRes.ok) return null;
    const searchJson = (await searchRes.json()) as {
      result?: { songs?: Array<{ id: number }> };
    };
    const songId = searchJson.result?.songs?.[0]?.id;
    if (!songId) return null;

    const lyricRes = await fetch(
      `https://music.163.com/api/song/lyric?id=${songId}&lv=1&tv=-1`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0",
          Referer: "https://music.163.com/",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!lyricRes.ok) return null;
    const lyricJson = (await lyricRes.json()) as {
      lrc?: { lyric?: string };
    };
    const raw = lyricJson.lrc?.lyric?.trim();
    if (!raw) return null;

    const hasTimestamps = /\[\d{1,3}:\d{2}/.test(raw);
    return {
      found: true,
      source: "netease",
      format: hasTimestamps ? "lrc" : "plain",
      syncedLyrics: hasTimestamps ? raw : null,
      plainLyrics: hasTimestamps ? null : raw,
    };
  } catch {
    return null;
  }
}

async function tryLyricsOvh(
  trackName: string,
  artistName: string
): Promise<AutoFetchResult | null> {
  if (!trackName || !artistName) return null;
  try {
    const cleanArtist = artistName.split(",")[0].trim();
    const res = await fetch(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(trackName)}`,
      { cache: "no-store", signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { lyrics?: string };
    if (!data.lyrics?.trim()) return null;

    return {
      found: true,
      source: "lyrics.ovh",
      format: "plain",
      syncedLyrics: null,
      plainLyrics: data.lyrics.trim(),
    };
  } catch {
    return null;
  }
}

async function tryYouTubeMusicLyrics(
  videoId: string
): Promise<AutoFetchResult | null> {
  if (!videoId) return null;
  try {
    const yt = await getInnertube();
    const shelf = await yt.music.getLyrics(videoId);
    const text = shelf?.description?.toString()?.trim();
    if (!text) return null;
    return {
      found: true,
      source: "ytmusic",
      format: "plain",
      syncedLyrics: null,
      plainLyrics: text,
    };
  } catch {
    return null;
  }
}

async function tryLyrist(
  trackName: string,
  artistName: string
): Promise<AutoFetchResult | null> {
  if (!trackName || !artistName) return null;
  try {
    const cleanArtist = artistName.split(",")[0].trim();
    const res = await fetch(
      `https://lyrist.vercel.app/api/${encodeURIComponent(trackName)}/${encodeURIComponent(cleanArtist)}`,
      { cache: "no-store", signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { lyrics?: string };
    if (!data.lyrics?.trim()) return null;
    return {
      found: true,
      source: "lyrist",
      format: "plain",
      syncedLyrics: null,
      plainLyrics: data.lyrics.trim(),
    };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const videoId = searchParams.get("videoId")?.trim() ?? "";
  const trackName = searchParams.get("trackName")?.trim() ?? "";
  const artistName = searchParams.get("artistName")?.trim() ?? "";
  const albumName = searchParams.get("albumName")?.trim() ?? "";
  const duration = Number(searchParams.get("duration") ?? "0");
  const safeDuration = Number.isFinite(duration) ? duration : 0;
  const prefer = searchParams.get("prefer")?.trim() ?? "synced";

  // Query all available providers in parallel for fast response
  const [unison, lrclib, lrcred, ytmusic, netease, lyricsOvh, lyrist] =
    await Promise.all([
      tryUnison(videoId),
      tryLrclib(trackName, artistName, albumName, safeDuration),
      tryLrcRed(trackName, artistName, safeDuration),
      tryYouTubeMusicLyrics(videoId),
      tryNetease(trackName, artistName),
      tryLyricsOvh(trackName, artistName),
      tryLyrist(trackName, artistName),
    ]);

  const candidates = [
    unison,
    lrclib,
    lrcred,
    ytmusic,
    netease,
    lyricsOvh,
    lyrist,
  ].filter((c): c is AutoFetchResult => Boolean(c?.found));

  if (candidates.length === 0) {
    return NextResponse.json({ found: false });
  }

  if (prefer === "plain") {
    const plainCandidate = candidates.find((c) => Boolean(c.plainLyrics));
    if (plainCandidate) {
      return NextResponse.json({
        found: true,
        source: plainCandidate.source,
        format: "plain",
        syncedLyrics: null,
        plainLyrics: plainCandidate.plainLyrics,
      });
    }

    // Fallback: strip LRC/TTML timestamps from any synced candidate so user can re-sync
    const first = candidates[0];
    const rawSynced = first.syncedLyrics ?? "";
    const stripped = rawSynced
      .replace(/<[^>]+>/g, " ")
      .split("\n")
      .map((line) =>
        line
          .replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, "")
          .trim()
      )
      .filter((line) => line.length > 0)
      .join("\n");

    return NextResponse.json({
      found: Boolean(stripped),
      source: first.source,
      format: "plain",
      syncedLyrics: null,
      plainLyrics: stripped || null,
    });
  }

  // Prefer synced lyrics first; otherwise return first available plain lyrics
  const synced = candidates.find((c) => Boolean(c.syncedLyrics));
  const chosen = synced ?? candidates[0];

  return NextResponse.json(chosen);
}
