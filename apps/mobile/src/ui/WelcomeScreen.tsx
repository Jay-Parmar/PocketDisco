import React, { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Brand, Button, ErrorBanner, Field, RoomArtwork } from './components';
import { DemoPlayer } from './DemoPlayer';
import { colors } from './theme';
import {
  normalizeInviteCode,
  validateDisplayName,
  validateInviteCode,
  validateRoomName,
  validateServerUrl,
} from './validation';

export type WelcomeScreenProps = {
  serverUrl: string;
  showServerSettings: boolean;
  busy: 'creating' | 'joining' | 'working' | null;
  canResume?: boolean;
  onResume?: () => void;
  error?: string | null;
  onCreate: (values: { displayName: string; roomName: string }) => void;
  onJoin: (values: { displayName: string; inviteCode: string }) => void;
  onSaveServerUrl: (url: string) => boolean | Promise<boolean>;
  onDismissError?: () => void;
};

export function WelcomeScreen({
  serverUrl,
  showServerSettings,
  busy,
  canResume = false,
  onResume,
  error,
  onCreate,
  onJoin,
  onSaveServerUrl,
  onDismissError,
}: WelcomeScreenProps) {
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [displayName, setDisplayName] = useState('');
  const [roomName, setRoomName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [soundCheckOpen, setSoundCheckOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverDraft, setServerDraft] = useState(serverUrl);
  const [serverError, setServerError] = useState<string>();
  const [serverSaved, setServerSaved] = useState(false);
  const [serverSaving, setServerSaving] = useState(false);
  const secondInput = useRef<React.ElementRef<typeof TextInput>>(null);

  useEffect(() => {
    setServerDraft(serverUrl);
  }, [serverUrl]);

  useEffect(() => {
    if (busy) setSoundCheckOpen(false);
  }, [busy]);

  const nameError = submitted ? validateDisplayName(displayName) : undefined;
  const roomError = submitted ? validateRoomName(roomName) : undefined;
  const inviteError = submitted ? validateInviteCode(inviteCode) : undefined;
  const usesUsbRoute = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(
    serverUrl,
  );

  function submit() {
    if (busy) {
      return;
    }
    setSubmitted(true);
    if (validateDisplayName(displayName)) {
      return;
    }
    if (mode === 'create' && !validateRoomName(roomName)) {
      onCreate({ displayName: displayName.trim(), roomName: roomName.trim() });
    } else if (mode === 'join') {
      const code = normalizeInviteCode(inviteCode);
      if (code) onJoin({ displayName: displayName.trim(), inviteCode: code });
    }
  }

  async function saveServer() {
    if (busy || serverSaving) return;
    const nextError = validateServerUrl(serverDraft);
    setServerError(nextError);
    setServerSaved(false);
    if (!nextError) {
      setServerSaving(true);
      try {
        const saved = await onSaveServerUrl(
          serverDraft.trim().replace(/\/+$/, ''),
        );
        setServerSaved(saved);
        if (!saved)
          setServerError('Could not save this address. Please try again.');
      } catch {
        setServerError('Could not save this address. Please try again.');
      } finally {
        setServerSaving(false);
      }
    }
  }

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={styles.screen}
      testID="welcome-screen"
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={styles.content}>
          <Brand />
          <RoomArtwork />
          {canResume && (
            <View style={styles.resumeCard}>
              <Text style={styles.serverTitle}>Your room is still saved.</Text>
              <Button
                label="Return to your room"
                onPress={() => onResume?.()}
                busy={!!busy}
                testID="resume-room-button"
              />
            </View>
          )}
          <View style={styles.form}>
            <View style={styles.tabs} accessibilityRole="tablist">
              {(['create', 'join'] as const).map(tab => (
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{
                    selected: mode === tab,
                    disabled: !!busy,
                  }}
                  disabled={!!busy}
                  testID={`${tab}-tab`}
                  key={tab}
                  onPress={() => {
                    setMode(tab);
                    setSubmitted(false);
                  }}
                  style={({ pressed }) => [
                    styles.tab,
                    mode === tab && styles.activeTab,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.tabText}>
                    {tab === 'create' ? 'Create a room' : 'Join friends'}
                  </Text>
                </Pressable>
              ))}
            </View>
            {error ? (
              <ErrorBanner message={error} onDismiss={onDismissError} />
            ) : null}
            <Field
              label="Your name"
              placeholder="What should we call you?"
              value={displayName}
              onChangeText={setDisplayName}
              maxLength={40}
              autoCapitalize="words"
              autoCorrect={false}
              editable={!busy}
              returnKeyType="next"
              onSubmitEditing={() => secondInput.current?.focus()}
              error={nameError}
              testID="display-name-input"
            />
            {mode === 'create' ? (
              <Field
                label="Room name"
                inputRef={secondInput}
                placeholder="Friday night feels"
                value={roomName}
                onChangeText={setRoomName}
                maxLength={80}
                editable={!busy}
                returnKeyType="go"
                onSubmitEditing={submit}
                error={roomError}
                testID="room-name-input"
              />
            ) : (
              <Field
                label="Invite code"
                inputRef={secondInput}
                placeholder="12-character room code"
                hint="Paste the full invite or enter the 12-character code."
                value={inviteCode}
                onChangeText={value =>
                  setInviteCode(normalizeInviteCode(value) || value)
                }
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!busy}
                returnKeyType="go"
                onSubmitEditing={submit}
                error={inviteError}
                testID="invite-code-input"
                style={styles.codeInput}
              />
            )}
            <Button
              label={
                busy === 'creating'
                  ? 'Creating your room...'
                  : busy === 'joining'
                  ? 'Joining your friends...'
                  : busy === 'working'
                  ? 'Please wait...'
                  : mode === 'create'
                  ? 'Create my room'
                  : 'Join the room'
              }
              onPress={submit}
              busy={!!busy}
              testID={
                mode === 'create' ? 'create-room-button' : 'join-room-button'
              }
            />
            <Text style={styles.formNote}>
              Invite-only. Up to 25 people. Chat together, try audio locally.
            </Text>
          </View>
          <Button
            label="Try an offline sound check"
            hint="Preview a 24-second clip on this phone without joining a room"
            tone="quiet"
            style={styles.soundCheckButton}
            disabled={!!busy || serverSaving}
            onPress={() => {
              Keyboard.dismiss();
              setSoundCheckOpen(true);
            }}
            testID="sound-check-button"
          />
          {showServerSettings && (
            <View style={styles.serverSection}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  expanded: settingsOpen,
                  disabled: !!busy,
                }}
                disabled={!!busy}
                onPress={() => setSettingsOpen(!settingsOpen)}
                testID="server-settings-toggle"
                style={styles.serverToggle}
              >
                <Text style={styles.serverTitle}>Development server</Text>
                <Text style={styles.serverAction}>
                  {settingsOpen ? 'Close' : 'Edit'}
                </Text>
              </Pressable>
              {settingsOpen ? (
                <View style={styles.serverForm}>
                  <Field
                    label="Server address"
                    hint="Local testing only. This setting is hidden in release builds."
                    value={serverDraft}
                    onChangeText={value => {
                      setServerDraft(value);
                      setServerSaved(false);
                      setServerError(undefined);
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    returnKeyType="done"
                    onSubmitEditing={saveServer}
                    editable={!busy && !serverSaving}
                    error={serverError}
                    testID="server-url-input"
                  />
                  <Button
                    label="Save server address"
                    tone="outline"
                    onPress={saveServer}
                    disabled={!!busy}
                    busy={serverSaving}
                    testID="save-server-button"
                  />
                  {serverSaved && (
                    <Text accessibilityLiveRegion="polite" style={styles.saved}>
                      Server address saved.
                    </Text>
                  )}
                </View>
              ) : (
                <Text style={styles.serverAddress}>{serverUrl}</Text>
              )}
              {usesUsbRoute && (
                <Text
                  style={styles.connectionHelp}
                  testID="server-connection-help"
                >
                  USB test route. Keep this phone connected to the test PC with
                  its server tunnel running.
                </Text>
              )}
            </View>
          )}
          <Text style={styles.footer}>
            A shared room. Your own corner of it.
          </Text>
        </View>
      </ScrollView>
      {soundCheckOpen && !busy && (
        <SoundCheck onClose={() => setSoundCheckOpen(false)} />
      )}
    </KeyboardAvoidingView>
  );
}

