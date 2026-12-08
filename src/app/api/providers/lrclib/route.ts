import { NextRequest, NextResponse } from "next/server";
import { LrclibTrack, pickBestLrclibTrack } from "@/lib/lrclib";

const USER_AGENT = "LyricSyncStudio/1.0 (https://github.com/lyrics-studio)";

function toResult(track: LrclibTrack) {
  return NextResponse.json({
    provider: "lrclib",
    found: true,
    syncedLyrics: track.syncedLyrics ?? null,
    plainLyrics: track.plainLyrics ?? null,
    format: track.syncedLyrics ? "lrc" : "plain",
    trackName: track.trackName,
    artistName: track.artistName,
    albumName: track.albumName,
    duration: track.duration,
  });
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const trackName = searchParams.get("trackName")?.trim() ?? "";
  const artistName = searchParams.get("artistName")?.trim() ?? "";
  const albumName = searchParams.get("albumName")?.trim() ?? "";
  const duration = Number(searchParams.get("duration")?.trim() ?? "0");
  const targetDuration = Number.isFinite(duration) ? duration : 0;

  if (!trackName || !artistName) {
    return NextResponse.json(
      { error: "trackName and artistName are required" },
      { status: 400 }
    );
  }

  try {
    // 1. Try the exact match via /api/get if duration is available. If it
    // only has plain lyrics, keep it around and look for a synced duplicate.
    let exactTrack: LrclibTrack | null = null;
    if (targetDuration > 0) {
      const params = new URLSearchParams({
        track_name: trackName,
        artist_name: artistName,
        duration: String(Math.round(targetDuration)),
      });
      if (albumName) params.set("album_name", albumName);

      const getRes = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        headers: { "User-Agent": USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });

      if (getRes.ok) {
        const data = (await getRes.json()) as LrclibTrack;
        if (data.syncedLyrics) return toResult(data);
        if (data.plainLyrics) exactTrack = data;
      }
    }

    // 2. Search, then pick the best candidate (synced first, close duration).
    const searchParamsApi = new URLSearchParams({
      track_name: trackName,
      artist_name: artistName,
    });
    const searchRes = await fetch(
      `https://lrclib.net/api/search?${searchParamsApi.toString()}`,
      {
        headers: { "User-Agent": USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!searchRes.ok) {
      if (exactTrack) return toResult(exactTrack);
      return NextResponse.json({ provider: "lrclib", found: false });
    }

    const list = (await searchRes.json()) as LrclibTrack[];
    const best = pickBestLrclibTrack(
      [...(exactTrack ? [exactTrack] : []), ...(Array.isArray(list) ? list : [])],
      targetDuration
    );

    if (!best) {
      return NextResponse.json({ provider: "lrclib", found: false });
    }

    return toResult(best);
  } catch (error) {
    console.error("LRCLIB fetch error:", error);
    return NextResponse.json(
      { error: "Failed to fetch from LRCLIB" },
      { status: 500 }
    );
  }
}
