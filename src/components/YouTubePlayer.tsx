"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";

export interface YouTubePlayerHandle {
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  seekTo: (seconds: number, autoPlay?: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTimeMs: () => number;
}

interface YouTubePlayerProps {
  videoId: string;
  onTimeUpdate: (timeMs: number) => void;
  onPlayingChange: (isPlaying: boolean) => void;
  onDurationChange?: (durationSeconds: number) => void;
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  loadVideoById: (videoId: string) => void;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          videoId?: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
            onError?: (e: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const existing = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };
    if (!existing) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.async = true;
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

/** Minimum delay between time updates pushed into React (ms). */
const TIME_UPDATE_INTERVAL_MS = 50;

export const YouTubePlayer = forwardRef<YouTubePlayerHandle, YouTubePlayerProps>(
  function YouTubePlayer(
    { videoId, onTimeUpdate, onPlayingChange, onDurationChange },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const rafRef = useRef<number | null>(null);
    const isPlayingRef = useRef(false);
    const loadedVideoIdRef = useRef<string | null>(null);
    const lastTimeUpdateRef = useRef(0);

    // Keep the latest callbacks without re-creating the player or the loop.
    const onTimeUpdateRef = useRef(onTimeUpdate);
    onTimeUpdateRef.current = onTimeUpdate;
    const onPlayingChangeRef = useRef(onPlayingChange);
    onPlayingChangeRef.current = onPlayingChange;
    const onDurationChangeRef = useRef(onDurationChange);
    onDurationChangeRef.current = onDurationChange;

    const stopLoop = useCallback(() => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    }, []);

    const startLoop = useCallback(() => {
      stopLoop();
      const tick = () => {
        const player = playerRef.current;
        if (!player || !isPlayingRef.current) {
          rafRef.current = null;
          return;
        }
        const seconds = player.getCurrentTime();
        if (Number.isFinite(seconds)) {
          const now = performance.now();
          if (now - lastTimeUpdateRef.current >= TIME_UPDATE_INTERVAL_MS) {
            lastTimeUpdateRef.current = now;
            onTimeUpdateRef.current(Math.round(seconds * 1000));
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    }, [stopLoop]);

    useImperativeHandle(ref, () => ({
      play: () => {
        if (!playerRef.current) return;
        isPlayingRef.current = true;
        onPlayingChangeRef.current(true);
        startLoop();
        playerRef.current.playVideo();
      },
      pause: () => {
        if (!playerRef.current) return;
        isPlayingRef.current = false;
        onPlayingChangeRef.current(false);
        stopLoop();
        playerRef.current.pauseVideo();
      },
      togglePlay: () => {
        if (!playerRef.current) return;
        const state = playerRef.current.getPlayerState?.();
        const currentlyPlaying = state === 1 || isPlayingRef.current;
        if (currentlyPlaying) {
          isPlayingRef.current = false;
          onPlayingChangeRef.current(false);
          stopLoop();
          playerRef.current.pauseVideo();
        } else {
          isPlayingRef.current = true;
          onPlayingChangeRef.current(true);
          startLoop();
          playerRef.current.playVideo();
        }
      },
      seekTo: (seconds: number, autoPlay = false) => {
        if (!playerRef.current) return;
        const clamped = Math.max(0, seconds);
        playerRef.current.seekTo(clamped, true);
        onTimeUpdateRef.current(Math.round(clamped * 1000));
        if (autoPlay) {
          isPlayingRef.current = true;
          onPlayingChangeRef.current(true);
          startLoop();
          playerRef.current.playVideo();
        }
      },
      setPlaybackRate: (rate: number) => {
        playerRef.current?.setPlaybackRate(rate);
      },
      getCurrentTimeMs: () => {
        if (!playerRef.current) return 0;
        return Math.round((playerRef.current.getCurrentTime() ?? 0) * 1000);
      },
    }));

    useEffect(() => {
      if (!videoId) return;

      // Player already exists: only load a different video.
      if (playerRef.current) {
        if (loadedVideoIdRef.current !== videoId) {
          loadedVideoIdRef.current = videoId;
          playerRef.current.loadVideoById(videoId);
        }
        return;
      }

      let cancelled = false;

      loadYouTubeIframeApi().then(() => {
        if (
          cancelled ||
          !containerRef.current ||
          !window.YT?.Player ||
          playerRef.current
        ) {
          return;
        }

        // Create a fresh mount node inside containerRef so YT.Player replaces only that child
        const mountEl = document.createElement("div");
        containerRef.current.innerHTML = "";
        containerRef.current.appendChild(mountEl);
        loadedVideoIdRef.current = videoId;

        playerRef.current = new window.YT.Player(mountEl, {
          videoId,
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: 0,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            enablejsapi: 1,
            origin:
              typeof window !== "undefined" ? window.location.origin : "",
          },
          events: {
            onReady: (e) => {
              const dur = e.target.getDuration();
              if (dur > 0) onDurationChangeRef.current?.(Math.round(dur));
            },
            onError: () => {
              isPlayingRef.current = false;
              onPlayingChangeRef.current(false);
              stopLoop();
            },
            onStateChange: (e) => {
              const playing = e.data === 1;
              isPlayingRef.current = playing;
              onPlayingChangeRef.current(playing);

              const dur = e.target.getDuration();
              if (dur > 0) onDurationChangeRef.current?.(Math.round(dur));

              const t = e.target.getCurrentTime();
              if (Number.isFinite(t)) {
                onTimeUpdateRef.current(Math.round(t * 1000));
              }

              if (playing) {
                startLoop();
              } else {
                stopLoop();
              }
            },
          },
        });
      });

      return () => {
        cancelled = true;
      };
    }, [videoId, startLoop, stopLoop]);

    useEffect(() => {
      return () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
        }
        try {
          playerRef.current?.destroy();
        } catch {
          // ignore destroy errors
        }
        playerRef.current = null;
        loadedVideoIdRef.current = null;
      };
    }, []);

    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-0 bottom-0 -z-10 h-[200px] w-[200px] overflow-hidden opacity-[0.001]"
      >
        <div ref={containerRef} className="h-full w-full" />
      </div>
    );
  }
);
