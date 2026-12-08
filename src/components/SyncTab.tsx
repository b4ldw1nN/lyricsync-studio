"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Crosshair,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Play,
  Pause,
  Check,
  Pencil,
} from "lucide-react";
import { LyricLine } from "@/types/lyrics";
import { formatLrcTime } from "@/lib/lrc";

interface SyncTabProps {
  lines: LyricLine[];
  currentTimeMs: number;
  isPlaying: boolean;
  onUpdateLines: (next: LyricLine[]) => void;
  onSeekToMs: (ms: number, autoPlay?: boolean) => void;
  onTogglePlay: () => void;
  getExactTimeMs: () => number;
}

export function SyncTab({
  lines,
  currentTimeMs,
  isPlaying,
  onUpdateLines,
  onSeekToMs,
  onTogglePlay,
  getExactTimeMs,
}: SyncTabProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [reactionOffsetMs, setReactionOffsetMs] = useState(120);
  const [editingId, setEditingId] = useState<string | null>(null);
  const activeRowRef = useRef<HTMLDivElement>(null);

  const syncedCount = lines.filter((l) => l.timeMs !== null).length;

  const clampedActiveIndex =
    lines.length > 0 ? Math.min(activeIndex, lines.length - 1) : 0;

  useEffect(() => {
    activeRowRef.current?.scrollIntoView({
      block: "nearest",
      behavior: "smooth",
    });
  }, [clampedActiveIndex]);

  const stampLineAt = (index: number) => {
    if (index < 0 || index >= lines.length) return;
    const rawMs = getExactTimeMs();
    const stampedMs = Math.max(0, rawMs - reactionOffsetMs);

    const updated = lines.map((line, i) =>
      i === index ? { ...line, timeMs: stampedMs } : line
    );
    onUpdateLines(updated);

    if (autoAdvance && index + 1 < lines.length) {
      setActiveIndex(index + 1);
    }
  };

  const nudgeLine = (index: number, deltaMs: number) => {
    const updated = lines.map((line, i) => {
      if (i !== index || line.timeMs === null) return line;
      return { ...line, timeMs: Math.max(0, line.timeMs + deltaMs) };
    });
    onUpdateLines(updated);
  };

  const clearLineTime = (index: number) => {
    const updated = lines.map((line, i) =>
      i === index ? { ...line, timeMs: null } : line
    );
    onUpdateLines(updated);
  };

  const shiftAllSynced = (deltaMs: number) => {
    const updated = lines.map((line) =>
      line.timeMs === null
        ? line
        : { ...line, timeMs: Math.max(0, line.timeMs + deltaMs) }
    );
    onUpdateLines(updated);
  };

  const resetAllTimes = () => {
    onUpdateLines(lines.map((l) => ({ ...l, timeMs: null })));
    setActiveIndex(0);
  };

  // Keyboard shortcuts for fast syncing (Space / Enter = tap active line)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === "Space" || e.code === "Enter") {
        e.preventDefault();
        stampLineAt(clampedActiveIndex);
      } else if (e.code === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => Math.min(lines.length - 1, prev + 1));
      } else if (e.code === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) => Math.max(0, prev - 1));
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        onSeekToMs(Math.max(0, getExactTimeMs() - 3000));
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        onSeekToMs(getExactTimeMs() + 3000);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clampedActiveIndex, lines, autoAdvance, reactionOffsetMs]);

  if (lines.length === 0) {
    return (
      <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-black/30 p-8 text-center">
        <p className="text-sm font-medium text-zinc-300">No lyrics to sync yet</p>
        <p className="mt-1 text-xs text-zinc-500">
          Switch to the Write / Paste tab and add your lyrics first.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Sync Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/40 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => stampLineAt(clampedActiveIndex)}
            className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg shadow-violet-600/20 transition hover:bg-violet-500"
          >
            <Crosshair className="h-3.5 w-3.5" />
            Tap Active Line (Space)
          </button>

          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => setAutoAdvance(e.target.checked)}
              className="accent-violet-500"
            />
            Auto-advance
          </label>

          <div className="flex items-center gap-1.5 text-xs text-zinc-400">
            <span>Tap offset:</span>
            <select
              value={reactionOffsetMs}
              onChange={(e) => setReactionOffsetMs(Number(e.target.value))}
              className="rounded-lg border border-white/10 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 focus:outline-none"
            >
              <option value={0}>0 ms</option>
              <option value={80}>-80 ms</option>
              <option value={120}>-120 ms</option>
              <option value={180}>-180 ms</option>
              <option value={250}>-250 ms</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-zinc-400">
            {syncedCount}/{lines.length} synced
          </span>
          <button
            type="button"
            onClick={() => shiftAllSynced(-100)}
            title="Shift all timestamps -100ms"
            className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 font-mono text-[11px] text-zinc-300 transition hover:bg-white/10"
          >
            All -100ms
          </button>
          <button
            type="button"
            onClick={() => shiftAllSynced(100)}
            title="Shift all timestamps +100ms"
            className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 font-mono text-[11px] text-zinc-300 transition hover:bg-white/10"
          >
            All +100ms
          </button>
          <button
            type="button"
            onClick={resetAllTimes}
            title="Clear all timestamps"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-400 transition hover:bg-rose-500/15 hover:text-rose-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Hint bar */}
      <div className="flex items-center justify-between px-1 text-[11px] text-zinc-500">
        <span>
          Click or tap any line as the song plays to stamp its timestamp.
        </span>
        <span className="hidden sm:inline">
          Shortcuts: <kbd className="rounded bg-white/10 px-1">Space</kbd> tap •{" "}
          <kbd className="rounded bg-white/10 px-1">↑</kbd>{" "}
          <kbd className="rounded bg-white/10 px-1">↓</kbd> move •{" "}
          <kbd className="rounded bg-white/10 px-1">←</kbd>{" "}
          <kbd className="rounded bg-white/10 px-1">→</kbd> seek 3s
        </span>
      </div>

      {/* Interactive Line List */}
      <div className="flex-1 space-y-2 pr-0.5 lg:max-h-[520px] lg:space-y-1.5 lg:overflow-y-auto lg:pr-1">
        {lines.map((line, idx) => {
          const isActive = idx === clampedActiveIndex;
          const isCurrentlyPlayingLine =
            isPlaying &&
            line.timeMs !== null &&
            currentTimeMs >= line.timeMs &&
            (idx + 1 >= lines.length ||
              lines[idx + 1].timeMs === null ||
              currentTimeMs < lines[idx + 1].timeMs!);

          return (
            <div
              key={line.id}
              ref={isActive ? activeRowRef : undefined}
              onClick={() => {
                setActiveIndex(idx);
                if (editingId !== line.id) {
                  stampLineAt(idx);
                }
              }}
              className={`group flex cursor-pointer flex-col gap-2 rounded-xl border px-3 py-3 transition sm:px-3.5 sm:py-2.5 ${
                isActive
                  ? "border-violet-500/60 bg-violet-500/15 shadow-sm shadow-violet-500/10"
                  : isCurrentlyPlayingLine
                    ? "border-emerald-500/35 bg-emerald-500/10"
                    : "border-white/[0.06] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.05]"
              }`}
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center sm:gap-3">
                {/* Timestamp badge */}
                <span
                  className={`shrink-0 rounded-lg px-2 py-1 text-center font-mono text-[11px] sm:w-22 sm:text-xs ${
                    line.timeMs !== null
                      ? "bg-black/50 text-violet-300"
                      : "bg-black/30 text-zinc-600"
                  }`}
                >
                  {line.timeMs !== null
                    ? `[${formatLrcTime(line.timeMs)}]`
                    : "[--:--.--]"}
                </span>

                {/* Line Text or Inline Input */}
                <div className="min-w-0 flex-1">
                  {editingId === line.id ? (
                    <input
                      type="text"
                      autoFocus
                      value={line.text}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const next = lines.map((l) =>
                          l.id === line.id ? { ...l, text: e.target.value } : l
                        );
                        onUpdateLines(next);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === "Escape") {
                          setEditingId(null);
                        }
                      }}
                      className="w-full rounded-lg border border-violet-500/50 bg-black/70 px-2.5 py-1 text-sm text-white focus:outline-none"
                    />
                  ) : (
                    <p
                      className={`break-words text-sm leading-snug sm:truncate ${
                        line.text
                          ? isActive
                            ? "font-medium text-white"
                            : "text-zinc-200"
                          : "italic text-zinc-500"
                      }`}
                    >
                      {line.text || "♪ (Instrumental / Pause)"}
                    </p>
                  )}
                </div>
              </div>

              {/* Per-line actions (stopPropagation so they don't re-stamp) */}
              <div
                className="flex shrink-0 items-center justify-end gap-1 border-t border-white/[0.06] pt-1.5 opacity-95 transition sm:border-t-0 sm:pt-0 sm:opacity-80 sm:group-hover:opacity-100"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() =>
                    setEditingId(editingId === line.id ? null : line.id)
                  }
                  title="Edit line text"
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  {editingId === line.id ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Pencil className="h-3.5 w-3.5" />
                  )}
                </button>

                {line.timeMs !== null && (
                  <>
                    <button
                      type="button"
                      onClick={() => onSeekToMs(line.timeMs!, true)}
                      title="Play from this line"
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-emerald-300"
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeLine(idx, -100)}
                      title="-100ms"
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeLine(idx, 100)}
                      title="+100ms"
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => clearLineTime(idx)}
                      title="Clear timestamp"
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
              </div>

              {/* Active-line inline audio jump & play controls */}
              {isActive && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex flex-wrap items-center justify-between gap-2 border-t border-violet-400/20 pt-2"
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onTogglePlay}
                      title="Play / Pause (P)"
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-zinc-950 transition hover:bg-zinc-200 active:scale-95"
                    >
                      {isPlaying ? (
                        <Pause className="h-3 w-3 fill-current" />
                      ) : (
                        <Play className="h-3 w-3 translate-x-0.5 fill-current" />
                      )}
                    </button>
                    <span className="font-mono text-[11px] text-violet-200">
                      [{formatLrcTime(currentTimeMs)}]
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {[-5, -2, -0.5, 0.5, 2, 5].map((step) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() =>
                          onSeekToMs(
                            Math.max(0, getExactTimeMs() + step * 1000),
                            false
                          )
                        }
                        className="rounded-lg border border-white/15 bg-black/50 px-2 py-1 font-mono text-[11px] font-medium text-zinc-100 transition hover:bg-white/15 active:scale-95"
                      >
                        {step > 0 ? `+${step}s` : `${step}s`}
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
