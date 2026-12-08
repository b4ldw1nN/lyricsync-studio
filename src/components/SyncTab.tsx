"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronsDown,
  Pencil,
  Play,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { LyricLine, TrackMetadata } from "@/types/lyrics";
import { findActiveLineIndex, formatLrcTime, parseLrcTime } from "@/lib/lrc";
import { PlayPauseButton } from "@/components/PlayerControls";

interface SyncTabProps {
  lines: LyricLine[];
  metadata: TrackMetadata;
  currentTimeMs: number;
  isPlaying: boolean;
  onUpdateLines: (next: LyricLine[]) => void;
  onSeekToMs: (ms: number, autoPlay?: boolean) => void;
  onTogglePlay: () => void;
  getExactTimeMs: () => number;
}

interface HistoryEntry {
  lines: LyricLine[];
  activeIndex: number;
}

/** Fine-tuning steps shown inside an opened line. */
const FINE_NUDGE_STEPS = [-250, -100, 100, 250] as const;
/** Coarse steps for shifting every timestamp at once. */
const SHIFT_ALL_STEPS = [-500, -250, 250, 500] as const;
const OFFSET_OPTIONS = [0, 80, 120, 180, 250] as const;
const MAX_HISTORY = 50;

function formatSeconds(ms: number): string {
  return `${ms > 0 ? "+" : ""}${ms / 1000} s`;
}

function formatDelta(ms: number): string {
  const sign = ms >= 0 ? "+" : "-";
  return `${sign}${(Math.abs(ms) / 1000).toFixed(2)}s`;
}

/** Short vibration on supported phones; silently ignored elsewhere. */
function hapticTick(durationMs = 8) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    navigator.vibrate(durationMs);
  } catch {
    // ignore
  }
}

