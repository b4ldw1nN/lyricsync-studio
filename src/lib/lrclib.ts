export interface LrclibTrack {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

/**
 * Pick the best LRCLIB match for a song.
 *
 * LRCLIB can hold several records for the same song (different uploads, e.g.
 * "Meri Baari" and "Meri Baari (feat. KR$NA)"). Prefer entries whose duration
 * is close to the target and, within those, entries that actually have synced
 * lyrics instead of only plain ones.
 */
export function pickBestLrclibTrack(
  items: LrclibTrack[],
  targetDuration = 0
): LrclibTrack | null {
  const withLyrics = items.filter(
    (item) => !item.instrumental && (item.syncedLyrics || item.plainLyrics)
  );
  if (withLyrics.length === 0) return null;

  const close =
    targetDuration > 0
      ? withLyrics.filter(
          (item) =>
            typeof item.duration === "number" &&
            Math.abs(item.duration - targetDuration) <= 10
        )
      : [];
  const pool = close.length > 0 ? close : withLyrics;

  return (
    pool.find((item) => Boolean(item.syncedLyrics)) ??
    pool.find((item) => Boolean(item.plainLyrics)) ??
    pool[0]
  );
}
