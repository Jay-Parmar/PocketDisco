import { Alert } from 'react-native';
import { confirmLeave } from '../src/ui/confirmLeave';

const host = {
  user_id: 'sam',
  display_name: 'Sam',
  role: 'host',
  connected: true,
  ready: false,
} as const;
const listener = {
  ...host,
  role: 'listener',
  user_id: 'lee',
  display_name: 'Lee',
  connected: false,
} as const;

afterEach(() => {
  jest.restoreAllMocks();
});

test.each([
  [
    'sam',
    [host],
    'Leaving as the last member closes the room and ends the invite.',
  ],
  ['sam', [host, listener], 'Another member will become host when you leave.'],
  ['lee', [host, listener], 'You’ll need a valid invite to rejoin.'],
] as const)(
  'confirms the effect of leaving for %s with %j',
  (userId, members, message) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const leave = jest.fn();
    confirmLeave({ host_id: 'sam', members }, userId, leave);
    const [title, body, buttons] = alert.mock.calls[0]!;
    expect(title).toBe('Leave this room?');
    expect(body).toBe(message);
    expect(buttons![0]).toMatchObject({ text: 'Stay', style: 'cancel' });
    buttons![0]!.onPress?.();
    expect(leave).not.toHaveBeenCalled();
    expect(buttons![1]).toMatchObject({
      text: 'Leave room',
      style: 'destructive',
    });
    buttons![1]!.onPress?.();
    expect(leave).toHaveBeenCalledTimes(1);
  },
);
