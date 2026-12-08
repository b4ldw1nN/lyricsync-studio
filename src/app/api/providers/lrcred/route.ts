import { NextRequest, NextResponse } from "next/server";
import { fetchLrcredLyrics } from "@/lib/lrcred";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const trackName = searchParams.get("trackName")?.trim() ?? "";
  const artistName = searchParams.get("artistName")?.trim() ?? "";
  const isrc = searchParams.get("isrc")?.trim() ?? "";
  const duration = Number(searchParams.get("duration") ?? "0");
  const safeDuration = Number.isFinite(duration) ? duration : 0;

  if (!trackName && !isrc) {
    return NextResponse.json(
      { error: "trackName or isrc is required" },
      { status: 400 }
    );
  }

  try {
    const result = await fetchLrcredLyrics({
      trackName,
      artistName,
      duration: safeDuration,
      isrc,
    });

    return NextResponse.json({
      provider: "lrcred",
      source: "lrc.red",
      ...result,
    });
  } catch (error) {
    console.error("lrc.red fetch error:", error);
    return NextResponse.json(
      { error: "Failed to fetch from lrc.red" },
      { status: 500 }
    );
  }
}
