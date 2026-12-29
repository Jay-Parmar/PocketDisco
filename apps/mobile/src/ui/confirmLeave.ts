import { Alert } from 'react-native';
import type { RoomDetails } from './types';

export function confirmLeave(
  room: Pick<RoomDetails, 'host_id' | 'members'>,
  userId: string,
  leave: () => void,
) {
  const message =
    room.members.length === 1
      ? 'Leaving as the last member closes the room and ends the invite.'
      : room.host_id === userId
      ? 'Another member will become host when you leave.'
      : 'You’ll need a valid invite to rejoin.';

  Alert.alert('Leave this room?', message, [
    { text: 'Stay', style: 'cancel' },
    { text: 'Leave room', style: 'destructive', onPress: leave },
  ]);
}
