import type {RoomPlayback} from './types.ts';

export const PULSE_DURATION_MS = 24_000;

export function playbackPosition(playback: RoomPlayback, serverMs: number): number {
  const elapsed = playback.status === 'playing'
    ? Math.max(0, serverMs - playback.anchor_server_time_ms) : 0;
  return Math.min(PULSE_DURATION_MS, playback.anchor_position_ms + elapsed);
}

export type ClockSample = {sentMs: number; receivedMs: number; serverMs: number};
export type ClockEstimate = {offsetMs: number; uncertaintyMs: number};

export function estimateClock(samples: readonly ClockSample[]): ClockEstimate | null {
  const fastest = samples
    .filter(({sentMs, receivedMs, serverMs}) =>
      sentMs >= 0 && receivedMs >= sentMs && receivedMs <= Number.MAX_SAFE_INTEGER
      && Number.isSafeInteger(serverMs) && serverMs >= 0)
    .map(({sentMs, receivedMs, serverMs}) => {
      const delay = (receivedMs - sentMs) / 2;
      return {delay, offset: serverMs - sentMs - delay};
    })
    .sort((a, b) => a.delay - b.delay)
    .slice(0, 3);
  const medianDelay = fastest[1]?.delay;
  const [low, offsetMs, high] = fastest.map(sample => sample.offset).sort((a, b) => a - b);
  if (medianDelay === undefined || low === undefined || offsetMs === undefined || high === undefined) return null;
  // For three samples the median absolute deviation is the smaller adjacent gap.
  const jitter = Math.min(offsetMs - low, high - offsetMs);
  return {offsetMs, uncertaintyMs: medianDelay + jitter};
}
