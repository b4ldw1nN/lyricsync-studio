"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FileText,
  Crosshair,
  Sparkles,
  KeyRound,
  Music,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import {
  LyricLine,
  ProviderFetchResult,
  SearchResult,
  StudioTab,
  SyncedSongRecord,
  TrackMetadata,
  UnisonIdentity,
} from "@/types/lyrics";
import {
  formatLrcTime,
  parseLyricsText,
  parseTtmlToLines,
  serializeToLrc,
  serializeToPlain,
} from "@/lib/lrc";
import { YouTubePlayerHandle } from "@/components/YouTubePlayer";
import { TrackSidebar, UnsyncedCandidate } from "@/components/TrackSidebar";
import { WriteTab } from "@/components/WriteTab";
import { SyncTab } from "@/components/SyncTab";
import { PreviewPublishTab } from "@/components/PreviewPublishTab";
import { UnisonSettingsModal } from "@/components/UnisonSettingsModal";
import { PlayPauseButton, SeekButton } from "@/components/PlayerControls";

const UNISON_STORAGE_KEY = "lyricsync_unison_identity_v1";
const DRAFT_STORAGE_KEY = "lyricsync_draft_v1";
const HISTORY_STORAGE_KEY = "lyricsync_history_v1";
const TASTE_STORAGE_KEY = "lyricsync_taste_v1";
const MOBILE_SEEK_STEPS = [-5, -1, 1, 5] as const;

const DEFAULT_METADATA: TrackMetadata = {
  videoId: "",
  trackName: "",
  artistName: "",
  albumName: "",
  duration: 0,
};

