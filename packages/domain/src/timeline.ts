import type {RoomPlayback, RoomTrackId} from './types.ts';

export const PULSE_DURATION_MS = 24_000;
export const TEST_CATALOG_ID = 'pocketdisco-cc0-test-v1';

export const roomTracks = {
  'generated-pulse': {
    title: 'Pocket pulse', artist: null, sourcePage: null, durationMs: PULSE_DURATION_MS,
  },
  'cc0-electric-v1': {
    title: 'Electric', artist: 'Sudocolon', durationMs: 201_273,
    sourcePage: 'https://opengameart.org/content/electric-0',
  },
  'cc0-technological-messup-v1': {
    title: 'Technological Messup', artist: 'Centurion_of_war', durationMs: 106_667,
    sourcePage: 'https://opengameart.org/content/technological-messup',
  },
  'cc0-technomania101-v1': {
    title: 'Technomania101', artist: 'Fupi', durationMs: 130_307,
    sourcePage: 'https://opengameart.org/content/technomania101-2000s-europop-electronic-dance-music',
  },
} as const;

export function isRoomTrackId(value: unknown): value is RoomTrackId {
  return typeof value === 'string' && Object.hasOwn(roomTracks, value);
}

export function playbackPosition(playback: RoomPlayback, serverMs: number): number {
  const elapsed = playback.status === 'playing'
    ? Math.max(0, serverMs - playback.anchor_server_time_ms) : 0;
  return Math.min(roomTracks[playback.item_id].durationMs, playback.anchor_position_ms + elapsed);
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
