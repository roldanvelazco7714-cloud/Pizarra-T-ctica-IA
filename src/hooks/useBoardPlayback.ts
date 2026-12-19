import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PlaybackSpeed,
  getFrameStepDurationMs,
  getFrameTransitionDurationMs,
} from '../engine/animationEngine';

export interface ActiveZigzagTransition {
  fromIdx: number;
  toIdx: number;
  tRaw: number;
}

export interface UseBoardPlaybackResult {
  isPlaying: boolean;
  speed: PlaybackSpeed;
  displayFrameIndex: number;
  transitionMs: number;
  activeZigzagTransition: ActiveZigzagTransition | null;
  setSpeed: (speed: PlaybackSpeed) => void;
  togglePlay: () => void;
  stopPlayback: () => void;
  setExternalPreviewFrameIndex: (idx: number | null) => void;
}

/**
 * Decouples live animation playback scheduling from the persistent BoardState.
 * Advancing keyframes during playback or video export updates only the ephemeral
 * playback cursor (`playbackFrameIndex`) without mutating BoardState or triggering
 * persistence side-effects.
 */
export function useBoardPlayback(
  frameCount: number,
  committedFrameIndex: number,
  onPlaybackStart?: () => void,
  frameDurationsMs?: ReadonlyArray<number | undefined>,
  zigzagStepFlags?: ReadonlyArray<boolean>
): UseBoardPlaybackResult {
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [playbackFrameIndex, setPlaybackFrameIndex] = useState<number | null>(null);
  const [activeZigzagTransition, setActiveZigzagTransition] =
    useState<ActiveZigzagTransition | null>(null);

  const frameDurationsRef = useRef<ReadonlyArray<number | undefined> | undefined>(
    frameDurationsMs
  );
  frameDurationsRef.current = frameDurationsMs;
  const zigzagFlagsRef = useRef<ReadonlyArray<boolean> | undefined>(zigzagStepFlags);
  zigzagFlagsRef.current = zigzagStepFlags;

  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    setPlaybackFrameIndex(null);
    setActiveZigzagTransition(null);
  }, []);

  const togglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (prev) {
        setPlaybackFrameIndex(null);
        setActiveZigzagTransition(null);
        return false;
      }
      if (frameCount < 2) return false;
      setPlaybackFrameIndex(committedFrameIndex);
      setActiveZigzagTransition(null);
      return true;
    });
  }, [frameCount, committedFrameIndex]);

  const setExternalPreviewFrameIndex = useCallback((idx: number | null) => {
    setPlaybackFrameIndex(idx);
  }, []);

  // Clamp or stop playback if frames shrink below 2
  useEffect(() => {
    if (frameCount < 2 && isPlaying) {
      setIsPlaying(false);
      setPlaybackFrameIndex(null);
      setActiveZigzagTransition(null);
    }
  }, [frameCount, isPlaying]);

  // Vsync-aligned requestAnimationFrame Playback Scheduler with dynamic per-frame pacing
  // and 60fps polyline sampling ONLY for steps containing `'zigzag'` arrows.
  useEffect(() => {
    if (!isPlaying || frameCount < 2) {
      setActiveZigzagTransition(null);
      return;
    }

    onPlaybackStart?.();

    let activeCursor = Math.min(Math.max(0, committedFrameIndex), frameCount - 1);
    let rafId = 0;
    let nextTickAt = performance.now() + 90;
    let zigzagFromIdx = -1;
    let zigzagToIdx = -1;
    let zigzagStartAt: number | null = null;
    let zigzagDurationMs = 600;

    const loop = (now: number) => {
      if (now >= nextTickAt) {
        const prevCursor = activeCursor;
        const stepIntervalMs = getFrameStepDurationMs(
          speed,
          frameDurationsRef.current?.[prevCursor]
        );
        const nextCursor = (prevCursor + 1) % frameCount;
        activeCursor = nextCursor;
        nextTickAt = now + stepIntervalMs;
        setPlaybackFrameIndex(nextCursor);

        if (nextCursor === prevCursor + 1 && zigzagFlagsRef.current?.[prevCursor]) {
          zigzagFromIdx = prevCursor;
          zigzagToIdx = nextCursor;
          zigzagStartAt = now;
          zigzagDurationMs = Math.max(
            250,
            getFrameTransitionDurationMs(speed, frameDurationsRef.current?.[prevCursor])
          );
          setActiveZigzagTransition({ fromIdx: prevCursor, toIdx: nextCursor, tRaw: 0 });
        } else {
          zigzagStartAt = null;
          setActiveZigzagTransition(null);
        }
      } else if (zigzagStartAt !== null) {
        const tRaw = Math.min(1, Math.max(0, (now - zigzagStartAt) / zigzagDurationMs));
        setActiveZigzagTransition({
          fromIdx: zigzagFromIdx,
          toIdx: zigzagToIdx,
          tRaw,
        });
        if (tRaw >= 1) {
          zigzagStartAt = null;
        }
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      setActiveZigzagTransition(null);
    };
  }, [isPlaying, speed, frameCount, committedFrameIndex, onPlaybackStart]);

  const rawIndex = playbackFrameIndex ?? committedFrameIndex;
  const displayFrameIndex =
    frameCount > 0 ? Math.min(Math.max(0, rawIndex), frameCount - 1) : 0;
  const transitionSourceIndex =
    isPlaying && frameCount > 1
      ? (displayFrameIndex - 1 + frameCount) % frameCount
      : displayFrameIndex;

  return {
    isPlaying,
    speed,
    displayFrameIndex,
    transitionMs: getFrameTransitionDurationMs(
      speed,
      frameDurationsMs?.[transitionSourceIndex]
    ),
    activeZigzagTransition,
    setSpeed,
    togglePlay,
    stopPlayback,
    setExternalPreviewFrameIndex,
  };
}
