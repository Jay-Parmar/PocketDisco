import type { TimedPlaybackState } from '../../../packages/domain/src/playback';
import type { RoomPlayback } from '../../../packages/domain/src/types';
import {
  playbackPosition,
  roomTracks,
} from '../../../packages/domain/src/timeline';

export function startPlan(
  track: RoomPlayback,
  nowMs: number,
  offsetMs: number,
) {
  const anchor = track.anchor_server_time_ms - offsetMs;
  const at = Math.ceil(Math.max(anchor, nowMs + 500));
  const position = Math.round(playbackPosition(track, at + offsetMs));
  if (position >= roomTracks[track.item_id].durationMs) return null;
  return { at, position };
}

export function needsCorrection(
  track: RoomPlayback,
  actual: TimedPlaybackState,
  offsetMs: number,
) {
  if (track.status !== 'playing' || actual.status !== 'playing') return false;
  const expected = playbackPosition(
    track,
    actual.sampledAtMonotonicMs + offsetMs,
  );
  return Math.abs(actual.positionMs - expected) > 500;
}
