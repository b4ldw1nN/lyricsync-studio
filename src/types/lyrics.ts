export interface TrackMetadata {
  videoId: string;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number; // seconds
  thumbnailUrl?: string;
}

export interface SearchResult extends TrackMetadata {
  id: string;
}

export interface LyricLine {
  id: string;
  text: string;
  timeMs: number | null; // null = unsynced
}

export interface UnisonIdentity {
  keyId?: string;
  publicKey: JsonWebKey;
  privateKey: JsonWebKey;
  origin?: string;
}

export type StudioTab = "write" | "sync" | "preview";

export interface ProviderFetchResult {
  provider: "lrclib" | "unison" | "lrcred";
  found: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  format?: "lrc" | "ttml" | "plain";
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  message?: string;
}

export interface SyncedSongRecord {
  id: string;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  videoId: string;
  thumbnailUrl?: string;
  providers: Array<"lrclib" | "unison">;
  syncedAt: string;
  lrc: string;
}
