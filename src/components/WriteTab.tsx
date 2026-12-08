"use client";

import React, { useRef } from "react";
import { ArrowRight, Eraser, FileUp, Sparkles } from "lucide-react";

interface WriteTabProps {
  rawText: string;
  onChangeRawText: (next: string) => void;
  onGoToSync: () => void;
}

export function WriteTab({
  rawText,
  onChangeRawText,
  onGoToSync,
}: WriteTabProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const lineCount = rawText
    .split("\n")
    .filter((l) => l.trim().length > 0).length;

  const stripTimestamps = () => {
    const cleaned = rawText
      .split("\n")
      .map((line) =>
        line.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, "")
      )
      .join("\n");
    onChangeRawText(cleaned);
  };

  const removeEmptyLines = () => {
    const cleaned = rawText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .join("\n");
    onChangeRawText(cleaned);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onChangeRawText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
          >
            <FileUp className="h-3.5 w-3.5 text-violet-400" />
            Import .lrc / .txt
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".lrc,.txt"
            onChange={handleImportFile}
            className="hidden"
          />

          <button
            type="button"
            onClick={removeEmptyLines}
            disabled={!rawText.trim()}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            Clean Blank Lines
          </button>

          <button
            type="button"
            onClick={stripTimestamps}
            disabled={!rawText.trim()}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-40"
          >
            <Eraser className="h-3.5 w-3.5 text-sky-400" />
            Strip Timestamps
          </button>
        </div>

        <span className="text-xs text-zinc-400">{lineCount} lines</span>
      </div>

      <textarea
        value={rawText}
        onChange={(e) => onChangeRawText(e.target.value)}
        placeholder={`Paste or write your lyrics here, one line per lyric...\n\nTip: You can also paste an existing .lrc file — timestamps will be preserved when you switch to Tap-to-Sync!`}
        className="min-h-[280px] flex-1 resize-none rounded-2xl border border-white/10 bg-black/45 p-4 text-sm leading-7 text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500/50 focus:outline-none sm:min-h-[420px] sm:p-5"
      />

      <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-zinc-500">
          Empty lines are kept as instrumental/pause markers if needed, or clean them above.
        </p>
        <button
          type="button"
          onClick={onGoToSync}
          disabled={!rawText.trim()}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
        >
          Tap-to-Sync
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
