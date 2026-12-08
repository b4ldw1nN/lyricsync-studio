"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronsDown,
  Crosshair,
  Pencil,
  Play,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { LyricLine } from "@/types/lyrics";
import { findActiveLineIndex, formatLrcTime, parseLrcTime } from "@/lib/lrc";

interface SyncTabProps {
  lines: LyricLine[];
  currentTimeMs: number;
  isPlaying: boolean;
  onUpdateLines: (next: LyricLine[]) => void;
  onSeekToMs: (ms: number, autoPlay?: boolean) => void;
  getExactTimeMs: () => number;
}

interface HistoryEntry {
  lines: LyricLine[];
  activeIndex: number;
}

/** Lyrics-timing nudge steps (much finer than the player seek steps). */
const NUDGE_STEPS = [-1000, -100, -10, 10, 100, 1000] as const;
const OFFSET_OPTIONS = [0, 80, 120, 180, 250] as const;
const MAX_HISTORY = 50;

function formatNudge(ms: number): string {
  const sign = ms > 0 ? "+" : "";
  return ms % 1000 === 0 ? `${sign}${ms / 1000}s` : `${sign}${ms}ms`;
}

function formatDelta(ms: number): string {
  const sign = ms >= 0 ? "+" : "-";
  return `${sign}${(Math.abs(ms) / 1000).toFixed(2)}s`;
}

