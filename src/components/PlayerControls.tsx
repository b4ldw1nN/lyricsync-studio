"use client";

import React from "react";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";

/**
 * Single source of truth for the player's quick-seek steps.
 * Lyrics timing (nudging a timestamp) uses its own, much smaller steps and
 * lives in the Sync tab.
 */
export const PLAYER_SEEK_BACK_STEPS = [-5, -1, -0.25, -0.1] as const;
export const PLAYER_SEEK_FORWARD_STEPS = [0.1, 0.25, 1, 5] as const;

function formatStep(step: number): string {
  return `${step > 0 ? "+" : ""}${step}s`;
}

interface PlayPauseButtonProps {
  isPlaying: boolean;
  onClick: () => void;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}

const PLAY_SIZE = {
  sm: { button: "h-9 w-9", icon: "h-4 w-4" },
  md: { button: "h-11 w-11", icon: "h-5 w-5" },
};

export function PlayPauseButton({
  isPlaying,
  onClick,
  disabled,
  size = "md",
  className = "",
}: PlayPauseButtonProps) {
  const s = PLAY_SIZE[size];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={isPlaying ? "Pause" : "Play"}
      className={`flex shrink-0 items-center justify-center rounded-full bg-white text-zinc-950 shadow-lg transition hover:bg-zinc-200 active:scale-95 disabled:opacity-35 ${s.button} ${className}`}
    >
      {isPlaying ? (
        <Pause className={`${s.icon} fill-current`} />
      ) : (
        <Play className={`${s.icon} translate-x-0.5 fill-current`} />
      )}
    </button>
  );
}

interface SeekButtonProps {
  step: number;
  onSeek: (step: number) => void;
  disabled?: boolean;
  size?: "sm" | "md";
  showIcon?: boolean;
  className?: string;
}

export function SeekButton({
  step,
  onSeek,
  disabled,
  size = "md",
  showIcon = false,
  className = "",
}: SeekButtonProps) {
  const icon =
    step < 0 ? (
      <RotateCcw className="h-2.5 w-2.5 text-zinc-400" />
    ) : (
      <RotateCw className="h-2.5 w-2.5 text-zinc-400" />
    );

  return (
    <button
      type="button"
      onClick={() => onSeek(step)}
      disabled={disabled}
      aria-label={`Seek ${formatStep(step)}`}
      className={`flex shrink-0 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] font-mono font-medium text-zinc-200 transition hover:bg-white/10 active:scale-95 disabled:opacity-35 ${
        size === "sm" ? "px-1.5 py-1.5 text-[10px]" : "py-1.5 text-[11px]"
      } ${className}`}
    >
      {step < 0 && showIcon ? icon : null}
      {formatStep(step)}
      {step > 0 && showIcon ? icon : null}
    </button>
  );
}