function SoundCheck({ onClose }: { onClose: () => void }) {
  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.screen}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.content}>
            <View style={styles.soundCheckHeader}>
              <Text accessibilityRole="header" style={styles.soundCheckTitle}>
                Sound check
              </Text>
              <Button
                label="Done"
                hint="Stop the demo and return to rooms"
                tone="outline"
                onPress={onClose}
                testID="close-sound-check-button"
              />
            </View>
            <DemoPlayer enabled />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  scrollContent: { flexGrow: 1, paddingHorizontal: 20, paddingVertical: 20 },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 20 },
  form: { gap: 16 },
  soundCheckButton: { backgroundColor: colors.greenWash },
  soundCheckHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
  },
  soundCheckTitle: {
    color: colors.ink,
    fontWeight: '800',
    fontSize: 24,
    letterSpacing: -0.6,
  },
  resumeCard: {
    gap: 12,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.paper,
  },
  tabs: {
    flexDirection: 'row',
    gap: 4,
    backgroundColor: '#E9E9DF',
    borderRadius: 17,
    padding: 4,
  },
  tab: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeTab: { backgroundColor: colors.paper },
  tabText: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  pressed: { opacity: 0.7 },
  codeInput: { letterSpacing: 1.3 },
  formNote: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  serverSection: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 8,
  },
  serverToggle: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  serverTitle: {
    fontSize: 14,
    color: colors.muted,
    fontWeight: '600',
    flex: 1,
  },
  serverAction: { fontSize: 14, color: colors.ink, fontWeight: '700' },
  serverAddress: { fontSize: 12, color: colors.muted, lineHeight: 18 },
  connectionHelp: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 18,
    marginTop: 8,
  },
  serverForm: { gap: 14, paddingTop: 8 },
  saved: { fontSize: 13, lineHeight: 19, color: colors.green },
  footer: {
    fontSize: 12,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 18,
  },
});
