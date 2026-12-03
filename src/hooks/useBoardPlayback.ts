import { useCallback, useEffect, useState } from 'react';
import {
  PlaybackSpeed,
  getStepIntervalMs,
  getTransitionDurationMs,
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
  onPlaybackStart?: () => void
): UseBoardPlaybackResult {
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [playbackFrameIndex, setPlaybackFrameIndex] = useState<number | null>(null);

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

  // Vsync-aligned requestAnimationFrame Playback Scheduler
  useEffect(() => {
    if (!isPlaying || frameCount < 2) return;

    onPlaybackStart?.();

    const stepIntervalMs = getStepIntervalMs(speed);
    let rafId = 0;
    let nextTickAt = performance.now() + 90;

    const loop = (now: number) => {
      if (now >= nextTickAt) {
        nextTickAt = now + stepIntervalMs;
        setPlaybackFrameIndex((prev) => {
          const base = prev ?? committedFrameIndex;
          return (base + 1) % frameCount;
        });
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, frameCount, committedFrameIndex, onPlaybackStart]);

  const rawIndex = playbackFrameIndex ?? committedFrameIndex;
  const displayFrameIndex =
    frameCount > 0 ? Math.min(Math.max(0, rawIndex), frameCount - 1) : 0;

  return {
    isPlaying,
    speed,
    displayFrameIndex,
    transitionMs: getTransitionDurationMs(speed),
    setSpeed,
    togglePlay,
    stopPlayback,
    setExternalPreviewFrameIndex,
  };
}
