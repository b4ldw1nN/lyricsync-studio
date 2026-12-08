import { NextRequest, NextResponse } from "next/server";

const USER_AGENT = "LyricSyncStudio/1.0 (https://github.com/lyrics-studio)";

export async function POST(request: NextRequest) {
  try {
    const publishToken = request.headers.get("x-publish-token");
    if (!publishToken) {
      return NextResponse.json(
        { error: "Missing X-Publish-Token header" },
        { status: 400 }
      );
    }

    const body = await request.json();

    const res = await fetch("https://lrclib.net/api/publish", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Publish-Token": publishToken,
        "User-Agent": USER_AGENT,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `LRCLIB publish failed (${res.status}): ${errText}` },
        { status: res.status }
      );
    }

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("LRCLIB publish error:", error);
    return NextResponse.json(
      { error: "Failed to publish to LRCLIB" },
      { status: 500 }
    );
  }
}
