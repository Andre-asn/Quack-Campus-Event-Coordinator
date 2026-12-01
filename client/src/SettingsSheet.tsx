import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts } from './theme';

type Props = {
  visible: boolean;
  email: string;
  signingOut: boolean;
  // A failed sign out, shown above the button.
  message: string | null;
  onSignOut: () => void;
  onClose: () => void;
};

// Opened from the profile's settings button. Sign out lives here, and only here.
export default function SettingsSheet({ visible, email, signingOut, message, onSignOut, onClose }: Props) {
  const insets = useSafeAreaInsets();
  // Only show a failure from a sign out tried during this visit, not one left over from before.
  const [tried, setTried] = useState(false);

  function close() {
    setTried(false);
    onClose();
  }

  function confirmSignOut() {
    Alert.alert('Sign out?', email, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          setTried(true);
          onSignOut();
        },
      },
    ]);
  }

  return (
    // A fade rather than a slide: the scrim shouldn't travel with the sheet, and it suits Reduce Motion.
    <Modal animationType="fade" onRequestClose={close} transparent visible={visible}>
      <View style={styles.host}>
        {/* Tapping the dimmed profile closes settings; screen readers use the handle button instead. */}
        <Pressable accessible={false} importantForAccessibility="no" onPress={close} style={[StyleSheet.absoluteFill, styles.scrim]} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: insets.bottom + 24 }]}>
          <Pressable
            accessibilityLabel="Close settings"
            accessibilityRole="button"
            hitSlop={{ top: 12, bottom: 12, left: 40, right: 40 }}
            onPress={close}
            style={styles.handleTarget}
          >
            <View style={styles.handle} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>Settings</Text>
          <Text ellipsizeMode="middle" numberOfLines={1} style={styles.account}>
            Signed in as {email}
          </Text>
          {tried && message ? (
            <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.message}>
              {message}
            </Text>
          ) : null}
          <Pressable
            accessibilityLabel={signingOut ? 'Signing out' : 'Sign out'}
            accessibilityRole="button"
            accessibilityState={{ busy: signingOut, disabled: signingOut }}
            disabled={signingOut}
            onPress={confirmSignOut}
            style={({ pressed }) => [styles.signOut, pressed && styles.pressed, signingOut && styles.busy]}
          >
            <Text style={styles.signOutText}>{signingOut ? 'Signing out…' : 'Sign out'}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  host: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  // The scrim colour from Figma 10.
  scrim: {
    backgroundColor: 'rgba(30, 26, 29, 0.36)',
  },
  sheet: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    elevation: 16,
    gap: 12,
    paddingHorizontal: 24,
    paddingTop: 8,
    shadowColor: '#1F0F14',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
  },
  handleTarget: {
    alignSelf: 'center',
    paddingVertical: 8,
  },
  handle: {
    backgroundColor: colors.inputLine,
    borderRadius: 2,
    height: 4,
    width: 32,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.displayBold,
    fontSize: 22,
    lineHeight: 28,
  },
  account: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  message: {
    color: colors.red,
    fontSize: 14,
  },
  signOut: {
    alignItems: 'center',
    borderColor: colors.line,
    borderRadius: 28,
    borderWidth: 1,
    justifyContent: 'center',
    marginTop: 8,
    minHeight: 52,
  },
  signOutText: {
    color: colors.red,
    fontSize: 16,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
  busy: {
    opacity: 0.5,
  },
});
