import { connection, NextRequest, NextResponse } from "next/server";

const USER_AGENT = "LyricSyncStudio/1.0 (https://github.com/lyrics-studio)";

const DHH_ARTISTS = [
  "Seedhe Maut",
  "KR$NA",
  "DIVINE",
  "Raftaar",
  "Karma",
  "Talha Anjum",
  "Talhah Yunus",
  "Young Stunners",
  "Ikka",
  "MC Stan",
  "Emiway Bantai",
  "Raga",
  "Yashraj",
  "Rawal",
  "Fotty Seven",
  "Bali",
  "Bella",
  "Panther",
  "Chaar Diwaari",
  "Dhanji",
  "Hanumankind",
  "Yungsta",
  "Muhfaad",
  "Naezy",
  "Dino James",
  "Prabh Deep",
  "Paradox",
  "Gravity",
  "Ab 17",
  "Frappe Ash",
  "Encore ABJ",
  "Calm",
];

const OTHER_BUCKETS = [
  {
    label: "English",
    artists: [
      "Kendrick Lamar",
      "J. Cole",
      "Eminem",
      "Drake",
      "Travis Scott",
      "Nas",
      "Metro Boomin",
      "Future",
      "21 Savage",
      "Kanye West",
    ],
  },
  {
    label: "Punjabi",
    artists: [
      "Sidhu Moose Wala",
      "Karan Aujla",
      "Shubh",
      "AP Dhillon",
      "Arjan Dhillon",
      "Bohemia",
      "Talwiinder",
      "Diljit Dosanjh",
      "Navaan Sandhu",
      "Prem Dhillon",
    ],
  },
  {
    label: "Haryanvi",
    artists: [
      "Dhanda Nyoliwala",
      "MC Square",
      "Masoom Sharma",
      "Khasa Aala Chahar",
      "KD",
      "Sumit Parta",
      "Billa Sonipat Ala",
      "Addy Nagar",
    ],
  },
] as const;

interface LrclibSearchItem {
  id: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

interface UnsyncedSong {
  id: string;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  plainLyrics: string;
  language: string;
}

function isAllowedScript(text: string): boolean {
  const disallowedRegex =
    /[\u0400-\u04FF\u0600-\u06FF\u0E00-\u0E7F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\u0370-\u03FF\u0590-\u05FF]/;
  return !disallowedRegex.test(text);
}

async function queryLrclib(term: string): Promise<LrclibSearchItem[]> {
  try {
    const res = await fetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(term)}`,
      {
        headers: { "User-Agent": USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as LrclibSearchItem[];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function findOneForArtist(
  artist: string,
  language: string
): Promise<UnsyncedSong | null> {
  const items = await queryLrclib(artist);
  const unsynced = items.filter((item) => {
    if (item.instrumental || item.syncedLyrics || !item.plainLyrics?.trim()) {
      return false;
    }
    const sample = `${item.trackName ?? ""} ${item.artistName ?? ""} ${item.plainLyrics.slice(0, 300)}`;
    return isAllowedScript(sample);
  });

  if (unsynced.length === 0) return null;
  const pick = unsynced[Math.floor(Math.random() * unsynced.length)];
  return {
    id: String(pick.id),
    trackName: pick.trackName ?? "Unknown Track",
    artistName: pick.artistName ?? artist,
    albumName: pick.albumName ?? "",
    duration: Math.round(pick.duration ?? 0),
    plainLyrics: pick.plainLyrics ?? "",
    language,
  };
}

async function findOneFromPool(
  artists: readonly string[],
  language: string
): Promise<UnsyncedSong | null> {
  const shuffled = [...artists].sort(() => Math.random() - 0.5);
  for (const artist of shuffled.slice(0, 3)) {
    const song = await findOneForArtist(artist, language);
    if (song) return song;
  }
  return null;
}

export async function GET(request: NextRequest) {
  await connection();

  const { searchParams } = new URL(request.url);
  const customArtistsParam = searchParams.get("artists")?.trim() ?? "";
  const customArtists = customArtistsParam
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

  try {
    const shuffledDhh = [...DHH_ARTISTS].sort(() => Math.random() - 0.5);
    const dhhToQuery = shuffledDhh.slice(0, 6);

    const customToQuery = [...customArtists]
      .sort(() => Math.random() - 0.5)
      .slice(0, 3);

    const [customPicks, dhhPicks, otherPicks] = await Promise.all([
      Promise.all(customToQuery.map((a) => findOneForArtist(a, "Your Artist"))),
      Promise.all(dhhToQuery.map((a) => findOneForArtist(a, "Hindi / DHH"))),
      Promise.all(
        OTHER_BUCKETS.map((b) => findOneFromPool(b.artists, b.label))
      ),
    ]);

    const combined = [
      ...customPicks.filter((p): p is UnsyncedSong => p !== null),
      ...dhhPicks.filter((p): p is UnsyncedSong => p !== null).slice(0, 4),
      ...otherPicks.filter((p): p is UnsyncedSong => p !== null),
    ];

    const deduped = Array.from(
      new Map(combined.map((item) => [item.id, item])).values()
    );

    return NextResponse.json({ results: deduped });
  } catch (error) {
    console.error("Unsynced hip hop discovery error:", error);
    return NextResponse.json(
      { error: "Failed to discover unsynced hip hop songs from LRCLIB" },
      { status: 500 }
    );
  }
}
