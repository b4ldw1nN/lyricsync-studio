# LyricSync Studio

A browser studio for writing, timing, previewing and publishing synced lyrics against YouTube Music playback.

![Next.js](https://img.shields.io/badge/Next.js-16-black) ![React](https://img.shields.io/badge/React-19-blue) ![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8)

## Features

- **Play any YouTube Music track** by search or by pasting a YouTube / YouTube Music link. The iframe player stays hidden; the app provides its own transport, scrub bar, speed presets and seek steps.
- **Pull existing lyrics** from Unison, LRCLIB, NetEase or lyrics.ovh in one auto-fetch, or explicitly from LRCLIB / Unison. "Find Unsynced" discovers songs that only have plain lyrics so you can time them.
- **Tap-to-sync editor**
  - Stamp the highlighted line with `Space` (with a configurable reaction-time offset).
  - Click any line to open its **inline timing panel**: edit the timestamp directly, stamp "now", nudge by ±10 ms / ±100 ms / ±1 s, review from 1.5 s before the line, jump to the line, or clear it.
  - Undo / redo (up to 50 steps), auto-advance, global ±100 ms shift and reset-all.
  - Works on phones: large touch targets, a sticky toolbar and a fixed transport bar.
- **Live preview** with karaoke-style highlighting, plus raw LRC view, copy and `.lrc` / `.txt` download.
- **Publish / update**
  - **LRCLIB** anonymously, protected by an in-browser proof-of-work challenge.
  - **Unison** with an ECDSA P-256 identity that is stored only in your browser and signs each submission locally.

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Scripts

| Command            | Description                          |
| ------------------ | ------------------------------------ |
| `npm run dev`      | Start the dev server                 |
| `npm run build`    | Production build                     |
| `npm run start`    | Serve the production build           |
| `npm run lint`     | ESLint                               |
| `npm run typecheck`| TypeScript, no emit                  |

## Keyboard Shortcuts

| Key                          | Action                          |
| ---------------------------- | ------------------------------- |
| `P` / `K`                    | Play / pause the player         |
| `Space` / `Enter`            | Stamp the highlighted line      |
| `↑` / `↓`                    | Move the highlighted line       |
| `←` / `→`                    | Seek the player ∓2 s            |
| `Backspace` / `Ctrl+Z`        | Undo                            |
| `Ctrl+Shift+Z` / `Ctrl+Y`     | Redo                            |
| `Delete`                     | Clear the highlighted timestamp |
| `Escape`                     | Close the inline editor         |

## Project Structure

```
src/
├── app/                 Next.js App Router pages and API routes
│   ├── api/providers/   Unison, LRCLIB, NetEase, lyrics.ovh, YTM proxies
│   └── globals.css      Tailwind entry point
├── components/          Studio UI (SyncTab, PreviewPublishTab, ...)
├── lib/                 LRC parsing/serialisation, crypto, proof-of-work
└── types/               Shared TypeScript types
```

## Notes

- Your Unison identity and the current draft are saved in `localStorage`; the identity is never sent to the server.
- Lyrics pulled from providers are proxied through the Next.js API routes to avoid browser CORS restrictions.
