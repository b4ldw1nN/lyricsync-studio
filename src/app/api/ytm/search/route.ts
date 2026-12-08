import { NextRequest, NextResponse } from "next/server";
import { Innertube } from "youtubei.js";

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

interface RawArtist {
  name?: string;
}

interface RawThumbnail {
  url?: string;
  width?: number;
}

function pickThumbnail(thumbnails?: RawThumbnail[]): string | undefined {
  if (!thumbnails || thumbnails.length === 0) return undefined;
  const sorted = [...thumbnails].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  return sorted[0]?.url;
}

function parseDurationString(text?: string): number {
  if (!text) return 0;
  const parts = text.split(":").map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q")?.trim();
  const videoId = searchParams.get("videoId")?.trim();

  if (!query && !videoId) {
    return NextResponse.json(
      { error: "Provide either 'q' or 'videoId' parameter." },
      { status: 400 }
    );
  }

  try {
    const yt = await getInnertube();

    if (videoId) {
      try {
        const info = await yt.music.getInfo(videoId);
        const basic = info.basic_info;
        return NextResponse.json({
          results: [
            {
              id: videoId,
              videoId,
              trackName: basic.title ?? "Unknown Track",
              artistName: basic.author ?? "Unknown Artist",
              albumName: "",
              duration: basic.duration ?? 0,
              thumbnailUrl: pickThumbnail(basic.thumbnail as RawThumbnail[] | undefined),
            },
          ],
        });
      } catch {
        const basicInfo = await yt.getBasicInfo(videoId);
        const basic = basicInfo.basic_info;
        return NextResponse.json({
          results: [
            {
              id: videoId,
              videoId,
              trackName: basic.title ?? "Unknown Track",
              artistName: basic.author ?? "Unknown Artist",
              albumName: "",
              duration: basic.duration ?? 0,
              thumbnailUrl: pickThumbnail(basic.thumbnail as RawThumbnail[] | undefined),
            },
          ],
        });
      }
    }

    const search = await yt.music.search(query!, { type: "song" });
    const rawItems: unknown[] = [];

    const searchObj = search as unknown as {
      songs?: { contents?: unknown[] };
      results?: unknown[];
    };

    if (searchObj.songs?.contents) {
      rawItems.push(...searchObj.songs.contents);
    } else if (Array.isArray(searchObj.results)) {
      for (const shelf of searchObj.results) {
        const contents = (shelf as { contents?: unknown[] })?.contents;
        if (Array.isArray(contents)) {
          rawItems.push(...contents);
        }
      }
    }

    const results = rawItems
      .map((item) => {
        const obj = item as {
          id?: string;
          video_id?: string;
          title?: string | { text?: string };
          artists?: RawArtist[];
          author?: { name?: string };
          album?: { name?: string };
          duration?: { seconds?: number; text?: string };
          thumbnail?: { contents?: RawThumbnail[] } | RawThumbnail[];
          thumbnails?: RawThumbnail[];
        };

        const vid = obj.id ?? obj.video_id;
        if (!vid) return null;

        const title =
          typeof obj.title === "string"
            ? obj.title
            : obj.title?.text ?? "Unknown Track";

        const artistName =
          obj.artists && obj.artists.length > 0
            ? obj.artists
                .map((a) => a.name)
                .filter(Boolean)
                .join(", ")
            : obj.author?.name ?? "Unknown Artist";

        const albumName = obj.album?.name ?? "";
        const duration =
          obj.duration?.seconds ?? parseDurationString(obj.duration?.text);

        const thumbList = Array.isArray(obj.thumbnail)
          ? obj.thumbnail
          : obj.thumbnail?.contents ?? obj.thumbnails;

        return {
          id: vid,
          videoId: vid,
          trackName: title,
          artistName,
          albumName,
          duration,
          thumbnailUrl:
            pickThumbnail(thumbList) ??
            `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .slice(0, 12);

    return NextResponse.json({ results });
  } catch (error) {
    console.error("YouTube Music search error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to search YouTube Music",
      },
      { status: 500 }
    );
  }
}
