import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RoomPlayback } from '../../../../packages/domain/src/types';
import { demoTrack } from '../playback';
import { useRoomPlayback, type AudioClient } from '../useRoomPlayback';
import { Button } from './components';
import { DemoPlayer } from './DemoPlayer';
import { colors } from './theme';
import type { RoomMember } from './types';

type Props = {
  client: AudioClient;
  track: RoomPlayback;
  members: readonly RoomMember[];
  host: boolean;
  connected: boolean;
  enabled: boolean;
};

const labels = {
  idle: 'Preparing',
  preparing: 'Preparing',
  ready: 'Ready',
  scheduled: 'Starting together',
  playing: 'Playing',
  paused: 'Paused',
  ended: 'Finished',
  error: 'Stopped',
};

function timestamp(ms: number) {
  return `0:${String(Math.floor(ms / 1000)).padStart(2, '0')}`;
}

export function RoomAudio({
  client,
  track,
  members,
  host,
  connected,
  enabled,
}: Props) {
  const { active, ready, busy, state, uncertaintyMs, error, toggle, control } =
    useRoomPlayback(client, track, connected);
  const online = members.filter(member => member.connected);
  const count = online.filter(member => member.playback_ready).length;
  const playing = state.status === 'playing' || state.status === 'scheduled';
  const disabled = !connected || !enabled || !ready || busy;
  const duration = demoTrack.durationMs;
  const elapsed = Math.min(duration, state.positionMs);
  const width: `${number}%` = `${(elapsed / duration) * 100}%`;
  const status = !connected
    ? 'Reconnecting'
    : ready
    ? labels[state.status]
    : 'Preparing';
  return (
    <>
      <View style={styles.card} testID="room-sync">
        <View style={styles.row}>
          <Text style={styles.badge}>ROOM SYNC</Text>
          <Text
            style={styles.count}
          >{`${count} of ${online.length} ready`}</Text>
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {demoTrack.title}
        </Text>
        {!active ? (
          <Text style={styles.body}>
            {host
              ? 'Join the 24-second demo, then start it for everyone who joined.'
              : 'Join the 24-second demo to follow the host on this phone.'}
          </Text>
        ) : (
          <View style={styles.panel}>
            <View style={styles.row}>
              <Text
                style={styles.status}
                accessibilityLiveRegion="polite"
                testID="room-sync-status"
              >
                {status}
              </Text>
              <Text style={styles.time}>
                {timestamp(elapsed)} / {timestamp(duration)}
              </Text>
            </View>
            <View
              style={styles.progress}
              testID="room-sync-progress"
              accessibilityRole="progressbar"
              accessibilityLabel="Room playhead on this phone"
              accessibilityValue={{
                min: 0,
                max: duration,
                now: elapsed,
                text: `${timestamp(elapsed)} of ${timestamp(duration)}`,
              }}
            >
              <View style={[styles.fill, { width }]} />
            </View>
            <View style={styles.row}>
              <Text style={styles.detail}>
                {host ? 'You host' : 'Following host'}
              </Text>
              {uncertaintyMs !== null && (
                <Text style={styles.detail}>Clock ±{uncertaintyMs} ms</Text>
              )}
            </View>
          </View>
        )}
        {error && (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}
        {host && active && (
          <>
            <Button
              testID="room-sync-play-pause"
              label={
                playing
                  ? 'Pause for everyone'
                  : state.status === 'ended'
                  ? 'Replay for everyone'
                  : 'Play for everyone'
              }
              tone="lime"
              disabled={disabled}
              busy={busy}
              onPress={() => {
                if (!disabled) control(playing ? 'pause' : 'play');
              }}
            />
            <View style={styles.row}>
              <Button
                label="Back 5 seconds"
                testID="room-sync-seek-back"
                style={styles.seek}
                tone="dark"
                disabled={disabled}
                onPress={() => {
                  if (!disabled) control('seek', -5000);
                }}
              />
              <Button
                label="Forward 5 seconds"
                testID="room-sync-seek-forward"
                style={styles.seek}
                tone="dark"
                disabled={disabled}
                onPress={() => {
                  if (!disabled) control('seek', 5000);
                }}
              />
            </View>
          </>
        )}
        <Button
          label={active ? 'Stop listening' : 'Join room audio'}
          tone={active ? 'outline' : 'dark'}
          testID="room-sync-toggle"
          disabled={!active && (!connected || !enabled)}
          onPress={() => {
            if (active || (connected && enabled)) toggle();
          }}
          hint={
            active
              ? 'Stops this phone only'
              : 'Starts listening if the room is playing'
          }
        />
      </View>
      {!active && <DemoPlayer enabled={enabled} />}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 24,
    gap: 10,
    backgroundColor: colors.greenWash,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  badge: {
    fontSize: 11,
    letterSpacing: 1.2,
    fontWeight: '800',
    color: colors.green,
  },
  count: { fontSize: 13, color: colors.ink, fontWeight: '700' },
  title: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: colors.ink,
  },
  body: { fontSize: 14, lineHeight: 20, color: colors.ink },
  panel: {
    padding: 14,
    gap: 10,
    backgroundColor: colors.ink,
    borderRadius: 16,
  },
  status: { fontSize: 15, color: colors.lime, fontWeight: '700' },
  time: { fontSize: 13, color: colors.paper, fontVariant: ['tabular-nums'] },
  detail: { fontSize: 12, color: colors.line },
  progress: {
    backgroundColor: colors.muted,
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: { height: 7, backgroundColor: colors.lime },
  seek: { paddingHorizontal: 8, flexGrow: 1 },
  error: { fontSize: 14, lineHeight: 20, color: colors.error },
});