export function LyricsStudio() {
  const playerRef = useRef<YouTubePlayerHandle | null>(null);
  const autoLoadedFromUrlRef = useRef(false);
  const workspaceRef = useRef<HTMLElement>(null);
  const tabMountedRef = useRef(false);

  const [tab, setTab] = useState<StudioTab>("write");
  const [metadata, setMetadata] = useState<TrackMetadata>(DEFAULT_METADATA);
  const [rawText, setRawText] = useState("");
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  const [unisonIdentity, setUnisonIdentity] = useState<UnisonIdentity | null>(
    null
  );
  const [syncedHistory, setSyncedHistory] = useState<SyncedSongRecord[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fetchingProvider, setFetchingProvider] = useState<
    "auto" | "plain" | "lrclib" | "unison" | "lrcred" | null
  >(null);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [draftReady, setDraftReady] = useState(false);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  const handlePlayerError = useCallback(
    (code: number) => {
      const messages: Record<number, string> = {
        2: "YouTube rejected the request. Try another track.",
        5: "The YouTube player hit an HTML5 error. Reload or pick another track.",
        100: "This video is unavailable. Pick another track.",
        101: "This video can't be embedded. Pick another track.",
        150: "This video can't be embedded. Pick another track.",
      };
      showToast(
        "error",
        messages[code] ?? "YouTube playback failed. Try another track."
      );
    },
    [showToast]
  );

  // Load saved Unison identity & draft from localStorage on mount.
  // `draftReady` prevents the auto-save effect below from overwriting the saved
  // draft with the initial empty state before it has been read.
  /* eslint-disable react-hooks/set-state-in-effect -- one-time hydration from localStorage */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hasUrlTrack = Boolean(params.get("v") || params.get("q"));

    try {
      const savedId = localStorage.getItem(UNISON_STORAGE_KEY);
      if (savedId) {
        setUnisonIdentity(JSON.parse(savedId) as UnisonIdentity);
      }
      const savedHistory = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (savedHistory) {
        const parsedHist = JSON.parse(savedHistory) as SyncedSongRecord[];
        if (Array.isArray(parsedHist)) setSyncedHistory(parsedHist);
      }
      if (!hasUrlTrack) {
        const savedDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (savedDraft) {
          const parsed = JSON.parse(savedDraft) as {
            metadata?: TrackMetadata;
            rawText?: string;
          };
          if (parsed.metadata) setMetadata(parsed.metadata);
          if (typeof parsed.rawText === "string") {
            setRawText(parsed.rawText);
            setLines(parseLyricsText(parsed.rawText));
          }
        }
      }
    } catch {
      // ignore corrupted localStorage
    } finally {
      setDraftReady(true);
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Global P / K shortcut for instant Play/Pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === "KeyP" || e.code === "KeyK") {
        e.preventDefault();
        playerRef.current?.togglePlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen]);

  // Auto-save draft to localStorage
  useEffect(() => {
    if (!draftReady) return;
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ metadata, rawText })
      );
    } catch {
      // ignore quota errors
    }
  }, [metadata, rawText, draftReady]);

  // On phones, bring the studio section into view when switching tabs.
  useEffect(() => {
    if (!tabMountedRef.current) {
      tabMountedRef.current = true;
      return;
    }
    if (typeof window === "undefined" || window.innerWidth >= 1024) return;
    workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [tab]);

  const handleRecordSynced = useCallback(
    (provider: "lrclib" | "unison", lrc: string) => {
      setSyncedHistory((prev) => {
        const key = `${metadata.trackName.trim().toLowerCase()}::${metadata.artistName.trim().toLowerCase()}`;
        const existing = prev.find(
          (item) =>
            `${item.trackName.toLowerCase()}::${item.artistName.toLowerCase()}` ===
            key
        );
        const nextItem: SyncedSongRecord = {
          id: existing?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          trackName: metadata.trackName.trim(),
          artistName: metadata.artistName.trim(),
          albumName: metadata.albumName.trim(),
          duration: Math.round(metadata.duration || 0),
          videoId: metadata.videoId.trim(),
          thumbnailUrl: metadata.thumbnailUrl,
          providers: existing
            ? Array.from(new Set([...existing.providers, provider]))
            : [provider],
          syncedAt: new Date().toISOString(),
          lrc,
        };
        const updated = [
          nextItem,
          ...prev.filter((item) => item.id !== nextItem.id),
        ].slice(0, 50);
        try {
          localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
    },
    [metadata]
  );

  const handleLoadHistoryItem = useCallback(
    (item: SyncedSongRecord) => {
      setMetadata({
        videoId: item.videoId,
        trackName: item.trackName,
        artistName: item.artistName,
        albumName: item.albumName,
        duration: item.duration,
        thumbnailUrl: item.thumbnailUrl,
      });
      const parsedLines = parseLyricsText(item.lrc);
      setLines(parsedLines);
      setRawText(item.lrc);
      setTab("sync");
      showToast("success", `Loaded "${item.trackName}" from history.`);
    },
    [showToast]
  );

  const handleDeleteHistoryItem = useCallback((id: string) => {
    setSyncedHistory((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  }, []);

  const handleSaveUnisonIdentity = (identity: UnisonIdentity | null) => {
    setUnisonIdentity(identity);
    try {
      if (identity) {
        localStorage.setItem(UNISON_STORAGE_KEY, JSON.stringify(identity));
      } else {
        localStorage.removeItem(UNISON_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  };

  const handleRawTextChange = (next: string) => {
    setRawText(next);
    setLines(parseLyricsText(next));
  };

  const handleLinesUpdate = useCallback((nextLines: LyricLine[]) => {
    setLines(nextLines);
    const hasAnyTime = nextLines.some((l) => l.timeMs !== null);
    if (hasAnyTime) {
      // Preserve both synced and unsynced lines cleanly in rawText
      setRawText(
        nextLines
          .map((l) =>
            l.timeMs !== null ? serializeToLrc([l]) : l.text
          )
          .join("\n")
      );
    } else {
      setRawText(serializeToPlain(nextLines));
    }
  }, []);

  const handleFetchExisting = useCallback(
    async (
      provider: "auto" | "plain" | "lrclib" | "unison" | "lrcred",
      overrideMeta?: TrackMetadata
    ) => {
      const targetMeta = overrideMeta ?? metadata;
      setFetchingProvider(provider);
      try {
        const url =
          provider === "auto" || provider === "plain"
            ? `/api/providers/auto?videoId=${encodeURIComponent(
                targetMeta.videoId
              )}&trackName=${encodeURIComponent(
                targetMeta.trackName
              )}&artistName=${encodeURIComponent(
                targetMeta.artistName
              )}&albumName=${encodeURIComponent(
                targetMeta.albumName
              )}&duration=${targetMeta.duration}&prefer=${
                provider === "plain" ? "plain" : "synced"
              }`
            : provider === "lrclib"
              ? `/api/providers/lrclib?trackName=${encodeURIComponent(
                  targetMeta.trackName
                )}&artistName=${encodeURIComponent(
                  targetMeta.artistName
                )}&albumName=${encodeURIComponent(
                  targetMeta.albumName
                )}&duration=${targetMeta.duration}`
              : provider === "lrcred"
                ? `/api/providers/lrcred?trackName=${encodeURIComponent(
                    targetMeta.trackName
                  )}&artistName=${encodeURIComponent(
                    targetMeta.artistName
                  )}&duration=${targetMeta.duration}`
                : `/api/providers/unison?videoId=${encodeURIComponent(
                    targetMeta.videoId
                  )}`;

        const res = await fetch(url);
        const data = (await res.json()) as ProviderFetchResult & {
          source?: string;
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || `Failed to fetch from ${provider}`);
        }

        if (!data.found) {
          const providerLabel =
            provider === "lrcred" ? "lrc.red" : provider.toUpperCase();
          showToast(
            "error",
            provider === "auto"
              ? "No lyrics found on Unison, LRCLIB, lrc.red, NetEase, or lyrics.ovh."
              : `No existing lyrics found on ${providerLabel} for this track.`
          );
          return;
        }

        let loadedLines: LyricLine[] = [];
        if (data.format === "ttml" && data.syncedLyrics) {
          loadedLines = parseTtmlToLines(data.syncedLyrics);
        } else if (data.syncedLyrics) {
          loadedLines = parseLyricsText(data.syncedLyrics);
        } else if (data.plainLyrics) {
          loadedLines = parseLyricsText(data.plainLyrics);
        }

        if (loadedLines.length === 0) {
          showToast("error", "Fetched lyrics were empty.");
          return;
        }

        handleLinesUpdate(loadedLines);
        const sourceLabel = (data.source ?? provider).toUpperCase();
        const isSynced = loadedLines.some((l) => l.timeMs !== null);
        showToast(
          "success",
          `Loaded ${loadedLines.length} ${isSynced ? "synced" : "plain"} lines from ${sourceLabel}!`
        );
        setTab("sync");
      } catch (err) {
        showToast(
          "error",
          err instanceof Error ? err.message : "Failed to fetch lyrics"
        );
      } finally {
        setFetchingProvider(null);
      }
    },
    [metadata, showToast, handleLinesUpdate]
  );

  const handleSelectTrack = useCallback(
    async (track: SearchResult) => {
      const nextMeta: TrackMetadata = {
        videoId: track.videoId,
        trackName: track.trackName,
        artistName: track.artistName,
        albumName: track.albumName,
        duration: track.duration,
        thumbnailUrl: track.thumbnailUrl,
      };
      setMetadata(nextMeta);
      try {
        const raw = localStorage.getItem(TASTE_STORAGE_KEY);
        const prev = raw
          ? (JSON.parse(raw) as { videoIds?: string[]; artists?: string[] })
          : {};
        const videoIds = Array.from(
          new Set([nextMeta.videoId, ...(prev.videoIds ?? [])].filter(Boolean))
        ).slice(0, 15);
        const artists = Array.from(
          new Set(
            [
              nextMeta.artistName.split(",")[0]?.trim(),
              ...(prev.artists ?? []),
            ].filter(Boolean)
          )
        ).slice(0, 15);
        localStorage.setItem(
          TASTE_STORAGE_KEY,
          JSON.stringify({ videoIds, artists })
        );
      } catch {
        // ignore
      }
      await handleFetchExisting("auto", nextMeta);
    },
    [handleFetchExisting]
  );

  const handleSelectUnsyncedSong = useCallback(
    async (song: UnsyncedCandidate) => {
      // Load the unsynced lyrics immediately
      const loadedLines = parseLyricsText(song.plainLyrics);
      handleLinesUpdate(loadedLines);

      // Use videoId directly if YTM recommendation provided it, else look it up
      let videoId = song.videoId ?? "";
      let thumbnailUrl = song.thumbnailUrl;
      if (!videoId) {
        try {
          const res = await fetch(
            `/api/ytm/search?q=${encodeURIComponent(
              `${song.trackName} ${song.artistName}`
            )}`
          );
          const data = await res.json();
          const match = (data.results ?? [])[0] as SearchResult | undefined;
          if (match) {
            videoId = match.videoId;
            thumbnailUrl = match.thumbnailUrl;
          }
        } catch {
          // still load metadata & lyrics even if YTM lookup fails
        }
      }

      setMetadata({
        videoId,
        trackName: song.trackName,
        artistName: song.artistName,
        albumName: song.albumName,
        duration: song.duration,
        thumbnailUrl,
      });

      setTab("sync");
      showToast(
        "success",
        videoId
          ? `Loaded "${song.trackName}" (${loadedLines.length} unsynced lines) — ready to tap-to-sync!`
          : `Loaded lyrics for "${song.trackName}" (paste a YT link if audio didn't match).`
      );
    },
    [showToast, handleLinesUpdate]
  );

  // Auto-load ?v=<videoId> or ?q=<query> when launched from YouTube Music bookmarklet
  useEffect(() => {
    if (autoLoadedFromUrlRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const v = params.get("v")?.trim();
    const q = params.get("q")?.trim();
    if (!v && !q) return;
    autoLoadedFromUrlRef.current = true;

    const endpoint = v
      ? `/api/ytm/search?videoId=${encodeURIComponent(v)}`
      : `/api/ytm/search?q=${encodeURIComponent(q!)}`;

    fetch(endpoint)
      .then((r) => r.json())
      .then((data) => {
        const first = (data.results ?? [])[0] as SearchResult | undefined;
        if (first) {
          handleSelectTrack(first);
        }
      })
      .catch(() => {
        // ignore URL auto-load errors
      });
  }, [handleSelectTrack]);

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#08090d] text-zinc-100">
      {/* Better-Lyrics-style Ambient Blurred Album Art Glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        {metadata.thumbnailUrl ? (
          <img
            src={metadata.thumbnailUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full scale-125 object-cover opacity-20 blur-[110px] saturate-150 transition-opacity duration-700"
          />
        ) : (
          <div className="absolute -top-40 left-1/4 h-[520px] w-[520px] rounded-full bg-violet-600/15 blur-[140px]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#08090d]/70 via-[#08090d]/85 to-[#08090d]" />
      </div>

      {/* Header */}
      <header className="relative z-20 border-b border-white/[0.07] bg-black/30 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-lg shadow-violet-500/25">
              <Music className="h-4 w-4 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-white">
                LyricSync Studio
              </h1>
              <p className="text-[11px] text-zinc-400">
                YouTube Music + LRCLIB + Unison
              </p>
            </div>
          </div>

          {/* Studio Mode Switcher */}
          <nav className="order-3 flex w-full items-center justify-between rounded-xl border border-white/10 bg-black/40 p-1 sm:order-none sm:w-auto">
            <button
              type="button"
              onClick={() => setTab("write")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:flex-none sm:px-3 ${
                tab === "write"
                  ? "bg-white text-zinc-950 shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span className="sm:hidden">Write</span>
              <span className="hidden sm:inline">1. Write / Paste</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("sync")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:flex-none sm:px-3 ${
                tab === "sync"
                  ? "bg-white text-zinc-950 shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span className="sm:hidden">Tap Sync</span>
              <span className="hidden sm:inline">2. Tap-to-Sync</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("preview")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:flex-none sm:px-3 ${
                tab === "preview"
                  ? "bg-white text-zinc-950 shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="sm:hidden">Publish</span>
              <span className="hidden sm:inline">3. Preview & Publish</span>
            </button>
          </nav>

          {/* Unison Account Button */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
              unisonIdentity
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            {unisonIdentity ? "Unison Connected" : "Unison Account"}
          </button>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 bottom-20 z-50 flex items-center gap-2 rounded-xl border border-white/15 bg-zinc-900/95 px-4 py-3 text-xs font-medium text-white shadow-2xl backdrop-blur-xl sm:inset-x-auto sm:right-5 sm:max-w-sm lg:bottom-5"
        >
          {toast.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <main className="relative z-10 mx-auto grid max-w-7xl gap-5 px-3 py-4 pb-24 sm:px-6 sm:py-6 lg:grid-cols-[390px_1fr] lg:pb-6">
        <TrackSidebar
          playerRef={playerRef}
          metadata={metadata}
          onMetadataChange={setMetadata}
          currentTimeMs={currentTimeMs}
          isPlaying={isPlaying}
          playbackRate={playbackRate}
          onPlaybackRateChange={setPlaybackRate}
          onTimeUpdate={setCurrentTimeMs}
          onPlayingChange={setIsPlaying}
          onFetchExisting={handleFetchExisting}
          fetchingProvider={fetchingProvider}
          onSelectTrack={handleSelectTrack}
          onSelectUnsyncedSong={handleSelectUnsyncedSong}
          onPlayerError={handlePlayerError}
        />

        <section
          ref={workspaceRef}
          className="min-w-0 overflow-x-clip rounded-2xl border border-white/10 bg-white/[0.03] p-3 backdrop-blur-xl sm:p-5"
        >
          {tab === "write" && (
            <WriteTab
              rawText={rawText}
              onChangeRawText={handleRawTextChange}
              onGoToSync={() => setTab("sync")}
            />
          )}

          {tab === "sync" && (
            <SyncTab
              lines={lines}
              metadata={metadata}
              currentTimeMs={currentTimeMs}
              isPlaying={isPlaying}
              onUpdateLines={handleLinesUpdate}
              onSeekToMs={(ms, autoPlay = true) =>
                playerRef.current?.seekTo(ms / 1000, autoPlay)
              }
              onTogglePlay={() => playerRef.current?.togglePlay()}
              getExactTimeMs={() =>
                playerRef.current?.getCurrentTimeMs() ?? currentTimeMs
              }
            />
          )}

          {tab === "preview" && (
            <PreviewPublishTab
              lines={lines}
              metadata={metadata}
              currentTimeMs={currentTimeMs}
              unisonIdentity={unisonIdentity}
              syncedHistory={syncedHistory}
              onRecordSynced={handleRecordSynced}
              onLoadHistoryItem={handleLoadHistoryItem}
              onDeleteHistoryItem={handleDeleteHistoryItem}
              onSeekToMs={(ms) => playerRef.current?.seekTo(ms / 1000, true)}
              onOpenUnisonSettings={() => setSettingsOpen(true)}
            />
          )}
        </section>
      </main>

      {/* Sticky Mobile Transport Bar */}
      {metadata.videoId && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-zinc-950/95 px-3 pt-2.5 pb-[calc(0.625rem_+_env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden">
          <div className="mx-auto flex max-w-lg items-center gap-2">
            <PlayPauseButton
              isPlaying={isPlaying}
              onClick={() => playerRef.current?.togglePlay()}
              size="sm"
            />

            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
              {MOBILE_SEEK_STEPS.map((step) => (
                <SeekButton
                  key={step}
                  step={step}
                  size="sm"
                  onSeek={(delta) => {
                    const baseMs =
                      playerRef.current?.getCurrentTimeMs() ?? currentTimeMs;
                    playerRef.current?.seekTo(baseMs / 1000 + delta);
                  }}
                />
              ))}
            </div>

            <span className="shrink-0 font-mono text-[11px] text-violet-300">
              [{formatLrcTime(currentTimeMs)}]
            </span>
          </div>
        </div>
      )}

      <UnisonSettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        identity={unisonIdentity}
        onSaveIdentity={handleSaveUnisonIdentity}
      />
    </div>
  );
}
