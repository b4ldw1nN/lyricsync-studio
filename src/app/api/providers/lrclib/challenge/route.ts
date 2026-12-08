import { NextResponse } from "next/server";

const USER_AGENT = "LyricSyncStudio/1.0 (https://github.com/lyrics-studio)";

export async function POST() {
  try {
    const res = await fetch("https://lrclib.net/api/request-challenge", {
      method: "POST",
      headers: { "User-Agent": USER_AGENT },
      cache: "no-store",
    });

    if (!res.ok) {
      const text = await res.text();
      return NextResponse.json(
        { error: `LRCLIB challenge failed (${res.status}): ${text}` },
        { status: res.status }
      );
    }

    const data = await res.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error("LRCLIB challenge error:", error);
    return NextResponse.json(
      { error: "Failed to request LRCLIB challenge" },
      { status: 500 }
    );
  }
}
