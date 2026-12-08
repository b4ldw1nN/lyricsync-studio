import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const videoId = searchParams.get("videoId")?.trim();

  if (!videoId) {
    return NextResponse.json(
      { error: "videoId is required" },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(
      `https://unison.betterlyrics.org/lyrics?v=${encodeURIComponent(videoId)}`,
      { cache: "no-store", signal: AbortSignal.timeout(8000) }
    );

    if (!res.ok) {
      return NextResponse.json({ provider: "unison", found: false });
    }

    const json = (await res.json()) as {
      success?: boolean;
      data?: {
        song?: string;
        artist?: string;
        album?: string;
        lyrics?: string;
        format?: "ttml" | "lrc" | "plain";
      };
    };

    if (!json.success || !json.data?.lyrics) {
      return NextResponse.json({ provider: "unison", found: false });
    }

    const format = json.data.format ?? "lrc";

    return NextResponse.json({
      provider: "unison",
      found: true,
      syncedLyrics: format === "lrc" || format === "ttml" ? json.data.lyrics : null,
      plainLyrics: format === "plain" ? json.data.lyrics : null,
      format,
      trackName: json.data.song,
      artistName: json.data.artist,
      albumName: json.data.album,
    });
  } catch (error) {
    console.error("Unison fetch error:", error);
    return NextResponse.json(
      { error: "Failed to fetch from Unison" },
      { status: 500 }
    );
  }
}
