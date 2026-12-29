import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import type { RoomPlayback } from '../../../packages/domain/src/types';
import AudioPlayback from '../src/native/NativeAudioPlayback';
import { emptyPlayback } from '../src/playback';
import { useRoomPlayback } from '../src/useRoomPlayback';

const native = jest.mocked(AudioPlayback);
const client = {
  getState: jest.fn((): { connection: 'connected' | 'offline' } => ({
    connection: 'connected',
  })),
  sampleClock: jest.fn(async () => 100000),
  setPlaybackReady: jest.fn(async (_ready: boolean) => 'ack'),
  controlPlayback: jest.fn(async () => 'ack'),
  selectTrack: jest.fn(async () => 'ack'),
};
const playing: RoomPlayback = {
  item_id: 'generated-pulse',
  revision: 1,
  status: 'playing',
  anchor_position_ms: 0,
  anchor_server_time_ms: 102500,
};
const prepared = {
  ...emptyPlayback,
  itemId: playing.item_id,
  status: 'ready',
  durationMs: 24000,
  sampledAtMonotonicMs: 5000,
};
let controls: ReturnType<typeof useRoomPlayback>;
let root: ReactTestRenderer.ReactTestRenderer;
let lifecycle: (state: AppStateStatus) => void;

function Probe({
  track,
  connected,
}: {
  track: RoomPlayback;
  connected: boolean;
}) {
  controls = useRoomPlayback(client, track, connected);
  return null;
}

async function update(track = playing, connected = true) {
  await act(async () =>
    root.update(<Probe track={track} connected={connected} />),
  );
}

async function toggle() {
  await act(async () => {
    controls.toggle();
  });
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, handler) => {
    lifecycle = handler;
    return { remove: jest.fn() };
  });
  native.getTimedState.mockResolvedValue(prepared);
  await act(async () => {
    root = ReactTestRenderer.create(<Probe track={playing} connected />);
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('opts in before preparing and never schedules twice for chat changes', async () => {
  expect(native.prepare).not.toHaveBeenCalled();
  expect(client.sampleClock).not.toHaveBeenCalled();
  await toggle();
  expect(client.sampleClock).toHaveBeenCalledTimes(7);
  expect(client.setPlaybackReady).toHaveBeenCalledWith(true, playing.item_id);
  expect(native.playAt).toHaveBeenCalledWith(7500, 0);
  await update({ ...playing });
  expect(native.playAt).toHaveBeenCalledTimes(1);
  await toggle();
  expect(client.setPlaybackReady).toHaveBeenLastCalledWith(false);
  expect(native.disconnect).toHaveBeenCalledTimes(1);
});

test('a pause supersedes a queued start and lands on the server position', async () => {
  await toggle();
  await update({
    ...playing,
    status: 'paused',
    revision: 2,
    anchor_position_ms: 3100,
  });
  expect(native.seek).toHaveBeenCalledWith(3100);
  expect(controls.state.status).toBe('paused');
  await act(async () => {
    controls.control('seek', 5000);
  });
  expect(client.controlPlayback).toHaveBeenCalledWith('seek', 2, 8100);
  expect(native.seek).toHaveBeenCalledTimes(1);
});

test('background drops consent even when the room reconnects', async () => {
  await toggle();
  await act(async () => lifecycle('background'));
  await update(playing, false);
  await act(async () => lifecycle('active'));
  await update();
  expect(controls.active).toBe(false);
  expect(native.playAt).toHaveBeenCalledTimes(1);
});

test('foreground socket recovery resamples before catching up', async () => {
  await toggle();
  await update(playing, false);
  expect(native.disconnect).toHaveBeenCalledTimes(1);
  await update({ ...playing, anchor_server_time_ms: 96000 });
  expect(client.sampleClock).toHaveBeenCalledTimes(14);
  expect(native.playAt).toHaveBeenLastCalledWith(5500, 4500);
});

test('a new song waits for its own preparation and clock before following', async () => {
  await toggle();
  const song = {
    ...playing,
    item_id: 'cc0-electric-v1' as const,
    revision: 2,
    anchor_position_ms: 65000,
  };
  const loaded = { ...prepared, itemId: song.item_id, durationMs: 201273 };
  let finish!: () => void;
  native.prepare.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = () => resolve(loaded);
      }),
  );
  await update(song);
  expect(controls.ready).toBe(false);
  expect(native.playAt).toHaveBeenCalledTimes(1);
  expect(native.prepare).toHaveBeenCalledTimes(2);
  expect(client.setPlaybackReady).toHaveBeenLastCalledWith(false);
  native.getTimedState.mockResolvedValue(loaded);
  await act(async () => finish());
  expect(client.setPlaybackReady).toHaveBeenLastCalledWith(true, song.item_id);
  expect(native.playAt).toHaveBeenLastCalledWith(7500, 65000);
  await act(async () => controls.control('seek', 5000));
  expect(client.controlPlayback).toHaveBeenCalledWith('seek', 2, 70000);
});