export function SyncTab({
  lines,
  currentTimeMs,
  isPlaying,
  onUpdateLines,
  onSeekToMs,
  getExactTimeMs,
}: SyncTabProps) {
  const [activeIndex, setActiveIndex] = useState(0);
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
  const activeRowRef = useRef<HTMLDivElement>(null);

  const clampedActiveIndex =
    lines.length > 0 ? Math.min(activeIndex, lines.length - 1) : 0;
  const syncedCount = lines.filter((l) => l.timeMs !== null).length;
  const expandedLine = lines.find((l) => l.id === expandedId) ?? null;
  const playingIndex = isPlaying
    ? findActiveLineIndex(lines, currentTimeMs)
    : -1;

  // Follow the highlighted line while navigating with the keyboard.
  useEffect(() => {
    activeRowRef.current?.scrollIntoView({
      block: "nearest",
      behavior: "smooth",
    });
  }, [clampedActiveIndex]);

  // Keep the inline time input in sync with the selected line.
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
      if (autoAdvance && index + 1 < lines.length) {
        setActiveIndex(index + 1);
      } else {
        setActiveIndex(index);
      }
    },
    [lines, getExactTimeMs, reactionOffsetMs, autoAdvance, commitLines]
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

  const handleRowClick = (line: LyricLine, index: number) => {
    setActiveIndex(index);
    if (editingId && editingId !== line.id) setEditingId(null);
    // Always reopen the full timing panel so a line can be reviewed and
    // fixed repeatedly. Collapsing is an explicit action (chevron / Escape).
    setExpandedId(line.id);
  };

  const toggleExpanded = (line: LyricLine) => {
    setExpandedId((prev) => (prev === line.id ? null : line.id));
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

  const stampExpandedLine = () => {
    if (!expandedLine) return;
    stampLineAt(lines.findIndex((l) => l.id === expandedLine.id));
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
          setExpandedId(null);
          setEditingId(null);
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

  return (
    <div className="flex h-full flex-col gap-2.5">
      {/* Sticky sync toolbar */}
      <div className="sticky top-0 z-20 space-y-2 rounded-2xl border border-white/10 bg-zinc-950/95 p-2.5 backdrop-blur-xl sm:p-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => stampLineAt(clampedActiveIndex)}
            className="flex min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-violet-600 px-3 py-2.5 text-xs font-semibold text-white shadow-lg shadow-violet-600/20 transition hover:bg-violet-500 active:scale-[0.98] sm:flex-none"
          >
            <Crosshair className="h-4 w-4 shrink-0" />
            <span className="truncate">Stamp line</span>
            <span className="hidden shrink-0 font-mono text-[11px] font-normal text-violet-100/80 sm:inline">
              [{formatLrcTime(Math.max(0, currentTimeMs - reactionOffsetMs))}]
            </span>
          </button>

          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:bg-white/10 disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:bg-white/10 disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2 text-[11px]">
          <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
            {syncedCount}/{lines.length}
          </span>

          <button
            type="button"
            onClick={() => setAutoAdvance((v) => !v)}
            aria-pressed={autoAdvance}
            className={`flex items-center gap-1 rounded-md border px-1.5 py-1 font-medium transition ${
              autoAdvance
                ? "border-violet-500/40 bg-violet-500/15 text-violet-200"
                : "border-white/10 bg-white/[0.04] text-zinc-400 hover:bg-white/10"
            }`}
          >
            <ChevronsDown className="h-3 w-3" />
            Auto-advance
          </button>

          <label className="flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-zinc-400">
            Offset
            <select
              value={reactionOffsetMs}
              onChange={(e) => setReactionOffsetMs(Number(e.target.value))}
              title="Reaction time subtracted from every stamp"
              className="bg-transparent py-0.5 font-mono text-[11px] text-zinc-200 focus:outline-none"
            >
              {OFFSET_OPTIONS.map((ms) => (
                <option key={ms} value={ms} className="bg-zinc-900">
                  {ms === 0 ? "0 ms" : `-${ms} ms`}
                </option>
              ))}
            </select>
          </label>

          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftAllSynced(-100)}
              title="Shift all timestamps -100ms"
              className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-1 font-mono text-[10px] text-zinc-300 transition hover:bg-white/10"
            >
              -100ms
            </button>
            <button
              type="button"
              onClick={() => shiftAllSynced(100)}
              title="Shift all timestamps +100ms"
              className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-1 font-mono text-[10px] text-zinc-300 transition hover:bg-white/10"
            >
              +100ms
            </button>
            <button
              type="button"
              onClick={resetAllTimes}
              title="Clear all timestamps"
              aria-label="Clear all timestamps"
              className="rounded-md border border-white/10 bg-white/[0.04] p-1 text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Hint bar */}
      <div className="flex items-center justify-between gap-2 px-1 text-[10px] text-zinc-500 sm:text-[11px]">
        <span className="truncate">Tap a line to fine-tune its timing.</span>
        <span className="hidden shrink-0 sm:inline">
          Space stamp · ↑↓ move · ←→ seek · ⌫ undo
        </span>
      </div>

      {/* Interactive line list */}
      <div className="min-h-0 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5 pb-1 [max-height:62dvh] lg:[max-height:560px]">
        {lines.map((line, idx) => {
          const isActive = idx === clampedActiveIndex;
          const isExpanded = line.id === expandedId;
          const isPlayingNow = idx === playingIndex;
          const isEditing = editingId === line.id;

          return (
            <div
              key={line.id}
              ref={isActive ? activeRowRef : undefined}
              className={`overflow-hidden rounded-xl border transition ${
                isActive
                  ? "border-violet-500/60 bg-violet-500/[0.12] shadow-sm shadow-violet-500/10"
                  : isPlayingNow
                    ? "border-emerald-500/40 bg-emerald-500/[0.08]"
                    : "border-white/[0.06] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]"
              }`}
            >
              <div className="flex items-center gap-0.5 pr-1">
                <button
                  type="button"
                  onClick={() => handleRowClick(line, idx)}
                  aria-expanded={isExpanded}
                  className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2.5 text-left select-none sm:px-3"
                >
                  <span
                    className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] sm:w-[78px] sm:text-center sm:text-[11px] ${
                      line.timeMs !== null
                        ? "bg-black/50 text-violet-300"
                        : "bg-black/30 text-zinc-600"
                    }`}
                  >
                    {line.timeMs !== null
                      ? `[${formatLrcTime(line.timeMs)}]`
                      : "[--:--.--]"}
                  </span>

                  <span
                    className={`min-w-0 flex-1 truncate text-[13px] leading-snug sm:text-sm ${
                      line.text
                        ? isActive
                          ? "font-medium text-white"
                          : "text-zinc-200"
                        : "italic text-zinc-500"
                    }`}
                  >
                    {line.text || "♪ (Instrumental / Pause)"}
                  </span>

                  {isPlayingNow && (
                    <span className="hidden shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300 sm:flex">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                      playing
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => toggleExpanded(line)}
                  aria-expanded={isExpanded}
                  aria-label={isExpanded ? "Hide timing options" : "Show timing options"}
                  className="rounded-lg p-2 text-zinc-500 transition hover:bg-white/10 hover:text-white"
                >
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${
                      isExpanded ? "rotate-180 text-violet-300" : ""
                    }`}
                  />
                </button>

                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => startEditing(line)}
                    title="Edit line text"
                    aria-label="Edit line text"
                    className="rounded-lg p-2 text-zinc-500 transition hover:bg-white/10 hover:text-white"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Inline text editor */}
              {isEditing && (
                <div className="flex items-center gap-1.5 border-t border-white/10 px-2 py-2">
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
              )}

              {/* Inline time editor for the selected line */}
              {isExpanded && !isEditing && (
                <div className="space-y-2 border-t border-white/10 bg-black/25 px-2.5 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Time
                    </span>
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
                      className={`w-24 rounded-lg border bg-black/50 px-2 py-1.5 font-mono text-xs text-white placeholder:text-zinc-600 focus:outline-none ${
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
                    <button
                      type="button"
                      onClick={stampExpandedLine}
                      title="Stamp current playback time"
                      className="flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2 py-1.5 text-[11px] font-medium text-violet-200 transition hover:bg-violet-500/25"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                      Now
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
                            onSeekToMs(Math.max(0, line.timeMs! - 1500), true)
                          }
                          title="Review: play from 1.5s before this line"
                          className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-white/15 hover:text-violet-300"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Review</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSeekToMs(line.timeMs!, true)}
                          title="Play from this line"
                          aria-label="Play from this line"
                          className="rounded-lg border border-white/10 bg-white/[0.05] p-1.5 text-zinc-300 transition hover:bg-white/15 hover:text-emerald-300"
                        >
                          <Play className="h-3.5 w-3.5" />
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
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                      Nudge
                    </span>
                    {NUDGE_STEPS.map((step) => (
                      <button
                        key={step}
                        type="button"
                        disabled={line.timeMs === null}
                        onClick={() => nudgeLine(idx, step)}
                        className="min-w-11 rounded-lg border border-white/10 bg-white/[0.05] px-2 py-1.5 font-mono text-[11px] font-medium text-zinc-200 transition hover:bg-white/15 active:scale-95 disabled:opacity-30"
                      >
                        {formatNudge(step)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
