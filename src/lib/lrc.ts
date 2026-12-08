import { LyricLine } from "@/types/lyrics";

export function createLineId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Format milliseconds into an LRC timestamp `[mm:ss.xx]`
 */
export function formatLrcTime(ms: number): string {
  const safe = Number.isFinite(ms) ? ms : 0;
  const clamped = Math.max(0, Math.round(safe));
  const totalSeconds = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const centiseconds = Math.floor((clamped % 1000) / 10);

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(
    centiseconds
  ).padStart(2, "0")}`;
}

/**
 * Format seconds into `m:ss` for player display
 */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds)) return "--:--";
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function fractionToMs(frac: string | undefined): number {
  if (!frac) return 0;
  if (frac.length === 1) return parseInt(frac, 10) * 100;
  if (frac.length === 2) return parseInt(frac, 10) * 10;
  return parseInt(frac, 10);
}

/**
 * Parse a single user-entered timestamp (`1:23.45`, `01:23`, `83.4` or `83`)
 * into milliseconds. Returns null when the value is not a valid timestamp.
 */
export function parseLrcTime(value: string): number | null {
  const match = value
    .trim()
    .match(/^(?:(\d{1,3}):)?(\d{1,3})(?:[.:](\d{1,3}))?$/);
  if (!match) return null;
  const minutes = match[1] ? parseInt(match[1], 10) : 0;
  const seconds = parseInt(match[2], 10);
  return (minutes * 60 + seconds) * 1000 + fractionToMs(match[3]);
}

const LRC_TAG_REGEX = /^\s*\[(ti|ar|al|au|length|by|offset|re|ve):(.*)\]\s*$/i;
const LRC_TIMESTAMP_GLOBAL = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const ENHANCED_TIMESTAMP = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;

/**
 * Parse LRC or plain text into LyricLine[].
 * Supports multiple timestamps per row, the `[offset:]` tag and enhanced-LRC
 * word timestamps (which are stripped from the display text).
 */
export function parseLyricsText(raw: string): LyricLine[] {
  const rows = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");

  let offsetMs = 0;
  for (const row of rows) {
    const tag = row.match(LRC_TAG_REGEX);
    if (tag && tag[1].toLowerCase() === "offset") {
      const parsed = parseInt(tag[2].trim(), 10);
      if (Number.isFinite(parsed)) offsetMs = parsed;
    }
  }

  const lines: LyricLine[] = [];
  for (const row of rows) {
    if (LRC_TAG_REGEX.test(row)) continue;

    const timestamps = Array.from(row.matchAll(LRC_TIMESTAMP_GLOBAL));
    const text = row
      .replace(LRC_TIMESTAMP_GLOBAL, "")
      .replace(ENHANCED_TIMESTAMP, "")
      .trim();

    if (timestamps.length === 0) {
      lines.push({ id: createLineId(), text: row.trim(), timeMs: null });
      continue;
    }

    for (const ts of timestamps) {
      const stampMs =
        (parseInt(ts[1], 10) * 60 + parseInt(ts[2], 10)) * 1000 +
        fractionToMs(ts[3]);
      lines.push({
        id: createLineId(),
        text,
        timeMs: Math.max(0, stampMs + offsetMs),
      });
    }
  }

  return lines;
}

/**
 * Convert LyricLine[] to standard LRC string (only synced lines)
 */
export function serializeToLrc(lines: LyricLine[]): string {
  return lines
    .filter((l) => l.timeMs !== null)
    .map((l) => `[${formatLrcTime(l.timeMs!)}] ${l.text}`)
    .join("\n");
}

/**
 * Convert LyricLine[] to plain text (stripping timestamps)
 */
export function serializeToPlain(lines: LyricLine[]): string {
  return lines.map((l) => l.text).join("\n");
}

/**
 * Index of the line playing at `timeMs`. Works even when lines are not
 * sorted by timestamp. Returns -1 when no line has started yet.
 */
export function findActiveLineIndex(
  lines: LyricLine[],
  timeMs: number
): number {
  let bestIndex = -1;
  let bestTime = -Infinity;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].timeMs;
    if (t !== null && t <= timeMs && t >= bestTime) {
      bestIndex = i;
      bestTime = t;
    }
  }
  return bestIndex;
}

/**
 * Extract YouTube / YouTube Music videoId from a URL or raw 11-char ID
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    if (
      url.hostname.includes("youtube.com") ||
      url.hostname.includes("music.youtube.com")
    ) {
      const v = url.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;

      const shortsMatch = url.pathname.match(
        /\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/
      );
      if (shortsMatch) return shortsMatch[1];
    }
    if (url.hostname === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0]?.slice(0, 11);
      if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) return id;
    }
  } catch {
    // Not a valid URL
  }

  return null;
}

/**
 * Parse TTML XML (used by Unison) into LyricLine[] with line-level start timestamps
 */
export function parseTtmlToLines(ttml: string): LyricLine[] {
  if (typeof DOMParser === "undefined") {
    return [];
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(ttml, "application/xml");
  const paragraphs = Array.from(doc.querySelectorAll("p"));

  return paragraphs.map((p) => {
    const begin = p.getAttribute("begin");
    const timeMs = begin ? parseTtmlTimeToMs(begin) : null;
    const text = (p.textContent ?? "").replace(/\s+/g, " ").trim();
    return {
      id: createLineId(),
      text,
      timeMs,
    };
  });
}

function parseTtmlTimeToMs(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed.endsWith("s")) {
    const secs = parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(secs) ? Math.round(secs * 1000) : null;
  }
  const parts = trimmed.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 3) {
    return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  }
  if (parts.length === 2) {
    return Math.round((parts[0] * 60 + parts[1]) * 1000);
  }
  if (parts.length === 1) {
    return Math.round(parts[0] * 1000);
  }
  return null;
}