test('a mismatched player never advertises readiness for a song', async () => {
  await update({ ...playing, item_id: 'cc0-electric-v1' });
  await toggle();
  expect(client.setPlaybackReady).not.toHaveBeenCalled();
  expect(controls.active).toBe(false);
  expect(native.playAt).not.toHaveBeenCalled();
});

test('a stale readiness response leaves the listener opted in for the next song', async () => {
  client.setPlaybackReady.mockRejectedValueOnce({ code: 'conflict' });
  await toggle();
  expect(controls.active).toBe(true);
  expect(controls.ready).toBe(false);
  expect(native.playAt).not.toHaveBeenCalled();
  const itemId = 'cc0-electric-v1';
  const loaded = { ...prepared, itemId, durationMs: 201273 };
  native.prepare.mockResolvedValueOnce(loaded);
  native.getTimedState.mockResolvedValue(loaded);
  await update({ ...playing, item_id: itemId, status: 'paused', revision: 2 });
  expect(client.setPlaybackReady).toHaveBeenLastCalledWith(true, itemId);
  expect(controls.ready).toBe(true);
  expect(controls.error).toBeNull();
  expect(native.playAt).not.toHaveBeenCalled();
});

test('a listener arriving after the end waits for the next host start', async () => {
  await update({ ...playing, anchor_server_time_ms: 75000 });
  await toggle();
  expect(controls.state.status).toBe('ended');
  expect(native.playAt).not.toHaveBeenCalled();
  expect(controls.error).toBeNull();
  await update({ ...playing, revision: 2 });
  expect(native.playAt).toHaveBeenCalledWith(7500, 0);
});

test('teardown does not send an unready command on a closed socket', async () => {
  await toggle();
  client.getState.mockReturnValueOnce({ connection: 'offline' });
  await update(playing, false);
  expect(client.setPlaybackReady).toHaveBeenCalledTimes(1);
});

test('slow clock samples keep the listener out of the ready count', async () => {
  let now = 5000;
  native.getTimedState.mockImplementation(async () => {
    now += 400;
    return { ...prepared, sampledAtMonotonicMs: now };
  });
  await toggle();
  expect(controls.active).toBe(false);
  expect(controls.error).toMatch(/timing/i);
  expect(client.setPlaybackReady).not.toHaveBeenCalled();
  expect(native.playAt).not.toHaveBeenCalled();
});

test('a focus interruption does not restart playback from a later update', async () => {
  await toggle();
  native.getTimedState.mockResolvedValue({ ...prepared, status: 'paused' });
  await act(async () => {
    jest.advanceTimersByTime(500);
  });
  expect(controls.active).toBe(false);
  expect(controls.error).toMatch(/interrupted/);
  await update({ ...playing, revision: 2 });
  expect(native.playAt).toHaveBeenCalledTimes(1);
});

test('drift correction reschedules at most twice per playback revision', async () => {
  await toggle();
  for (const time of [9500, 11500, 13500]) {
    native.getTimedState.mockResolvedValue({
      ...prepared,
      status: 'playing',
      sampledAtMonotonicMs: time,
      positionMs: time - 8500,
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
  }
  expect(native.playAt).toHaveBeenCalledTimes(3);
  expect(native.playAt).toHaveBeenLastCalledWith(12000, 4500);
  expect(controls.active).toBe(false);
  expect(controls.error).toMatch(/timing/i);
});
