import React, { useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import type {
  RoomPlayback,
  RoomSnapshot,
} from '../../../../packages/domain/src/types';
import {
  roomTracks,
  TEST_CATALOG_ID,
} from '../../../../packages/domain/src/timeline';
import AudioPlayback from '../native/NativeAudioPlayback';
import { useRoomPlayback, type AudioClient } from '../useRoomPlayback';
import { Button } from './components';
import { DemoPlayer, timeLabel } from './DemoPlayer';
import { TrackPicker } from './TrackPicker';
import { colors } from './theme';
import type { RoomMember } from './types';

type Props = {
  client: AudioClient;
  track: RoomPlayback;
  catalog?: RoomSnapshot['test_catalog'];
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

export function RoomAudio(props: Props) {
  const [bundled, setBundled] = useState<boolean | null>(null);
  const offered = props.catalog === TEST_CATALOG_ID;
  useEffect(() => {
    if (!offered) return;
    let alive = true;
    AudioPlayback.getCapabilities()
      .then(caps => {
        if (alive) setBundled(caps.testCatalog === true);
      })
      .catch(() => {
        if (alive) setBundled(false);
      });
    return () => {
      alive = false;
    };
  }, [offered]);
  if (
    props.track.item_id !== 'generated-pulse' &&
    offered &&
    bundled === null
  ) {
    return (
      <Text style={styles.body} accessibilityLiveRegion="polite">
        Checking available tracks...
      </Text>
    );
  }
  return <RoomPlayer {...props} hasMusic={offered && !!bundled} />;
}

function RoomPlayer({
  client,
  track,
  catalog,
  members,
  host,
  connected,
  enabled,
  hasMusic,
}: Props & { hasMusic: boolean }) {
  const {
    active,
    ready,
    busy,
    state,
    uncertaintyMs,
    error,
    toggle,
    control,
    select,
  } = useRoomPlayback(client, track, connected);
  const online = members.filter(member => member.connected);
  const count = online.filter(member => member.playback_ready).length;
  const playing = state.status === 'playing' || state.status === 'scheduled';
  const disabled = !connected || !enabled || !ready || busy;
  const song = roomTracks[track.item_id];
  if (song.sourcePage && !hasMusic) {
    return (
      <View style={styles.card}>
        <Text style={styles.body} accessibilityLiveRegion="polite">
          This track is not included in this build.
          {!host && ' Ask the host to choose Pocket pulse.'}
        </Text>
        {host && catalog === TEST_CATALOG_ID && (
          <Button
            label="Switch room to Pocket pulse"
            testID="room-reset-pulse"
            disabled={!connected || !enabled}
            busy={busy}
            onPress={() => select('generated-pulse')}
          />
        )}
        {error && <Text style={styles.error}>{error}</Text>}
      </View>
    );
  }
  const duration = song.durationMs;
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
        <Text
          style={styles.title}
          accessibilityRole="header"
          testID="room-sync-title"
        >
          {song.title}
        </Text>
        {song.sourcePage && (
          <Text
            accessibilityRole="link"
            style={styles.credit}
            onPress={() =>
              Linking.openURL(song.sourcePage).catch(() =>
                Alert.alert('Could not open track credits.'),
              )
            }
          >
            {song.artist} · OpenGameArt · CC0 1.0
          </Text>
        )}
        {!active ? (
          <Text style={styles.body}>
            {host
              ? 'Join audio, then start the track for everyone listening.'
              : 'Join audio to follow the host on this phone.'}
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
                {timeLabel(elapsed)} / {timeLabel(duration)}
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
                text: `${timeLabel(elapsed)} of ${timeLabel(duration)}`,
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
          disabled={!active && (!connected || !enabled || busy)}
          onPress={() => {
            if (active || (connected && enabled)) toggle();
          }}
          hint={
            active
              ? 'Stops this phone only'
              : 'Starts listening if the room is playing'
          }
        />
        {hasMusic && host && (
          <TrackPicker
            current={track.item_id}
            disabled={!enabled || !connected || busy || (active && !ready)}
            onSelect={select}
          />
        )}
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
  credit: {
    color: colors.green,
    textDecorationLine: 'underline',
    fontSize: 14,
    paddingVertical: 8,
  },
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
