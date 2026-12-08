import { NextRequest, NextResponse } from "next/server";

const USER_AGENT = "LyricSyncStudio/1.0 (https://github.com/lyrics-studio)";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const trackName = searchParams.get("trackName")?.trim() ?? "";
  const artistName = searchParams.get("artistName")?.trim() ?? "";
  const albumName = searchParams.get("albumName")?.trim() ?? "";
  const duration = searchParams.get("duration")?.trim() ?? "";

  if (!trackName || !artistName) {
    return NextResponse.json(
      { error: "trackName and artistName are required" },
      { status: 400 }
    );
  }

  try {
    // 1. Try exact match via /api/get if duration is available
    if (duration && Number(duration) > 0) {
      const params = new URLSearchParams({
        track_name: trackName,
        artist_name: artistName,
        duration: String(Math.round(Number(duration))),
      });
      if (albumName) params.set("album_name", albumName);

      const getRes = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        headers: { "User-Agent": USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });

      if (getRes.ok) {
        const data = await getRes.json();
        if (data.syncedLyrics || data.plainLyrics) {
          return NextResponse.json({
            provider: "lrclib",
            found: true,
            syncedLyrics: data.syncedLyrics ?? null,
            plainLyrics: data.plainLyrics ?? null,
            format: data.syncedLyrics ? "lrc" : "plain",
            trackName: data.trackName,
            artistName: data.artistName,
            albumName: data.albumName,
            duration: data.duration,
          });
        }
      }
    }

    // 2. Fallback to /api/search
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
      return NextResponse.json({ provider: "lrclib", found: false });
    }

    const list = (await searchRes.json()) as Array<{
      trackName?: string;
      artistName?: string;
      albumName?: string;
      duration?: number;
      syncedLyrics?: string | null;
      plainLyrics?: string | null;
    }>;

    if (!Array.isArray(list) || list.length === 0) {
      return NextResponse.json({ provider: "lrclib", found: false });
    }

    const best =
      list.find((item) => Boolean(item.syncedLyrics)) ??
      list.find((item) => Boolean(item.plainLyrics)) ??
      list[0];

    return NextResponse.json({
      provider: "lrclib",
      found: Boolean(best.syncedLyrics || best.plainLyrics),
      syncedLyrics: best.syncedLyrics ?? null,
      plainLyrics: best.plainLyrics ?? null,
      format: best.syncedLyrics ? "lrc" : "plain",
      trackName: best.trackName,
      artistName: best.artistName,
      albumName: best.albumName,
      duration: best.duration,
    });
  } catch (error) {
    console.error("LRCLIB fetch error:", error);
    return NextResponse.json(
      { error: "Failed to fetch from LRCLIB" },
      { status: 500 }
    );
  }
}
