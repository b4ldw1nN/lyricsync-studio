"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Search,
  DownloadCloud,
  Loader2,
  Music2,
  Link2,
  Sparkles,
} from "lucide-react";
import { SearchResult, TrackMetadata } from "@/types/lyrics";
import {
  YouTubePlayer,
  YouTubePlayerHandle,
} from "@/components/YouTubePlayer";
import {
  PLAYER_SEEK_BACK_STEPS,
  PLAYER_SEEK_FORWARD_STEPS,
  PlayPauseButton,
  SeekButton,
} from "@/components/PlayerControls";
import { extractYouTubeVideoId, formatClock, formatLrcTime } from "@/lib/lrc";

export interface UnsyncedCandidate {
  id: string;
  videoId?: string;
  thumbnailUrl?: string;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  plainLyrics: string;
  language?: string;
}

interface TrackSidebarProps {
  playerRef: React.RefObject<YouTubePlayerHandle | null>;
  metadata: TrackMetadata;
  onMetadataChange: (next: TrackMetadata) => void;
  currentTimeMs: number;
  isPlaying: boolean;
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  onTimeUpdate: (ms: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onFetchExisting: (provider: "auto" | "plain" | "lrclib" | "unison" | "lrcred") => Promise<void>;
  fetchingProvider: "auto" | "plain" | "lrclib" | "unison" | "lrcred" | null;
  onSelectTrack?: (track: SearchResult) => void;
  onSelectUnsyncedSong?: (song: UnsyncedCandidate) => Promise<void>;
  onPlayerError?: (code: number) => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5];

export function TrackSidebar({
  playerRef,
  metadata,
  onMetadataChange,
  currentTimeMs,
  isPlaying,
  playbackRate,
  onPlaybackRateChange,
  onTimeUpdate,
  onPlayingChange,
  onFetchExisting,
  fetchingProvider,
  onSelectTrack,
  onSelectUnsyncedSong,
  onPlayerError,
}: TrackSidebarProps) {
  const [searchMode, setSearchMode] = useState<"ytm" | "unsynced">("ytm");
  const [query, setQuery] = useState("");
  const [myArtistsInput, setMyArtistsInput] = useState("");
  const [myPlaylistInput, setMyPlaylistInput] = useState("");
  const [mobileMetaOpen, setMobileMetaOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem("lyricsync_my_artists_v1");
        if (saved) setMyArtistsInput(saved);
        const savedPl = localStorage.getItem("lyricsync_my_playlist_v1");
        if (savedPl) setMyPlaylistInput(savedPl);
      } catch {
        // ignore
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  const [searching, setSearching] = useState(false);
  const [loadingUnsyncedId, setLoadingUnsyncedId] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [unsyncedResults, setUnsyncedResults] = useState<UnsyncedCandidate[]>([]);
  const requestSeqRef = useRef(0);

  const fetchUnsynced = async () => {
    const seq = ++requestSeqRef.current;
    setSearching(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams();
      if (metadata.videoId) params.set("videoId", metadata.videoId);
      try {
        const tasteRaw = localStorage.getItem("lyricsync_taste_v1");
        if (tasteRaw) {
          const taste = JSON.parse(tasteRaw) as {
            videoIds?: string[];
            artists?: string[];
          };
          if (taste.videoIds?.length) {
            params.set("seedVideoIds", taste.videoIds.slice(0, 8).join(","));
          }
          if (!myArtistsInput.trim() && taste.artists?.length) {
            params.set("artists", taste.artists.slice(0, 8).join(","));
          }
        }
      } catch {
        // ignore
      }
      const pl = myPlaylistInput.trim();
      if (pl) params.set("playlist", pl);
      const artists = myArtistsInput.trim();
      if (artists) params.set("artists", artists);
      const qs = params.toString();
      const endpoint = qs
        ? `/api/providers/unsynced?${qs}`
        : "/api/providers/unsynced";
      const res = await fetch(endpoint);
      const data = await res.json();
      if (seq !== requestSeqRef.current) return;
      if (!res.ok) {
        throw new Error(data.error || "Unsynced search failed");
      }
      const items = (data.results ?? []) as UnsyncedCandidate[];
      setUnsyncedResults(items);
      setResults([]);
      if (items.length === 0) {
        setSearchError("No unsynced-only songs found. Try again!");
      }
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setSearchError(err instanceof Error ? err.message : "Search failed");
    } finally {
      if (seq === requestSeqRef.current) setSearching(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();

    if (searchMode === "unsynced") {
      await fetchUnsynced();
      return;
    }

    if (!trimmed) return;

    const seq = ++requestSeqRef.current;
    setSearching(true);
    setSearchError(null);

    try {
      const directVideoId = extractYouTubeVideoId(trimmed);
      const endpoint = directVideoId
        ? `/api/ytm/search?videoId=${encodeURIComponent(directVideoId)}`
        : `/api/ytm/search?q=${encodeURIComponent(trimmed)}`;

      const res = await fetch(endpoint);
      const data = await res.json();
      if (seq !== requestSeqRef.current) return;

      if (!res.ok) {
        throw new Error(data.error || "Search failed");
      }

      const items = (data.results ?? []) as SearchResult[];
      setResults(items);
      setUnsyncedResults([]);

      if (directVideoId && items.length > 0) {
        if (onSelectTrack) {
          onSelectTrack(items[0]);
        } else {
          onMetadataChange(items[0]);
        }
        setResults([]);
      } else if (items.length === 0) {
        setSearchError("No YouTube Music tracks found. Try another query.");
      }
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setSearchError(err instanceof Error ? err.message : "Search failed");
    } finally {
      if (seq === requestSeqRef.current) setSearching(false);
    }
  };

  const selectTrack = (track: SearchResult) => {
    if (onSelectTrack) {
      onSelectTrack(track);
    } else {
      onMetadataChange({
        videoId: track.videoId,
        trackName: track.trackName,
        artistName: track.artistName,
        albumName: track.albumName,
        duration: track.duration,
        thumbnailUrl: track.thumbnailUrl,
      });
    }
    setResults([]);
  };

  return (
    <aside className="flex min-w-0 flex-col gap-4">
      {/* YouTube Music & Unsynced Songs Search */}
      <div className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-xl">
        <div className="mb-2.5 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/40 p-1">
          <button
            type="button"
            onClick={() => {
              setSearchMode("ytm");
              setSearchError(null);
            }}
            className={`rounded-lg py-1.5 text-[11px] font-medium transition ${
              searchMode === "ytm"
                ? "bg-white text-zinc-950"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            YouTube Music
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchMode("unsynced");
              setSearchError(null);
            }}
            className={`rounded-lg py-1.5 text-[11px] font-medium transition ${
              searchMode === "unsynced"
                ? "bg-amber-400 text-zinc-950"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            Find Unsynced Songs
          </button>
        </div>

        {searchMode === "ytm" ? (
          <form onSubmit={handleSearch} className="relative flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search YouTube Music or paste YT link..."
                aria-label="Search YouTube Music or paste a YouTube link"
                className="w-full rounded-xl border border-white/10 bg-black/50 py-2.5 pr-3 pl-9 text-sm text-white placeholder:text-zinc-500 focus:border-violet-500/60 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-40"
            >
              {searching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                "Find"
              )}
            </button>
          </form>
        ) : (
          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">
                Your favorite artists (optional, saved locally):
              </label>
              <input
                type="text"
                value={myArtistsInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setMyArtistsInput(val);
                  try {
                    localStorage.setItem("lyricsync_my_artists_v1", val);
                  } catch {
                    // ignore
                  }
                }}
                placeholder="e.g. Seedhe Maut, KR$NA, DIVINE, Dhanji"
                className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-amber-400/50 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">
                Or paste your YTM Playlist URL (public/unlisted):
              </label>
              <input
                type="text"
                value={myPlaylistInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setMyPlaylistInput(val);
                  try {
                    localStorage.setItem("lyricsync_my_playlist_v1", val);
                  } catch {
                    // ignore
                  }
                }}
                placeholder="https://music.youtube.com/playlist?list=..."
                className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-amber-400/50 focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={searching}
              onClick={() => fetchUnsynced()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/15 py-2.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
            >
              {searching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              )}
              Discover Unsynced DHH + Hip Hop
            </button>
          </div>
        )}

        {searchError && (
          <p className="mt-2 text-xs text-rose-400">{searchError}</p>
        )}

        {searchMode === "unsynced" && unsyncedResults.length > 0 && (
          <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {unsyncedResults.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={loadingUnsyncedId !== null}
                onClick={async () => {
                  if (!onSelectUnsyncedSong) return;
                  setLoadingUnsyncedId(item.id);
                  try {
                    await onSelectUnsyncedSong(item);
                    setUnsyncedResults([]);
                  } finally {
                    setLoadingUnsyncedId(null);
                  }
                }}
                className="flex w-full min-w-0 items-center gap-3 overflow-hidden rounded-xl border border-amber-500/20 bg-amber-500/[0.05] p-2.5 text-left transition hover:border-amber-400/40 hover:bg-amber-500/10 disabled:opacity-50"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-white">
                    {item.trackName}
                  </p>
                  <p className="truncate text-[11px] text-zinc-400">
                    {item.artistName}
                    {item.albumName ? ` • ${item.albumName}` : ""}
                  </p>
                </div>
                <span className="shrink-0 rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                  {loadingUnsyncedId === item.id
                    ? "Loading..."
                    : item.language ?? "Needs Sync"}
                </span>
              </button>
            ))}
          </div>
        )}

        {searchMode === "ytm" && results.length > 0 && (
          <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {results.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTrack(item)}
                className="flex w-full items-center gap-3 rounded-xl border border-transparent bg-white/[0.03] p-2 text-left transition hover:border-white/15 hover:bg-white/[0.07]"
              >
                {item.thumbnailUrl ? (
                  <img
                    src={item.thumbnailUrl}
                    alt={item.trackName}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-zinc-800">
                    <Music2 className="h-4 w-4 text-zinc-400" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-white">
                    {item.trackName}
                  </p>
                  <p className="truncate text-[11px] text-zinc-400">
                    {item.artistName}
                    {item.albumName ? ` • ${item.albumName}` : ""}
                  </p>
                </div>
                {item.duration > 0 && (
                  <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                    {formatClock(item.duration)}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Hidden Audio-Only YouTube Player + Custom Transport Card */}
      <YouTubePlayer
        ref={playerRef}
        videoId={metadata.videoId}
        onTimeUpdate={onTimeUpdate}
        onPlayingChange={onPlayingChange}
        onError={onPlayerError}
        onDurationChange={(dur) => {
          if (dur > 0 && Math.abs(dur - metadata.duration) > 2) {
            onMetadataChange({ ...metadata, duration: dur });
          }
        }}
      />

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-xl">
        {/* Track Header */}
        <div className="flex items-center gap-3">
          {metadata.thumbnailUrl ? (
            <img
              src={metadata.thumbnailUrl}
              alt={metadata.trackName || "Track art"}
              referrerPolicy="no-referrer"
              className="h-12 w-12 shrink-0 rounded-xl object-cover shadow-md"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/[0.06]">
              <Music2 className="h-5 w-5 text-zinc-400" />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">
              {metadata.trackName || "No track loaded"}
            </p>
            <p className="truncate text-xs text-zinc-400">
              {metadata.artistName || "Search YouTube Music or paste a link"}
            </p>
          </div>

          <PlayPauseButton
            isPlaying={isPlaying}
            onClick={() => playerRef.current?.togglePlay()}
            disabled={!metadata.videoId}
            size="md"
          />
        </div>

        {/* Interactive Scrub Bar + Timecodes */}
        <div className="mt-4">
          <input
            type="range"
            min={0}
            max={Math.max(1, metadata.duration || 1)}
            step={0.05}
            value={Math.min(
              currentTimeMs / 1000,
              Math.max(1, metadata.duration || 1)
            )}
            disabled={!metadata.videoId}
            aria-label="Seek in track"
            onChange={(e) =>
              playerRef.current?.seekTo(parseFloat(e.target.value))
            }
            className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/15 accent-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
          />
          <div className="mt-1.5 flex items-center justify-between font-mono text-[11px]">
            <span className="text-violet-300">
              [{formatLrcTime(currentTimeMs)}]
            </span>
            <span className="text-zinc-500">
              {metadata.duration > 0 ? formatClock(metadata.duration) : "--:--"}
            </span>
          </div>
        </div>

        {/* Quick Multi-Step Seek Controls (the mobile bar has its own) */}
        <div className="mt-3 hidden space-y-1.5 lg:block">
          <div className="grid grid-cols-4 gap-1.5">
            {PLAYER_SEEK_BACK_STEPS.map((step) => (
              <SeekButton
                key={step}
                step={step}
                showIcon
                disabled={!metadata.videoId}
                onSeek={(delta) => {
                  const baseMs =
                    playerRef.current?.getCurrentTimeMs() ?? currentTimeMs;
                  playerRef.current?.seekTo(baseMs / 1000 + delta);
                }}
              />
            ))}
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {PLAYER_SEEK_FORWARD_STEPS.map((step) => (
              <SeekButton
                key={step}
                step={step}
                showIcon
                disabled={!metadata.videoId}
                onSeek={(delta) => {
                  const baseMs =
                    playerRef.current?.getCurrentTimeMs() ?? currentTimeMs;
                  playerRef.current?.seekTo(baseMs / 1000 + delta);
                }}
              />
            ))}
          </div>
        </div>

        {/* Speed Presets */}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
          <span className="text-[11px] font-medium text-zinc-400">Speed</span>
          <div className="flex flex-1 items-center justify-end gap-1">
            {SPEED_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                disabled={!metadata.videoId}
                onClick={() => {
                  onPlaybackRateChange(rate);
                  playerRef.current?.setPlaybackRate(rate);
                }}
                className={`rounded-lg px-2 py-1 font-mono text-[11px] font-medium transition active:scale-95 disabled:opacity-35 ${
                  playbackRate === rate
                    ? "bg-violet-600 text-white"
                    : "border border-white/10 bg-white/[0.03] text-zinc-400 hover:bg-white/10 hover:text-white"
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Track Metadata & Existing Lyrics Fetch */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-xl">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMobileMetaOpen((v) => !v)}
            className="flex flex-1 items-center justify-between text-left lg:pointer-events-none"
          >
            <h3 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
              Track Metadata & Pull Lyrics
            </h3>
            <span className="text-[11px] font-medium text-violet-300 lg:hidden">
              {mobileMetaOpen ? "Hide" : "Show"}
            </span>
          </button>
          {metadata.videoId && (
            <span className="ml-2 hidden items-center gap-1 font-mono text-[11px] text-zinc-500 lg:flex">
              <Link2 className="h-3 w-3" />
              {metadata.videoId}
            </span>
          )}
        </div>

        <div className={`${mobileMetaOpen ? "mt-3 block" : "hidden"} lg:mt-3 lg:block`}>

        <div className="space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">
              Track Name *
            </label>
            <input
              type="text"
              value={metadata.trackName}
              onChange={(e) =>
                onMetadataChange({ ...metadata, trackName: e.target.value })
              }
              placeholder="Song title"
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white placeholder:text-zinc-600 focus:border-violet-500/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">
              Artist Name *
            </label>
            <input
              type="text"
              value={metadata.artistName}
              onChange={(e) =>
                onMetadataChange({ ...metadata, artistName: e.target.value })
              }
              placeholder="Artist"
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white placeholder:text-zinc-600 focus:border-violet-500/50 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="mb-1 block text-[11px] text-zinc-400">
                Album Name
              </label>
              <input
                type="text"
                value={metadata.albumName}
                onChange={(e) =>
                  onMetadataChange({ ...metadata, albumName: e.target.value })
                }
                placeholder="Album"
                className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white placeholder:text-zinc-600 focus:border-violet-500/50 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">
                Duration (s)
              </label>
              <input
                type="number"
                min={0}
                value={metadata.duration || ""}
                onChange={(e) =>
                  onMetadataChange({
                    ...metadata,
                    duration: Math.max(0, parseInt(e.target.value || "0", 10)),
                  })
                }
                placeholder="210"
                className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-violet-500/50 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="mt-4 border-t border-white/10 pt-3">
          <p className="mb-2 text-[11px] text-zinc-400">
            Pull existing lyrics (synced or unsynced) to edit or sync:
          </p>
          <div className="mb-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onFetchExisting("auto")}
              disabled={
                fetchingProvider !== null ||
                (!metadata.trackName && !metadata.videoId)
              }
              className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-2 text-xs font-semibold text-white transition hover:bg-white/15 disabled:opacity-40"
            >
              {fetchingProvider === "auto" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              )}
              Auto-Fetch
            </button>

            <button
              type="button"
              onClick={() => onFetchExisting("plain")}
              disabled={
                fetchingProvider !== null ||
                (!metadata.trackName && !metadata.videoId)
              }
              className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-40"
            >
              {fetchingProvider === "plain" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <DownloadCloud className="h-3.5 w-3.5 text-emerald-300" />
              )}
              Find Unsynced
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onFetchExisting("lrclib")}
              disabled={fetchingProvider !== null || !metadata.trackName}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-40"
            >
              {fetchingProvider === "lrclib" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <DownloadCloud className="h-3.5 w-3.5 text-sky-400" />
              )}
              LRCLIB
            </button>

            <button
              type="button"
              onClick={() => onFetchExisting("unison")}
              disabled={fetchingProvider !== null || !metadata.videoId}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-40"
            >
              {fetchingProvider === "unison" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <DownloadCloud className="h-3.5 w-3.5 text-violet-400" />
              )}
              Unison
            </button>
          </div>

          <button
            type="button"
            onClick={() => onFetchExisting("lrcred")}
            disabled={
              fetchingProvider !== null ||
              (!metadata.trackName && !metadata.artistName)
            }
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-40"
          >
            {fetchingProvider === "lrcred" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <DownloadCloud className="h-3.5 w-3.5 text-rose-400" />
            )}
            lrc.red
          </button>
        </div>
        </div>
      </div>
    </aside>
  );
}
