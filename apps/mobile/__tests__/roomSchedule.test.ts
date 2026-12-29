import type { RoomPlayback } from '../../../packages/domain/src/types';
import { emptyPlayback } from '../src/playback';
import { startPlan, needsCorrection } from '../src/roomSchedule';

const track: RoomPlayback = {
  item_id: 'generated-pulse',
  revision: 1,
  status: 'playing',
  anchor_position_ms: 3000,
  anchor_server_time_ms: 102500,
};

test('two native clocks target one server instant', () => {
  expect(startPlan(track, 5000, 95000)).toEqual({ at: 7500, position: 3000 });
  expect(startPlan(track, 3000, 97000)).toEqual({ at: 5500, position: 3000 });
});

test('late listeners catch up at the scheduled instant, not at receipt', () => {
  expect(startPlan(track, 9000, 95000)).toEqual({ at: 9500, position: 5000 });
  expect(startPlan(track, 28300, 95000)).toBeNull();
});

test('late arrivals use the selected song duration past the pulse ending', () => {
  const song = { ...track, item_id: 'cc0-electric-v1' as const };
  expect(startPlan(song, 65000, 95000)).toEqual({ at: 65500, position: 61000 });
  expect(startPlan(song, 206000, 95000)).toBeNull();
});

test('small playhead differences and focus interruptions do not trigger a seek', () => {
  const actual = {
    ...emptyPlayback,
    status: 'playing' as const,
    positionMs: 4500,
    sampledAtMonotonicMs: 9000,
  };
  expect(needsCorrection(track, actual, 95000)).toBe(false);
  expect(needsCorrection(track, { ...actual, positionMs: 4000 }, 95000)).toBe(
    false,
  );
  expect(needsCorrection(track, { ...actual, positionMs: 3999 }, 95000)).toBe(
    true,
  );
  expect(
    needsCorrection(
      track,
      { ...actual, status: 'paused', positionMs: 0 },
      95000,
    ),
  ).toBe(false);
});
