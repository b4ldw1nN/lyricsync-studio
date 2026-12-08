import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const res = await fetch("https://unison.betterlyrics.org/lyrics/submit", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }

    if (!res.ok) {
      return NextResponse.json(
        {
          error:
            (parsed as { error?: string; message?: string })?.error ??
            (parsed as { message?: string })?.message ??
            `Unison submit failed (${res.status})`,
          details: parsed,
        },
        { status: res.status }
      );
    }

    return NextResponse.json({ success: true, data: parsed });
  } catch (error) {
    console.error("Unison submit error:", error);
    return NextResponse.json(
      { error: "Failed to submit to Unison" },
      { status: 500 }
    );
  }
}
