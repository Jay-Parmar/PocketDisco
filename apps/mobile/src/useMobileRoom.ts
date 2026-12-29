import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { RoomClient } from '../../../packages/domain/src/client';
import { ClientError } from '../../../packages/domain/src/errors';
import type { ClientState } from '../../../packages/domain/src/types';
import DeviceSession from './native/NativeDeviceSession';
import { readSavedSession } from './session';
import type { SavedSession } from './session';

type LocalError = { message: string; connectionClient?: RoomClient };

function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.';
}

function roomUnavailable(error: unknown) {
  return (
    error instanceof ClientError &&
    ([403, 404, 410].includes(error.status ?? 0) ||
      [
        'room_unavailable',
        'not_member',
        'not_a_member',
        'room_closed',
        'room_not_found',
        'forbidden',
      ].includes(error.code))
  );
}

export function useMobileRoom() {
  const [settings] = useState(() => DeviceSession.getSettings());
  const createClient = (url: string) =>
    new RoomClient({
      baseUrl: url,
      allowInsecureHttp: settings.allowLocalServer,
      createCommandId: () => DeviceSession.randomId(),
    });
  const clientRef = useRef<RoomClient | null>(null);
  if (clientRef.current === null)
    clientRef.current = createClient(settings.apiUrl);
  const [state, setState] = useState(clientRef.current.getState());
  const [baseUrl, setBaseUrl] = useState(settings.apiUrl);
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState<'creating' | 'joining' | 'room' | null>(
    null,
  );
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<LocalError | null>(null);
  const [dismissedError, setDismissedError] =
    useState<ClientState['error']>(null);
  const unsubscribe = useRef(() => {});
  const active = useRef(true);
  const effectGeneration = useRef(0);
  const foreground = useRef(AppState.currentState === 'active');
  const foregroundGeneration = useRef(0);
  const hydrating = useRef(true);
  const readyToResume = useRef(false);
  const lastQueued = useRef<string | null | undefined>(undefined);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const savedRoomId = useRef<string | null>(null);
  const savedInvite = useRef<string | null>(null);
  const hadSnapshot = useRef(false);
  const currentUrl = useRef(settings.apiUrl);
  const actionPending = useRef(false);
  const resumeFlight = useRef<{
    client: RoomClient;
    promise: Promise<void>;
  } | null>(null);

  function clearSavedRoom() {
    savedRoomId.current = null;
    savedInvite.current = null;
    hadSnapshot.current = false;
  }

  function connectionFailed(client: RoomClient, failure: unknown) {
    if (!active.current || client !== clientRef.current) return;
    setError(current =>
      current && !current.connectionClient
        ? current
        : { message: message(failure), connectionClient: client },
    );
  }

  function persist(next: ClientState): Promise<void> {
    if (hydrating.current) return Promise.resolve();
    if (next.session === null) {
      clearSavedRoom();
    } else if (next.snapshot) {
      savedRoomId.current = next.snapshot.room_id;
      savedInvite.current = next.inviteCode;
      hadSnapshot.current = true;
    } else if (hadSnapshot.current) {
      clearSavedRoom();
    }
    return queueSave({
      baseUrl: currentUrl.current,
      session: next.session,
      roomId: savedRoomId.current,
      inviteCode: savedInvite.current,
    });
  }

  function queueSave(saved: SavedSession): Promise<void> {
    const record = JSON.stringify(saved);
    if (record === lastQueued.current) return writes.current;
    lastQueued.current = record;
    const operation = writes.current
      .catch(() => {})
      .then(() => DeviceSession.save(record));
    writes.current = operation;
    operation.catch(() => {
      if (lastQueued.current === record) lastQueued.current = undefined;
      if (active.current)
        setError({
          message:
            'Could not save your session securely. Keep the app open and retry.',
        });
    });
    return operation;
  }

  function attach(client: RoomClient, url: string) {
    unsubscribe.current();
    clientRef.current?.disconnect();
    clientRef.current = client;
    currentUrl.current = url;
    setBaseUrl(url);
    setState(client.getState());
    unsubscribe.current = client.subscribe(next => {
      if (!active.current || client !== clientRef.current) return;
      persist(next).catch(() => {});
      setState(next);
      if (next.connection === 'connected' && next.error === null)
        setError(current =>
          current?.connectionClient === client ? null : current,
        );
    });
  }

  async function connectCurrent(client: RoomClient): Promise<void> {
    if (!foreground.current || !readyToResume.current) return;
    if (resumeFlight.current?.client === client)
      return resumeFlight.current.promise;
    const generation = foregroundGeneration.current;
    const task = (async () => {
      if (client.getState().snapshot) {
        await client.reconnect();
      } else if (savedRoomId.current && client.getState().session) {
        try {
          await client.resumeRoom(
            savedRoomId.current,
            savedInvite.current ?? undefined,
          );
        } catch (failure) {
          if (client === clientRef.current && roomUnavailable(failure)) {
            clearSavedRoom();
            await persist(client.getState());
          }
          throw failure;
        }
      } else {
        return;
      }
      if (
        !active.current ||
        client !== clientRef.current ||
        !foreground.current
      ) {
        client.disconnect();
      } else if (
        generation !== foregroundGeneration.current &&
        client.getState().snapshot &&
        client.getState().connection === 'offline'
      ) {
        await client.reconnect();
      }
    })();
    const flight = { client, promise: task };
    resumeFlight.current = flight;
    try {
      await task;
    } finally {
      if (resumeFlight.current === flight) resumeFlight.current = null;
    }
  }

  useEffect(() => {
    const generation = ++effectGeneration.current;
    const isCurrent = () =>
      active.current && effectGeneration.current === generation;
    active.current = true;
    hydrating.current = true;
    readyToResume.current = false;
    foreground.current = AppState.currentState === 'active';
    attach(clientRef.current!, currentUrl.current);
    const lifecycle = AppState.addEventListener('change', status => {
      foreground.current = status === 'active';
      foregroundGeneration.current += 1;
      const client = clientRef.current!;
      if (!foreground.current) {
        client.disconnect();
      } else if (savedRoomId.current && !client.getState().snapshot) {
        run('room', () => connectCurrent(client), client);
      } else {
        connectCurrent(client).catch(failure => {
          if (isCurrent()) connectionFailed(client, failure);
        });
      }
    });
    DeviceSession.load()
      .then(async stored => {
        if (!isCurrent()) return;
        lastQueued.current = stored;
        if (stored) {
          const restored = readSavedSession(
            stored,
            settings.apiUrl,
            settings.allowLocalServer,
          );
          const client = createClient(restored.baseUrl);
          savedRoomId.current = restored.roomId;
          savedInvite.current = restored.inviteCode;
          hadSnapshot.current = false;
          attach(client, restored.baseUrl);
          if (restored.session) client.restoreSession(restored.session);
        }
        hydrating.current = false;
        await persist(clientRef.current!.getState());
        if (!isCurrent()) return;
        readyToResume.current = true;
        const client = clientRef.current!;
        await connectCurrent(client).catch(failure => {
          if (isCurrent()) connectionFailed(client, failure);
        });
      })
      .catch(() => {
        if (isCurrent())
          setError({
            message:
              'Could not reopen your last session. Check your connection or join again.',
          });
      })
      .finally(async () => {
        if (!isCurrent()) return;
        hydrating.current = false;
        await persist(clientRef.current!.getState()).catch(() => {});
        if (!isCurrent()) return;
        readyToResume.current = true;
        setBooting(false);
      });
    return () => {
      active.current = false;
      unsubscribe.current();
      lifecycle.remove();
      clientRef.current!.disconnect();
    };
    // Native configuration stays fixed for this app instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run<T>(
    kind: 'creating' | 'joining' | 'room',
    task: () => Promise<T>,
    connectionClient?: RoomClient,
  ): Promise<T | undefined> {
    if (actionPending.current || !readyToResume.current) return;
    actionPending.current = true;
    setBusy(kind);
    if (!connectionClient) setError(null);
    try {
      return await task();
    } catch (failure) {
      if (connectionClient) connectionFailed(connectionClient, failure);
      else if (kind !== 'room' && savedRoomId.current)
        connectionFailed(clientRef.current!, failure);
      else if (active.current) setError({ message: message(failure) });
    } finally {
      actionPending.current = false;
      if (active.current) setBusy(null);
    }
  }

  async function enterRoom(
    displayName: string,
    enter: (client: RoomClient) => Promise<unknown>,
  ) {
    const previous = clientRef.current!;
    const session = previous.getState().session;
    const newGuest = session?.user.display_name !== displayName;
    // Signing in clears the client's credentials before the request completes.
    const client =
      newGuest && savedRoomId.current
        ? createClient(currentUrl.current)
        : previous;
    if (newGuest) {
      await client.guest(displayName);
      if (client === previous) await persist(client.getState());
      if (!active.current || previous !== clientRef.current) return;
    }
    const generation = foregroundGeneration.current;
    await enter(client);
    if (!active.current || previous !== clientRef.current) {
      client.disconnect();
      return;
    }
    if (!foreground.current) client.disconnect();
    if (client !== previous) {
      const next = client.getState();
      if (!next.snapshot) {
        throw new Error(
          next.error?.message ?? 'This room is no longer available.',
        );
      }
      attach(client, currentUrl.current);
    }
    await persist(client.getState());
    if (
      active.current &&
      client === clientRef.current &&
      foreground.current &&
      generation !== foregroundGeneration.current &&
      client.getState().snapshot &&
      client.getState().connection === 'offline'
    ) {
      await connectCurrent(client);
    }
  }

  return {
    state,
    audioClient: clientRef.current,
    baseUrl,
    booting,
    busy,
    sending,
    canResume:
      savedRoomId.current !== null &&
      state.session !== null &&
      state.snapshot === null,
    error:
      error?.message ??
      (state.error === dismissedError ? null : state.error?.message) ??
      null,
    showServerSettings: settings.allowLocalServer,
    dismissError: () => {
      setError(null);
      setDismissedError(state.error);
    },
    create: (displayName: string, roomName: string) =>
      run('creating', () =>
        enterRoom(displayName, client => client.createRoom(roomName)),
      ),
    join: (displayName: string, inviteCode: string) =>
      run('joining', () =>
        enterRoom(displayName, client => client.joinRoom(inviteCode)),
      ),
    leave: () =>
      run('room', async () => {
        await clientRef.current!.leaveRoom();
        clearSavedRoom();
        await persist(clientRef.current!.getState());
      }),
    setReady: (ready: boolean) =>
      run('room', () => clientRef.current!.setReady(ready)),
    retry: () => {
      const client = clientRef.current!;
      return run('room', () => connectCurrent(client), client);
    },
    send: async (body: string) => {
      setSending(true);
      setError(null);
      try {
        await clientRef.current!.sendChat(body);
      } catch (failure) {
        if (active.current) setError({ message: message(failure) });
        throw failure;
      } finally {
        if (active.current) setSending(false);
      }
    },
    saveServer: async (url: string) =>
      (await run('room', async () => {
        if (url === currentUrl.current) return true;
        if (!settings.allowLocalServer) return false;
        const nextClient = createClient(url);
        const previousClient = clientRef.current!;
        const previousUrl = currentUrl.current;
        unsubscribe.current();
        setState(nextClient.getState());
        try {
          await queueSave({
            baseUrl: url,
            session: null,
            roomId: null,
            inviteCode: null,
          });
        } catch {
          attach(previousClient, previousUrl);
          return false;
        }
        previousClient.signOut();
        clearSavedRoom();
        attach(nextClient, url);
        return true;
      })) === true,
  };
}
