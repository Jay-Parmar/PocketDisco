import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { RoomClient } from '../../../packages/domain/src/client';
import type {
  ConnectionState,
  RoomPlayback,
  RoomTrackId,
} from '../../../packages/domain/src/types';
import {
  estimateClock,
  playbackPosition,
  roomTracks,
  type ClockSample,
} from '../../../packages/domain/src/timeline';
import AudioPlayback from './native/NativeAudioPlayback';
import {
  createPlaybackProvider,
  emptyPlayback,
  playbackMessage,
} from './playback';
import { needsCorrection, startPlan } from './roomSchedule';

export type AudioClient = Pick<
  RoomClient,
  'sampleClock' | 'setPlaybackReady' | 'controlPlayback' | 'selectTrack'
> & { getState(): { connection: ConnectionState } };
const player = createPlaybackProvider(AudioPlayback);
const poorTiming =
  'Timing is unstable. Check your connection and join audio again.';

async function sample(client: AudioClient): Promise<ClockSample> {
  const sentMs = (await player.getTimedState()).sampledAtMonotonicMs;
  const serverMs = await client.sampleClock();
  const receivedMs = (await player.getTimedState()).sampledAtMonotonicMs;
  return { sentMs, serverMs, receivedMs };
}

export function useRoomPlayback(
  client: AudioClient,
  track: RoomPlayback,
  connected: boolean,
) {
  const [active, setActive] = useState(false);
  const [preparedId, setPreparedId] = useState<RoomTrackId | null>(null);
  const ready = preparedId === track.item_id;
  const [state, setState] = useState(emptyPlayback);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uncertaintyMs, setUncertainty] = useState<number | null>(null);
  const offset = useRef(0);
  const session = useRef(0);
  const sending = useRef(false);

  const stop = useCallback((reason: string | null) => {
    setActive(false);
    setError(reason);
  }, []);

  useEffect(() => {
    if (!active) return;
    const listener = AppState.addEventListener('change', status => {
      if (status !== 'active') stop(null);
    });
    return () => listener.remove();
  }, [active, stop]);

  useEffect(() => {
    setPreparedId(null);
    setBusy(false);
    setState(emptyPlayback);
    setUncertainty(null);
    if (!active || !connected) return;
    const version = session.current;
    let alive = true;
    let announced = false;
    let refresh: ReturnType<typeof setTimeout>;
    const samples: ClockSample[] = [];

    async function calibrate(count: number) {
      try {
        for (let i = 0; i < count && alive; i++) {
          samples.push(await sample(client));
          if (samples.length > 7) samples.shift();
        }
        if (!alive) return;
        const clock = estimateClock(samples);
        if (!clock || clock.uncertaintyMs > 150) {
          stop(poorTiming);
          return;
        }
        offset.current = clock.offsetMs;
        setUncertainty(Math.ceil(clock.uncertaintyMs));
        if (!announced) {
          announced = true;
          try {
            await client.setPlaybackReady(true, track.item_id);
          } catch (failure) {
            if (!alive) return;
            if (
              typeof failure !== 'object' ||
              failure === null ||
              !('code' in failure) ||
              failure.code !== 'conflict'
            )
              throw failure;
            // The replacement snapshot restarts preparation for the new track.
            announced = false;
            refresh = setTimeout(
              () => stop('Track changed. Join audio again.'),
              5000,
            );
            return;
          }
          if (!alive) return;
          setPreparedId(track.item_id);
        }
        refresh = setTimeout(() => calibrate(1), 10000);
      } catch {
        if (alive) stop(poorTiming);
      }
    }

    player
      .prepare(track.item_id, 0)
      .then(next => {
        if (!alive) return;
        if (next.itemId !== track.item_id || next.status !== 'ready') {
          stop('Could not prepare this track. Join audio again.');
          return;
        }
        setState(next);
        calibrate(7);
      })
      .catch(failure => {
        if (alive) stop(playbackMessage(failure));
      });
    return () => {
      alive = false;
      session.current = version + 1;
      sending.current = false;
      clearTimeout(refresh);
      player.disconnect().catch(() => {});
      if (announced && client.getState().connection === 'connected') {
        client.setPlaybackReady(false).catch(() => {});
      }
    };
  }, [active, client, connected, stop, track.item_id]);

  // Room chat and presence create fresh objects, not new audio commands.
  const {
    status,
    revision,
    item_id,
    anchor_position_ms,
    anchor_server_time_ms,
  } = track;
  useEffect(() => {
    if (!active || !connected || !ready) return;
    const timeline = {
      status,
      revision,
      item_id,
      anchor_position_ms,
      anchor_server_time_ms,
    };
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let checkedAt = 0;
    let corrections = 0;

    async function follow(apply: boolean) {
      try {
        let next = await player.getTimedState();
        if (!alive) return;
        if (next.errorCode)
          return stop(playbackMessage({ code: next.errorCode }));
        if (apply && status === 'paused') {
          next = await player.seek(
            Math.min(
              anchor_position_ms,
              next.durationMs || roomTracks[item_id].durationMs,
            ),
          );
        } else if (status === 'playing') {
          if (!apply && next.status === 'paused') {
            return stop('Audio was interrupted. Join audio again when ready.');
          }
          if (!apply && next.sampledAtMonotonicMs - checkedAt >= 2000) {
            checkedAt = next.sampledAtMonotonicMs;
            if (needsCorrection(timeline, next, offset.current)) {
              if (++corrections >= 3) return stop(poorTiming);
              apply = true;
            }
          }
          if (apply) {
            if (
              next.status === 'ended' ||
              next.status === 'preparing' ||
              next.itemId !== item_id
            ) {
              next = await player.prepare(item_id, 0);
              if (!alive) return;
            }
            const plan = startPlan(
              timeline,
              next.sampledAtMonotonicMs,
              offset.current,
            );
            if (!plan) {
              const end = await player.seek(
                Math.min(next.durationMs, roomTracks[item_id].durationMs),
              );
              if (alive) setState({ ...end, status: 'ended' });
              return;
            }
            next = await player.playAt(plan.at, plan.position);
          }
        }
        if (!alive) return;
        setState(next);
        timer = setTimeout(() => follow(false), 500);
      } catch (failure) {
        if (alive) stop(playbackMessage(failure));
      }
    }

    follow(true);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [
    active,
    connected,
    ready,
    stop,
    status,
    revision,
    item_id,
    anchor_position_ms,
    anchor_server_time_ms,
  ]);

  function toggle() {
    if (active) stop(null);
    else if (connected && AppState.currentState === 'active') {
      setError(null);
      setActive(true);
    }
  }

  async function send(command: (version: number) => Promise<void>) {
    if (!connected || sending.current) return;
    const version = session.current;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await command(version);
    } catch {
      if (version === session.current)
        setError('Room control failed. Check the room and try again.');
    } finally {
      if (version === session.current) {
        sending.current = false;
        setBusy(false);
      }
    }
  }

  async function select(id: RoomTrackId) {
    if (id === item_id) return;
    await send(async () => {
      await client.selectTrack(id, revision);
    });
  }

  async function control(action: 'play' | 'pause' | 'seek', deltaMs = 0) {
    if (!active || !ready) return;
    await send(async version => {
      let position: number | undefined;
      if (action === 'seek') {
        const { sampledAtMonotonicMs } = await player.getTimedState();
        if (version !== session.current) return;
        const current = playbackPosition(
          track,
          sampledAtMonotonicMs + offset.current,
        );
        position = Math.min(
          roomTracks[track.item_id].durationMs,
          Math.max(0, Math.round(current + deltaMs)),
        );
      }
      await client.controlPlayback(action, revision, position);
    });
  }

  return {
    active,
    ready,
    busy,
    state,
    uncertaintyMs,
    error,
    toggle,
    control,
    select,
  };
}
