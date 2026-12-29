import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { RoomTrackId } from '../../../../packages/domain/src/types';
import { roomTracks } from '../../../../packages/domain/src/timeline';
import { Button } from './components';
import { timeLabel } from './DemoPlayer';
import { colors } from './theme';

type Props = {
  current: RoomTrackId;
  disabled: boolean;
  onSelect: (item: RoomTrackId) => Promise<void>;
};

const ids = Object.keys(roomTracks) as RoomTrackId[];

export function TrackPicker({ current, disabled, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.container}>
      <Button
        label={open ? 'Close track list' : 'Choose track'}
        tone="outline"
        testID="room-track-picker"
        disabled={disabled}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <>
          <Text style={styles.note}>
            Changing tracks pauses everyone. Press play when listeners are
            ready.
          </Text>
          {ids.map(id => {
            const track = roomTracks[id];
            const selected = current === id;
            return (
              <Pressable
                key={id}
                testID={`room-track-${id}`}
                accessibilityRole="button"
                accessibilityState={{
                  selected,
                  disabled: disabled || selected,
                }}
                disabled={disabled || selected}
                onPress={() => {
                  setOpen(false);
                  onSelect(id);
                }}
                style={({ pressed }) => [
                  styles.item,
                  selected && styles.selected,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.record}>
                  <View style={[styles.label, selected && styles.playing]} />
                </View>
                <View style={styles.info}>
                  <Text style={styles.name}>{track.title}</Text>
                  <Text style={styles.note}>
                    {track.artist ?? 'Sound check'}
                  </Text>
                </View>
                <Text style={styles.time}>{timeLabel(track.durationMs)}</Text>
              </Pressable>
            );
          })}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  note: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    borderRadius: 16,
    padding: 12,
    backgroundColor: colors.paper,
  },
  selected: { backgroundColor: colors.lime },
  pressed: { opacity: 0.7 },
  record: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.ink,
  },
  label: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.coral,
  },
  playing: { backgroundColor: colors.lime },
  info: { flex: 1 },
  name: { fontSize: 15, color: colors.ink, fontWeight: '700' },
  time: { fontSize: 13, color: colors.ink, fontVariant: ['tabular-nums'] },
});
