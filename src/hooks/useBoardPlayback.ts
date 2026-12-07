import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PlaybackSpeed,
  getFrameStepDurationMs,
  getFrameTransitionDurationMs,
} from '../engine/animationEngine';

export interface UseBoardPlaybackResult {
  isPlaying: boolean;
  speed: PlaybackSpeed;
  displayFrameIndex: number;
  transitionMs: number;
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
  frameDurationsMs?: ReadonlyArray<number | undefined>
): UseBoardPlaybackResult {
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [playbackFrameIndex, setPlaybackFrameIndex] = useState<number | null>(null);

  const frameDurationsRef = useRef<ReadonlyArray<number | undefined> | undefined>(
    frameDurationsMs
  );
  frameDurationsRef.current = frameDurationsMs;

  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    setPlaybackFrameIndex(null);
  }, []);

  const togglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (prev) {
        setPlaybackFrameIndex(null);
        return false;
      }
      if (frameCount < 2) return false;
      setPlaybackFrameIndex(committedFrameIndex);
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
    }
  }, [frameCount, isPlaying]);

  // Vsync-aligned requestAnimationFrame Playback Scheduler with dynamic per-frame pacing
  useEffect(() => {
    if (!isPlaying || frameCount < 2) return;

    onPlaybackStart?.();

    let activeCursor = Math.min(Math.max(0, committedFrameIndex), frameCount - 1);
    let rafId = 0;
    let nextTickAt = performance.now() + 90;

    const loop = (now: number) => {
      if (now >= nextTickAt) {
        const stepIntervalMs = getFrameStepDurationMs(
          speed,
          frameDurationsRef.current?.[activeCursor]
        );
        activeCursor = (activeCursor + 1) % frameCount;
        nextTickAt = now + stepIntervalMs;
        setPlaybackFrameIndex(activeCursor);
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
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
    setSpeed,
    togglePlay,
    stopPlayback,
    setExternalPreviewFrameIndex,
  };
}
