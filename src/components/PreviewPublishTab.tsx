"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Globe,
  KeyRound,
  Loader2,
  Send,
  AlertCircle,
  CheckCircle2,
  SearchCheck,
  History,
  Trash2,
} from "lucide-react";
import {
  LyricLine,
  SyncedSongRecord,
  TrackMetadata,
  UnisonIdentity,
} from "@/types/lyrics";
import { findActiveLineIndex, serializeToLrc, serializeToPlain } from "@/lib/lrc";
import { solveLrclibChallenge } from "@/lib/pow-solver";
import { createUnisonSignedBody } from "@/lib/unison-crypto";

interface PreviewPublishTabProps {
  lines: LyricLine[];
  metadata: TrackMetadata;
  currentTimeMs: number;
  unisonIdentity: UnisonIdentity | null;
  syncedHistory: SyncedSongRecord[];
  onRecordSynced: (provider: "lrclib" | "unison", lrc: string) => void;
  onLoadHistoryItem: (item: SyncedSongRecord) => void;
  onDeleteHistoryItem: (id: string) => void;
  onSeekToMs: (ms: number) => void;
  onOpenUnisonSettings: () => void;
}

interface ProviderState {
  status: "idle" | "working" | "success" | "error";
  message?: string;
}

function PublishStatus({ state }: { state: ProviderState }) {
  if (state.status === "idle") return null;
  return (
    <div
      className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
        state.status === "success"
          ? "bg-emerald-500/10 text-emerald-300"
          : state.status === "error"
            ? "bg-rose-500/10 text-rose-300"
            : "bg-white/5 text-zinc-300"
      }`}
    >
      {state.status === "success" && (
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      )}
      {state.status === "error" && (
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      )}
      {state.status === "working" && (
        <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
      )}
      <span>{state.message}</span>
    </div>
  );
}

export function PreviewPublishTab({
  lines,
  metadata,
  currentTimeMs,
  unisonIdentity,
  syncedHistory,
  onRecordSynced,
  onLoadHistoryItem,
  onDeleteHistoryItem,
  onSeekToMs,
  onOpenUnisonSettings,
}: PreviewPublishTabProps) {
  const [copied, setCopied] = useState(false);
  const [showRawLrc, setShowRawLrc] = useState(false);
  const [lrclibState, setLrclibState] = useState<ProviderState>({
    status: "idle",
  });
  const [unisonState, setUnisonState] = useState<ProviderState>({
    status: "idle",
  });
  const [verifyingLrclib, setVerifyingLrclib] = useState(false);
  const [verifyingUnison, setVerifyingUnison] = useState(false);
  const [historyCheck, setHistoryCheck] = useState<
    Record<string, { status: "checking" | "synced" | "plain" | "missing"; label: string }>
  >({});

  const activePreviewRef = useRef<HTMLButtonElement>(null);
  const previewListRef = useRef<HTMLDivElement>(null);

  const syncedLines = useMemo(
    () =>
      lines
        .filter((l) => l.timeMs !== null)
        .sort((a, b) => a.timeMs! - b.timeMs!),
    [lines]
  );

  const lrcOutput = useMemo(() => serializeToLrc(syncedLines), [syncedLines]);
  const plainOutput = useMemo(() => serializeToPlain(lines), [lines]);

  // Find active line index in syncedLines
  const activeSyncedIndex = useMemo(
    () => findActiveLineIndex(syncedLines, currentTimeMs),
    [syncedLines, currentTimeMs]
  );

  useEffect(() => {
    const container = previewListRef.current;
    const el = activePreviewRef.current;
    if (!container || !el) return;
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const elTop = elRect.top - containerRect.top + container.scrollTop;
    container.scrollTo({
      top: Math.max(0, elTop - (container.clientHeight - elRect.height) / 2),
      behavior: "smooth",
    });
  }, [activeSyncedIndex]);

  const handleCopyLrc = async () => {
    const text = lrcOutput || plainOutput;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable (e.g. insecure context) - ignore silently.
    }
  };

  const handleDownloadLrc = () => {
    const content = lrcOutput || plainOutput;
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName =
      `${metadata.artistName || "artist"} - ${metadata.trackName || "track"}`
        .replace(/[/\\?%*:|"<>]/g, "_")
        .trim();
    a.href = url;
    a.download = `${safeName}.${lrcOutput ? "lrc" : "txt"}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePublishLrclib = async () => {
    if (!metadata.trackName.trim() || !metadata.artistName.trim()) {
      setLrclibState({
        status: "error",
        message: "Track Name and Artist Name are required.",
      });
      return;
    }
    if (!metadata.duration || metadata.duration <= 0) {
      setLrclibState({
        status: "error",
        message: "A track duration is required. Load the track or enter it in the sidebar.",
      });
      return;
    }

    setLrclibState({ status: "working", message: "Requesting challenge..." });

    try {
      const challengeRes = await fetch("/api/providers/lrclib/challenge", {
        method: "POST",
      });
      const challengeData = await challengeRes.json();
      if (!challengeRes.ok || !challengeData.prefix || !challengeData.target) {
        throw new Error(challengeData.error || "Failed to get challenge");
      }

      setLrclibState({
        status: "working",
        message: "Solving Proof-of-Work in browser...",
      });

      const nonce = await solveLrclibChallenge(
        challengeData.prefix,
        challengeData.target,
        (attempts) => {
          setLrclibState({
            status: "working",
            message: `Solving Proof-of-Work (${attempts.toLocaleString()} hashes)...`,
          });
        }
      );

      setLrclibState({ status: "working", message: "Publishing to LRCLIB..." });

      const publishRes = await fetch("/api/providers/lrclib/publish", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Publish-Token": `${challengeData.prefix}:${nonce}`,
        },
        body: JSON.stringify({
          trackName: metadata.trackName.trim(),
          artistName: metadata.artistName.trim(),
          albumName: metadata.albumName.trim() || metadata.trackName.trim(),
          duration: Math.max(1, Math.round(metadata.duration)),
          plainLyrics: plainOutput,
          syncedLyrics: lrcOutput || undefined,
        }),
      });

      const publishData = await publishRes.json();
      if (!publishRes.ok) {
        throw new Error(publishData.error || "LRCLIB publish failed");
      }

      onRecordSynced("lrclib", lrcOutput || plainOutput);
      setLrclibState({
        status: "working",
        message: "Published! Verifying live on LRCLIB...",
      });

      // Verify LRCLIB actually has the song live
      await handleVerifyLrclib(true);
    } catch (err) {
      setLrclibState({
        status: "error",
        message: err instanceof Error ? err.message : "LRCLIB publish failed",
      });
    }
  };

  const handleVerifyLrclib = async (fromPublish = false) => {
    if (!metadata.trackName.trim() || !metadata.artistName.trim()) {
      setLrclibState({
        status: "error",
        message: "Track Name and Artist Name are required to check LRCLIB.",
      });
      return;
    }
    setVerifyingLrclib(true);
    try {
      const params = new URLSearchParams({
        trackName: metadata.trackName.trim(),
        artistName: metadata.artistName.trim(),
        albumName: metadata.albumName.trim(),
        duration: String(Math.round(metadata.duration || 0)),
      });
      const res = await fetch(`/api/providers/lrclib?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.found && data.syncedLyrics) {
        const lineCount = String(data.syncedLyrics)
          .split("\n")
          .filter((l: string) => l.trim()).length;
        setLrclibState({
          status: "success",
          message: fromPublish
            ? `Confirmed live on LRCLIB! (${lineCount} synced lines)`
            : `Live on LRCLIB: Synced (${lineCount} lines)`,
        });
      } else if (res.ok && data.found && data.plainLyrics) {
        setLrclibState({
          status: fromPublish ? "error" : "success",
          message: fromPublish
            ? "LRCLIB only shows plain lyrics — check duration/album match and retry."
            : "Found on LRCLIB (plain unsynced only).",
        });
      } else {
        setLrclibState({
          status: "error",
          message: fromPublish
            ? "Published, but LRCLIB hasn't indexed it yet (try Verify in a few seconds)."
            : "Not found on LRCLIB yet.",
        });
      }
    } catch {
      setLrclibState({
        status: "error",
        message: "Could not reach LRCLIB to verify.",
      });
    } finally {
      setVerifyingLrclib(false);
    }
  };

  const handleVerifyUnison = async () => {
    if (!metadata.videoId.trim()) {
      setUnisonState({
        status: "error",
        message: "A YouTube Video ID is required to check Unison.",
      });
      return;
    }
    setVerifyingUnison(true);
    try {
      const res = await fetch(
        `/api/providers/unison?videoId=${encodeURIComponent(metadata.videoId.trim())}`
      );
      const data = await res.json();
      if (res.ok && data.found) {
        setUnisonState({
          status: "success",
          message: `Live on Unison (${data.format ?? "lrc"})!`,
        });
      } else {
        setUnisonState({
          status: "error",
          message: "Not found on Unison for this Video ID yet.",
        });
      }
    } catch {
      setUnisonState({
        status: "error",
        message: "Could not reach Unison to verify.",
      });
    } finally {
      setVerifyingUnison(false);
    }
  };

  const checkHistoryItem = async (item: SyncedSongRecord) => {
    setHistoryCheck((prev) => ({
      ...prev,
      [item.id]: { status: "checking", label: "Checking..." },
    }));
    try {
      const params = new URLSearchParams({
        trackName: item.trackName,
        artistName: item.artistName,
        albumName: item.albumName,
        duration: String(item.duration || 0),
      });
      const res = await fetch(`/api/providers/lrclib?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.found && data.syncedLyrics) {
        setHistoryCheck((prev) => ({
          ...prev,
          [item.id]: { status: "synced", label: "Live Synced" },
        }));
      } else if (res.ok && data.found) {
        setHistoryCheck((prev) => ({
          ...prev,
          [item.id]: { status: "plain", label: "Plain Only" },
        }));
      } else {
        setHistoryCheck((prev) => ({
          ...prev,
          [item.id]: { status: "missing", label: "Not Found" },
        }));
      }
    } catch {
      setHistoryCheck((prev) => ({
        ...prev,
        [item.id]: { status: "missing", label: "Check Failed" },
      }));
    }
  };

  const handlePublishUnison = async () => {
    if (!unisonIdentity) {
      onOpenUnisonSettings();
      return;
    }
    if (!metadata.videoId.trim()) {
      setUnisonState({
        status: "error",
        message: "A YouTube Music Video ID is required for Unison.",
      });
      return;
    }
    if (!metadata.trackName.trim() || !metadata.artistName.trim()) {
      setUnisonState({
        status: "error",
        message: "Track name and artist name are required.",
      });
      return;
    }
    if (
      !metadata.duration ||
      metadata.duration < 1 ||
      metadata.duration > 3600
    ) {
      setUnisonState({
        status: "error",
        message: "A track duration between 1 s and 1 h is required.",
      });
      return;
    }
    if (!lrcOutput && !plainOutput) {
      setUnisonState({
        status: "error",
        message: "Add lyrics before submitting.",
      });
      return;
    }

    setUnisonState({ status: "working", message: "Signing with your key..." });

    try {
      const isSynced = Boolean(lrcOutput);
      // The signed envelope *is* the request body - Unison lifts the action
      // fields out of payload after verifying the signature.
      const signedBody = await createUnisonSignedBody(unisonIdentity, {
        videoId: metadata.videoId.trim(),
        song: metadata.trackName.trim(),
        artist: metadata.artistName.trim(),
        album: metadata.albumName.trim() || undefined,
        duration: Math.round(metadata.duration),
        lyrics: isSynced ? lrcOutput : plainOutput,
        format: isSynced ? "lrc" : "plain",
        syncType: isSynced ? "linesync" : "none",
      });

      setUnisonState({ status: "working", message: "Submitting to Unison..." });

      const res = await fetch("/api/providers/unison/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(signedBody),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unison submission failed");
      }

      const submittedId = (data as { data?: { id?: number } })?.data?.id;
      onRecordSynced("unison", lrcOutput || plainOutput);
      setUnisonState({
        status: "success",
        message: submittedId
          ? `Submitted to Unison (#${submittedId})!`
          : "Submitted to Unison successfully!",
      });
    } catch (err) {
      setUnisonState({
        status: "error",
        message: err instanceof Error ? err.message : "Unison submission failed",
      });
    }
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Better-Lyrics-style Karaoke Preview */}
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-black/50 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 truncate text-xs font-semibold tracking-wider text-zinc-400 uppercase">
            {showRawLrc ? "Raw LRC Output" : "Better Lyrics Live Preview"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRawLrc((v) => !v)}
              className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-300 transition hover:bg-white/10"
            >
              {showRawLrc ? "Karaoke View" : "Raw LRC"}
            </button>
            <button
              type="button"
              onClick={handleCopyLrc}
              disabled={!lrcOutput && !plainOutput}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-300 transition hover:bg-white/10 disabled:opacity-40"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              onClick={handleDownloadLrc}
              disabled={!lrcOutput && !plainOutput}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-300 transition hover:bg-white/10 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              .lrc
            </button>
          </div>
        </div>

        {showRawLrc ? (
          <pre className="h-64 overflow-y-auto rounded-xl bg-black/60 p-4 font-mono text-xs leading-6 text-zinc-200">
            {lrcOutput || plainOutput || "No lyrics yet."}
          </pre>
        ) : (
          <div
            ref={previewListRef}
            className="flex h-64 flex-col gap-3 overflow-y-auto px-2 py-8"
          >
            {syncedLines.length === 0 ? (
              <p className="m-auto text-center text-sm text-zinc-500">
                No synced lines yet. Tap lines in the Tap-to-Sync tab to preview
                live playback.
              </p>
            ) : (
              syncedLines.map((line, idx) => {
                const isCurrent = idx === activeSyncedIndex;
                const isPast = idx < activeSyncedIndex;
                return (
                  <button
                    key={line.id}
                    ref={isCurrent ? activePreviewRef : undefined}
                    type="button"
                    onClick={() => onSeekToMs(line.timeMs!)}
                    className={`text-left text-xl leading-snug font-semibold transition-all duration-300 sm:text-2xl ${
                      isCurrent
                        ? "scale-[1.02] text-white drop-shadow-[0_0_16px_rgba(255,255,255,0.35)]"
                        : isPast
                          ? "text-zinc-500/70 hover:text-zinc-300"
                          : "text-zinc-400/80 hover:text-zinc-200"
                    }`}
                  >
                    {line.text || "♪"}
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Publish Cards */}
      <div className="grid gap-3 md:grid-cols-2">
        {/* LRCLIB Card */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-sky-400" />
                <h4 className="text-sm font-semibold text-white">LRCLIB</h4>
              </div>
              <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                No Account Needed
              </span>
            </div>
            <p className="mt-1.5 text-xs text-zinc-400">
              Publishes or updates synced & plain lyrics anonymously via
              Proof-of-Work.
            </p>
          </div>

          <div className="mt-4 space-y-2">
            <PublishStatus state={lrclibState} />

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handlePublishLrclib}
                disabled={lrclibState.status === "working" || (!lrcOutput && !plainOutput)}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-sky-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {lrclibState.status === "working" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Publish / Update
              </button>
              <button
                type="button"
                onClick={() => handleVerifyLrclib(false)}
                disabled={verifyingLrclib || !metadata.trackName.trim()}
                title="Check if this song is live on LRCLIB"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-40"
              >
                {verifyingLrclib ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <SearchCheck className="h-3.5 w-3.5 text-sky-400" />
                )}
                Verify
              </button>
            </div>
          </div>
        </div>

        {/* Unison Card */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-violet-400" />
                <h4 className="text-sm font-semibold text-white">Unison</h4>
              </div>
              <button
                type="button"
                onClick={onOpenUnisonSettings}
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
                  unisonIdentity
                    ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                    : "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                }`}
              >
                {unisonIdentity ? "Identity Ready" : "Connect Account"}
              </button>
            </div>
            <p className="mt-1.5 text-xs text-zinc-400">
              Submits synced LRC directly to{" "}
              <code className="text-zinc-300">unison.betterlyrics.org</code> for
              this YouTube Music Video ID.
            </p>
          </div>

          <div className="mt-4 space-y-2">
            <PublishStatus state={unisonState} />

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handlePublishUnison}
                disabled={unisonState.status === "working" || (!lrcOutput && !plainOutput)}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {unisonState.status === "working" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {unisonIdentity ? "Submit to Unison" : "Connect Account"}
              </button>
              <button
                type="button"
                onClick={handleVerifyUnison}
                disabled={verifyingUnison || !metadata.videoId.trim()}
                title="Check if this song is live on Unison"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-40"
              >
                {verifyingUnison ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <SearchCheck className="h-3.5 w-3.5 text-violet-400" />
                )}
                Verify
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* My Synced Songs History & Live Check */}
      {syncedHistory.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="mb-3 flex items-center gap-2">
            <History className="h-4 w-4 text-emerald-400" />
            <h4 className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
              My Synced Songs ({syncedHistory.length})
            </h4>
          </div>
          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {syncedHistory.map((item) => {
              const check = historyCheck[item.id];
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-black/40 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-white">
                      {item.trackName}
                    </p>
                    <p className="truncate text-[11px] text-zinc-400">
                      {item.artistName} •{" "}
                      {item.providers.map((p) => p.toUpperCase()).join(" + ")}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {check && (
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                          check.status === "synced"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : check.status === "plain"
                              ? "bg-amber-500/15 text-amber-300"
                              : check.status === "missing"
                                ? "bg-rose-500/15 text-rose-300"
                                : "bg-white/10 text-zinc-300"
                        }`}
                      >
                        {check.label}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => checkHistoryItem(item)}
                      disabled={check?.status === "checking"}
                      className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] text-zinc-200 transition hover:bg-white/10"
                    >
                      Check LRCLIB
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadHistoryItem(item)}
                      className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-medium text-white transition hover:bg-white/20"
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteHistoryItem(item.id)}
                      title="Remove from history"
                      className="rounded-lg p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