export function SyncTab({
  lines,
  metadata,
  currentTimeMs,
  isPlaying,
  onUpdateLines,
  onSeekToMs,
  onTogglePlay,
  getExactTimeMs,
}: SyncTabProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [adjustMode, setAdjustMode] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [timeDraftState, setTimeDraftState] = useState<{
    lineId: string;
    baseTimeMs: number | null;
    value: string;
  } | null>(null);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [reactionOffsetMs, setReactionOffsetMs] = useState(120);
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);
  const [stampFlashId, setStampFlashId] = useState<string | null>(null);
  const stampFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRowRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const clampedActiveIndex =
    lines.length > 0 ? Math.min(activeIndex, lines.length - 1) : 0;
  const syncedCount = lines.filter((l) => l.timeMs !== null).length;
  const expandedLine = lines.find((l) => l.id === expandedId) ?? null;
  const playingIndex = isPlaying
    ? findActiveLineIndex(lines, currentTimeMs)
    : -1;

  // Keep the highlighted / opened line in view while tapping. Only the line
  // list scrolls - the page around it stays put.
  useEffect(() => {
    const container = listRef.current;
    const el = activeRowRef.current;
    if (!container || !el) return;

    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduceMotion ? "auto" : "smooth";

    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const elTop = elRect.top - containerRect.top + container.scrollTop;
    const elBottom = elTop + elRect.height;
    const viewTop = container.scrollTop;

    if (adjustMode && expandedId) {
      container.scrollTo({
        top: Math.max(0, elTop - (container.clientHeight - elRect.height) / 2),
        behavior,
      });
    } else {
      // Keep the active line in an upper-middle band. Once it reaches roughly
      // the 4th-5th visible line (~60% of the viewport) start following it,
      // instead of waiting until it hits the very bottom.
      const upperBound = viewTop + container.clientHeight * 0.2;
      const lowerBound = viewTop + container.clientHeight * 0.6;
      if (elBottom > lowerBound || elTop < upperBound) {
        container.scrollTo({
          top: Math.max(0, elTop - container.clientHeight * 0.38),
          behavior,
        });
      }
    }
  }, [clampedActiveIndex, expandedId, adjustMode]);

  useEffect(() => {
    return () => {
      if (stampFlashTimerRef.current) clearTimeout(stampFlashTimerRef.current);
    };
  }, []);

  const expandedTimeMs = expandedLine?.timeMs ?? null;
  // Derive the input value instead of syncing it with an effect: typing is kept
  // in local state, but it is discarded automatically when the underlying
  // timestamp changes (stamp, nudge, undo, ...).
  const timeDraft =
    timeDraftState &&
    timeDraftState.lineId === expandedId &&
    timeDraftState.baseTimeMs === expandedTimeMs
      ? timeDraftState.value
      : expandedTimeMs !== null
        ? formatLrcTime(expandedTimeMs)
        : "";

  const commitLines = useCallback(
    (next: LyricLine[]) => {
      const unchanged =
        next.length === lines.length &&
        next.every((line, i) => line === lines[i]);
      if (unchanged) return;
      setUndoStack((stack) => [
        ...stack.slice(-(MAX_HISTORY - 1)),
        { lines, activeIndex: clampedActiveIndex },
      ]);
      setRedoStack([]);
      onUpdateLines(next);
    },
    [lines, clampedActiveIndex, onUpdateLines]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((stack) => [
      ...stack.slice(-(MAX_HISTORY - 1)),
      { lines, activeIndex: clampedActiveIndex },
    ]);
    onUpdateLines(last.lines);
    setActiveIndex(last.activeIndex);
  }, [undoStack, lines, clampedActiveIndex, onUpdateLines]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [
      ...stack.slice(-(MAX_HISTORY - 1)),
      { lines, activeIndex: clampedActiveIndex },
    ]);
    onUpdateLines(next.lines);
    setActiveIndex(next.activeIndex);
  }, [redoStack, lines, clampedActiveIndex, onUpdateLines]);

  const stampLineAt = useCallback(
    (index: number) => {
      if (index < 0 || index >= lines.length) return;
      const stampedMs = Math.max(0, getExactTimeMs() - reactionOffsetMs);
      commitLines(
        lines.map((line, i) =>
          i === index ? { ...line, timeMs: stampedMs } : line
        )
      );
      hapticTick();

      const stampedId = lines[index].id;
      setStampFlashId(stampedId);
      if (stampFlashTimerRef.current) clearTimeout(stampFlashTimerRef.current);
      stampFlashTimerRef.current = setTimeout(
        () => setStampFlashId(null),
        450
      );

      if (!adjustMode && autoAdvance && index + 1 < lines.length) {
        setActiveIndex(index + 1);
      } else {
        setActiveIndex(index);
      }
    },
    [lines, getExactTimeMs, reactionOffsetMs, autoAdvance, adjustMode, commitLines]
  );

  const nudgeLine = useCallback(
    (index: number, deltaMs: number) => {
      const line = lines[index];
      if (!line || line.timeMs === null) return;
      commitLines(
        lines.map((l, i) =>
          i === index
            ? { ...l, timeMs: Math.max(0, l.timeMs! + deltaMs) }
            : l
        )
      );
    },
    [lines, commitLines]
  );

  const clearLineTime = useCallback(
    (index: number) => {
      if (index < 0 || index >= lines.length) return;
      commitLines(
        lines.map((line, i) =>
          i === index ? { ...line, timeMs: null } : line
        )
      );
    },
    [lines, commitLines]
  );

  const shiftAllSynced = (deltaMs: number) => {
    commitLines(
      lines.map((line) =>
        line.timeMs === null
          ? line
          : { ...line, timeMs: Math.max(0, line.timeMs + deltaMs) }
      )
    );
  };

  const resetAllTimes = () => {
    commitLines(lines.map((line) => ({ ...line, timeMs: null })));
    setActiveIndex(0);
  };

  const handleLineTap = (line: LyricLine, index: number) => {
    if (!adjustMode) {
      stampLineAt(index);
      return;
    }
    // In adjust mode tapping a line stamps it at the current playback time
    // and opens it for fine-tuning.
    stampLineAt(index);
    setActiveIndex(index);
    if (editingId && editingId !== line.id) setEditingId(null);
    // Always reopen the full timing panel so a line can be reviewed and
    // fixed repeatedly. Collapsing is explicit (close button / Escape).
    setExpandedId(line.id);
  };

  const playLine = (line: LyricLine, index: number) => {
    if (line.timeMs === null) return;
    onSeekToMs(line.timeMs, true);
    setActiveIndex(index);
    setExpandedId(line.id);
  };

  const startEditing = (line: LyricLine) => {
    setEditingId(line.id);
    setEditingText(line.text);
  };

  const commitEditing = () => {
    if (!editingId) return;
    commitLines(
      lines.map((line) =>
        line.id === editingId ? { ...line, text: editingText } : line
      )
    );
    setEditingId(null);
    setEditingText("");
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditingText("");
  };

  const applyTimeDraft = () => {
    if (!expandedLine) return;
    const parsed = parseLrcTime(timeDraft);
    if (parsed === null) return;
    commitLines(
      lines.map((line) =>
        line.id === expandedLine.id ? { ...line, timeMs: parsed } : line
      )
    );
  };

  // Keyboard shortcuts. The handler is kept in a ref so the listener is
  // registered once and never captures stale state.
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyHandlerRef.current = (e: KeyboardEvent) => {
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

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Let focused buttons/links handle Enter and Space themselves.
      if (
        (e.code === "Enter" || e.code === "Space") &&
        target?.closest("button, a")
      ) {
        return;
      }

      switch (e.code) {
        case "Space":
        case "Enter":
          e.preventDefault();
          stampLineAt(clampedActiveIndex);
          break;
        case "Backspace":
          e.preventDefault();
          handleUndo();
          break;
        case "ArrowDown":
          e.preventDefault();
          setActiveIndex(Math.min(lines.length - 1, clampedActiveIndex + 1));
          break;
        case "ArrowUp":
          e.preventDefault();
          setActiveIndex(Math.max(0, clampedActiveIndex - 1));
          break;
        case "ArrowLeft":
          e.preventDefault();
          onSeekToMs(Math.max(0, getExactTimeMs() - 2000), false);
          break;
        case "ArrowRight":
          e.preventDefault();
          onSeekToMs(getExactTimeMs() + 2000, false);
          break;
        case "Delete":
          e.preventDefault();
          clearLineTime(clampedActiveIndex);
          break;
        case "Escape":
          if (expandedId) {
            setExpandedId(null);
            setEditingId(null);
          } else if (adjustMode) {
            setAdjustMode(false);
          }
          break;
      }
    };
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  if (lines.length === 0) {
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-black/30 p-8 text-center sm:min-h-[420px]">
        <p className="text-sm font-medium text-zinc-300">No lyrics to sync yet</p>
        <p className="mt-1 text-xs text-zinc-500">
          Switch to the Write / Paste tab and add your lyrics first.
        </p>
      </div>
    );
  }

  const parsedDraft = parseLrcTime(timeDraft);
  const timeDraftValid = timeDraft.trim() === "" || parsedDraft !== null;
  const untimedCount = lines.length - syncedCount;

  return (
    <div className="flex h-[calc(100dvh-7rem)] flex-col gap-2 lg:h-auto">
      {/* Track header + mode switch */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">
            {metadata.trackName || "Sync lyrics"}
          </p>
          <p className="truncate text-[11px] text-zinc-400">
            {metadata.artistName || "Load a track to start"}
            {metadata.albumName ? ` · ${metadata.albumName}` : ""}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoAdvance((v) => !v)}
            aria-pressed={autoAdvance}
            title="Move to the next line after stamping"
            className={`flex items-center gap-1 rounded-full border px-2 py-1.5 text-[11px] font-medium transition ${
              autoAdvance
                ? "border-violet-500/40 bg-violet-500/15 text-violet-200"
                : "border-white/10 bg-white/[0.04] text-zinc-400 hover:bg-white/10"
            }`}
          >
            <ChevronsDown className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Auto</span>
          </button>

          <button
            type="button"
            onClick={() => setAdjustMode((v) => !v)}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              adjustMode
                ? "border-white/20 bg-white text-zinc-950"
                : "border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/10"
            }`}
          >
            {adjustMode ? "Done" : "Adjust"}
          </button>
        </div>
      </div>

      {/* Status hint */}
      <div className="flex items-center gap-2 px-0.5 text-[11px]">
        <span
          className={`shrink-0 font-medium ${
            syncedCount === lines.length ? "text-emerald-300" : "text-rose-300/90"
          }`}
        >
          {adjustMode
            ? `${untimedCount} lines not timed yet`
            : `${syncedCount} of ${lines.length} lines`}
        </span>
        <span className="min-w-0 truncate text-zinc-500">
          {adjustMode
            ? "Tap a line to stamp it, then fine-tune"
            : "Play the song and tap as each line starts"}
        </span>
      </div>

      {/* Adjust panel: shift every line, offset, reset */}
      {adjustMode && (
        <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-emerald-100/90">
              Shift all lines
            </span>
            <div className="flex items-center gap-1">
              <PlayPauseButton
                isPlaying={isPlaying}
                onClick={onTogglePlay}
                size="sm"
              />
              <label className="flex items-center gap-1 rounded-md border border-white/10 bg-black/25 px-1.5 py-0.5 text-[10px] text-zinc-400">
                Offset
                <select
                  value={reactionOffsetMs}
                  onChange={(e) => setReactionOffsetMs(Number(e.target.value))}
                  title="Reaction time subtracted from every stamp"
                  className="bg-transparent py-0.5 font-mono text-[10px] text-zinc-200 focus:outline-none"
                >
                  {OFFSET_OPTIONS.map((ms) => (
                    <option key={ms} value={ms} className="bg-zinc-900">
                      {ms === 0 ? "0 ms" : `-${ms} ms`}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo (Ctrl+Shift+Z)"
                aria-label="Redo"
                className="rounded-md border border-white/10 bg-black/25 p-1 text-zinc-400 transition hover:bg-white/15 hover:text-white disabled:opacity-30"
              >
                <Redo2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={resetAllTimes}
                title="Clear all timestamps"
                aria-label="Clear all timestamps"
                className="rounded-md border border-white/10 bg-black/25 p-1 text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-300"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
          </div>

          <div className="mt-1.5 grid grid-cols-4 gap-1.5">
            {SHIFT_ALL_STEPS.map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => shiftAllSynced(ms)}
                className="rounded-xl border border-white/10 bg-white/[0.06] py-2 font-mono text-xs font-medium text-zinc-100 transition hover:bg-white/15 active:scale-95"
              >
                {formatSeconds(ms)}
              </button>
            ))}
          </div>

          <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
            <span>Earlier</span>
            <span>Later</span>
          </div>
        </div>
      )}

      {/* Line list + floating player toggle */}
      <div className="relative flex min-h-0 flex-1 flex-col lg:max-h-[520px]">
        <div
          ref={listRef}
          className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5 pb-1 lg:pr-12 lg:pb-14"
        >
          {lines.map((line, idx) => {
          const isActive = idx === clampedActiveIndex;
          const isExpanded = adjustMode && line.id === expandedId;
          const isPlayingNow = idx === playingIndex;
          const isEditing = editingId === line.id;

          return (
            <div
              key={line.id}
              ref={isActive ? activeRowRef : undefined}
              className={`overflow-hidden rounded-xl border transition ${
                isActive
                  ? "border-violet-400/60 bg-violet-500/[0.12]"
                  : isPlayingNow
                    ? "border-emerald-500/40 bg-emerald-500/[0.08]"
                    : "border-white/[0.06] bg-white/[0.03]"
              }`}
            >
              <div className="flex items-center gap-0.5 pr-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    handleLineTap(line, idx);
                    // Pointer users shouldn't keep the row focused: Space is
                    // the fast stamp shortcut and would re-trigger the row.
                    if (e.detail > 0) e.currentTarget.blur();
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 text-left select-none"
                >
                  <span
                    className={`w-14 shrink-0 font-mono text-[10px] tabular-nums ${
                      line.timeMs !== null
                        ? isActive
                          ? "text-rose-300"
                          : "text-violet-300/90"
                        : "text-zinc-600"
                    } ${stampFlashId === line.id ? "animate-[stamp-pop_300ms_ease-out]" : ""}`}
                  >
                    {line.timeMs !== null ? formatLrcTime(line.timeMs) : "-:--"}
                  </span>

                  <span
                    className={`min-w-0 flex-1 break-words text-[13px] leading-snug sm:text-sm ${
                      line.text
                        ? isActive
                          ? "font-medium text-white"
                          : "text-zinc-300"
                        : "italic text-zinc-500"
                    }`}
                  >
                    {line.text || "♪ (Instrumental / Pause)"}
                  </span>

                  {isPlayingNow && (
                    <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                  )}
                </button>

                {adjustMode && line.timeMs !== null && (
                  <button
                    type="button"
                    onClick={() => playLine(line, idx)}
                    title="Play from this line and open its timing controls"
                    aria-label="Play from this line and open its timing controls"
                    className="rounded-lg p-2 text-emerald-300/80 transition hover:bg-white/10 hover:text-emerald-300"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Inline timing controls for the opened line */}
              {isExpanded && (
                <div className="space-y-2 border-t border-white/10 bg-black/25 px-2.5 py-2.5">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        autoFocus
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitEditing();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            cancelEditing();
                          }
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-violet-500/50 bg-black/70 px-2.5 py-1.5 text-sm text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={commitEditing}
                        title="Save"
                        aria-label="Save line text"
                        className="rounded-lg p-2 text-emerald-400 transition hover:bg-emerald-500/15"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={cancelEditing}
                        title="Cancel"
                        aria-label="Cancel editing"
                        className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/10"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Quick nudge chips */}
                      <div className="flex flex-wrap items-center gap-1">
                        {FINE_NUDGE_STEPS.map((ms) => (
                          <button
                            key={ms}
                            type="button"
                            disabled={line.timeMs === null}
                            onClick={() => nudgeLine(idx, ms)}
                            className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 font-mono text-[11px] font-medium text-zinc-100 transition hover:bg-white/15 active:scale-95 disabled:opacity-30"
                          >
                            {ms > 0 ? "+" : ""}
                            {ms / 1000}
                          </button>
                        ))}
                      </div>

                      {/* Exact time + line actions */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          value={timeDraft}
                          onChange={(e) =>
                            expandedLine &&
                            setTimeDraftState({
                              lineId: expandedLine.id,
                              baseTimeMs: expandedTimeMs,
                              value: e.target.value,
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              applyTimeDraft();
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setExpandedId(null);
                            }
                          }}
                          placeholder="mm:ss.xx"
                          inputMode="decimal"
                          aria-label="Line timestamp"
                          className={`w-20 rounded-lg border bg-black/50 px-2 py-1.5 font-mono text-[11px] text-white placeholder:text-zinc-600 focus:outline-none ${
                            timeDraftValid
                              ? "border-white/15 focus:border-violet-500/60"
                              : "border-rose-500/60"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={applyTimeDraft}
                          disabled={parsedDraft === null}
                          title="Apply timestamp"
                          aria-label="Apply timestamp"
                          className="rounded-lg border border-white/10 bg-white/[0.05] p-1.5 text-emerald-300 transition hover:bg-white/15 disabled:opacity-30"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>

                        {line.timeMs !== null && (
                          <>
                            <span
                              title="Difference between playback position and this line's timestamp"
                              className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
                                Math.abs(currentTimeMs - line.timeMs) <= 400
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-white/[0.06] text-zinc-400"
                              }`}
                            >
                              Δ {formatDelta(currentTimeMs - line.timeMs)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onSeekToMs(
                                  Math.max(0, line.timeMs! - 1500),
                                  true
                                )
                              }
                              title="Review: play from 1.5s before this line"
                              aria-label="Review from before this line"
                              className="rounded-lg border border-white/10 bg-white/[0.05] p-1.5 text-zinc-300 transition hover:bg-white/15 hover:text-violet-300"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => clearLineTime(idx)}
                              title="Clear timestamp"
                              aria-label="Clear timestamp"
                              className="rounded-lg border border-white/10 bg-white/[0.05] p-1.5 text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => startEditing(line)}
                          title="Edit line text"
                          aria-label="Edit line text"
                          className="ml-auto rounded-lg border border-white/10 bg-white/[0.05] p-1.5 text-zinc-400 transition hover:bg-white/15 hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedId(null)}
                          title="Close timing options"
                          aria-label="Close timing options"
                          className="rounded-lg border border-white/10 bg-white/[0.05] p-1.5 text-zinc-400 transition hover:bg-white/15 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
        </div>

        {/* Floating player toggle while tapping (phones already have the
            fixed transport bar). */}
        {!adjustMode && (
          <div className="pointer-events-none absolute right-2 bottom-2 z-10 hidden lg:block">
            <PlayPauseButton
              isPlaying={isPlaying}
              onClick={onTogglePlay}
              size="sm"
              className="pointer-events-auto ring-1 ring-white/20"
            />
          </div>
        )}
      </div>

      {/* Bottom action bar */}
      <div className="flex items-center gap-2 border-t border-white/10 pt-2">
        <button
          type="button"
          onClick={handleUndo}
          disabled={undoStack.length === 0}
          title="Undo (Ctrl+Z)"
          className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.03] px-3.5 py-2.5 text-xs font-medium text-zinc-300 transition hover:bg-white/10 active:scale-95 disabled:opacity-35"
        >
          <Undo2 className="h-4 w-4" />
          Undo
        </button>

        {adjustMode ? (
          <button
            type="button"
            onClick={() => setAdjustMode(false)}
            className="min-w-0 flex-1 truncate rounded-full bg-white px-4 py-3 text-sm font-semibold text-zinc-950 shadow-lg transition hover:bg-zinc-200 active:scale-[0.99]"
          >
            Save
          </button>
        ) : (
          <button
            type="button"
            onClick={() => stampLineAt(clampedActiveIndex)}
            className="flex min-w-0 flex-1 items-center justify-center rounded-full bg-white px-4 py-3 text-sm font-semibold text-zinc-950 shadow-lg transition hover:bg-zinc-200 active:scale-[0.99]"
          >
            <span className="truncate">Tap as this line starts</span>
          </button>
        )}
      </div>
    </div>
  );
}
