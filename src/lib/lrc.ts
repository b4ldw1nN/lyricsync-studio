import { LyricLine } from "@/types/lyrics";

export function createLineId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Format milliseconds into LRC timestamp `[mm:ss.xx]`
 */
export function formatLrcTime(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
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
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const LRC_LINE_REGEX = /^\s*\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/;
const LRC_TAG_REGEX = /^\s*\[(ti|ar|al|au|length|by|offset|re|ve):.*\]\s*$/i;

/**
 * Parse LRC or plain text into LyricLine[]
 */
export function parseLyricsText(raw: string): LyricLine[] {
  const rows = raw.replace(/\r\n/g, "\n").split("\n");
  const lines: LyricLine[] = [];

  for (const row of rows) {
    if (LRC_TAG_REGEX.test(row)) continue;

    const match = row.match(LRC_LINE_REGEX);
    if (match) {
      const mins = parseInt(match[1], 10);
      const secs = parseInt(match[2], 10);
      const fracRaw = match[3] ?? "0";
      const fracMs =
        fracRaw.length === 3
          ? parseInt(fracRaw, 10)
          : fracRaw.length === 2
            ? parseInt(fracRaw, 10) * 10
            : parseInt(fracRaw, 10) * 100;
      const timeMs = (mins * 60 + secs) * 1000 + fracMs;
      const text = match[4].trim();
      lines.push({
        id: createLineId(),
        text,
        timeMs,
      });
    } else {
      lines.push({
        id: createLineId(),
        text: row.trim(),
        timeMs: null,
      });
    }
  }

  return lines;
}

/**
 * Convert LyricLine[] to standard LRC string (only synced lines or all lines)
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

      const shortsMatch = url.pathname.match(/\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/);
      if (shortsMatch) return shortsMatch[1];
    }
    if (url.hostname === "youtu.be") {
      const id = url.pathname.replace("/", "").slice(0, 11);
      if (/^[a-zA-Z0-9_-]{11}$/.test(id)) return id;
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
