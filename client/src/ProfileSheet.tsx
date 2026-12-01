import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { initials } from './HostAvatar';
import type { MyEventsTab } from './myEvents';
import MyEventsTabs from './MyEventsTabs';
import TurnoutChart from './TurnoutChart';
import type { CurrentUser } from './sessionStore';
import { formatTurnout, loadHostStats, type HostStats } from './stats';
// Reanimated's withTiming needs the worklet easing, not core Animated's easeOut.
import { colors, fonts, sheetEaseOut as easeOut } from './theme';

type Props = {
  sessionId: string;
  user: CurrentUser;
  signingOut: boolean;
  // A failed sign out, shown above the button.
  signOutMessage: string | null;
  onSignOut: () => void;
  onClose: () => void;
  tab: MyEventsTab;
  onTabChange: (tab: MyEventsTab) => void;
  onOpenEvent: (id: string, token: string | null) => void;
};

type State =
  | { status: 'loading' }
  | { status: 'loaded'; stats: HostStats }
  | { status: 'failed'; message: string; retry: boolean };

// Frame 10 "Profile" in the Quack! Figma redesign: header, stat tiles, turnout chart and the event tabs.
// The settings button (#100) comes later.
export default function ProfileSheet({
  sessionId,
  user,
  signingOut,
  signOutMessage,
  onSignOut,
  onClose,
  tab,
  onTabChange,
  onOpenEvent,
}: Props) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  const offset = useSharedValue(reduced ? 0 : windowHeight);
  const opacity = useSharedValue(reduced ? 0 : 1);
  const dragStart = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      opacity.set(withTiming(1, { duration: 200 }));
    } else {
      offset.set(withSpring(0, { duration: 300, dampingRatio: 1 }));
    }
    // Runs once on open.
  }, []);

  // Fetched each time the sheet opens, so the numbers are current.
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    loadHostStats(sessionId, controller.signal)
      .then((result) => setState(result.ok
        ? { status: 'loaded', stats: result.stats }
        : { status: 'failed', message: result.message, retry: result.retry }))
      .catch(() => undefined);
    return () => controller.abort();
  }, [sessionId, attempt]);

  // Exit is quicker than entry.
  const close = useCallback(() => {
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) {
        scheduleOnRN(onClose);
      }
    };
    if (reduced) {
      opacity.set(withTiming(0, { duration: 150 }, done));
    } else {
      offset.set(withTiming(windowHeight, { duration: 200, easing: easeOut }, done));
    }
  }, [offset, opacity, onClose, reduced, windowHeight]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [close]);

  const drag = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY(10)
        .onStart(() => {
          dragStart.set(offset.get());
        })
        .onUpdate((event) => {
          // Follows the finger down; resists going up past open.
          const next = dragStart.get() + event.translationY;
          offset.set(next < 0 ? next / 4 : next);
        })
        .onEnd((event) => {
          if (offset.get() > 120 || event.velocityY > 800) {
            scheduleOnRN(close);
          } else {
            offset.set(withSpring(0, { duration: 300, dampingRatio: 0.8, velocity: event.velocityY }));
          }
        }),
    [close, dragStart, offset],
  );

  const sheetStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: offset.get() }],
  }));

  // Sign out moves into a settings sheet in #100; until then it stays one tap from the profile.
  function confirmSignOut() {
    Alert.alert('Sign out?', user.email, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: onSignOut },
    ]);
  }

  return (
    <Animated.View
      accessibilityViewIsModal
      style={[styles.sheet, { maxHeight: windowHeight * 0.85, paddingBottom: insets.bottom + 24 }, sheetStyle]}
    >
      <GestureDetector gesture={drag}>
        <View style={styles.handleArea}>
          <Pressable
            accessibilityLabel="Close profile"
            accessibilityRole="button"
            hitSlop={{ top: 12, bottom: 12, left: 40, right: 40 }}
            onPress={close}
            style={styles.handleTarget}
          >
            <View style={styles.handle} />
          </Pressable>
        </View>
      </GestureDetector>

      {/* Scrolls when large text pushes Sign out past the height cap. */}
      <ScrollView bounces={false} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View accessible={false} style={styles.avatar}>
            <Text style={styles.avatarText}>{initials(user.displayName)}</Text>
          </View>
          <View style={styles.identity}>
            <Text accessibilityRole="header" numberOfLines={2} style={styles.name}>
              {user.displayName}
            </Text>
            <Text ellipsizeMode="middle" numberOfLines={1} style={styles.email}>
              {user.email}
            </Text>
          </View>
        </View>

        {state.status === 'failed' ? (
          <View style={styles.failure}>
            <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.failureText}>
              {state.message}
            </Text>
            {state.retry ? (
              <Pressable
                accessibilityLabel="Try loading your stats again"
                accessibilityRole="button"
                onPress={() => setAttempt((value) => value + 1)}
                style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
              >
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View
            accessibilityLabel={state.status === 'loading' ? 'Loading your stats' : undefined}
            accessibilityState={{ busy: state.status === 'loading' }}
            style={styles.tiles}
          >
            <Tile
              accessibilityLabel={(value) => `${value} events hosted`}
              label="Hosted"
              value={state.status === 'loaded' ? String(state.stats.eventsHosted) : null}
            />
            <Tile
              accessibilityLabel={(value) => `${value} total joins`}
              label="Total joins"
              value={state.status === 'loaded' ? String(state.stats.totalJoins) : null}
            />
            <Tile
              accessibilityLabel={(value) => `Average turnout, ${value} per event`}
              label="Avg turnout"
              value={state.status === 'loaded' ? formatTurnout(state.stats.averageTurnout) : null}
            />
          </View>
        )}

        {state.status === 'failed' ? null : (
          <TurnoutChart series={state.status === 'loaded' ? state.stats.turnout : null} />
        )}

        <MyEventsTabs onOpenEvent={onOpenEvent} onTabChange={onTabChange} sessionId={sessionId} tab={tab} />

        {signOutMessage ? (
          <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.signOutMessage}>
            {signOutMessage}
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
      </ScrollView>
    </Animated.View>
  );
}

// A null value is still loading: the tile keeps its size and shows a placeholder bar.
function Tile({
  label,
  value,
  accessibilityLabel,
}: {
  label: string;
  value: string | null;
  accessibilityLabel: (value: string) => string;
}) {
  return (
    <View
      accessibilityLabel={value === null ? undefined : accessibilityLabel(value)}
      accessible={value !== null}
      style={styles.tile}
    >
      {value === null ? (
        <View style={styles.placeholder} />
      ) : (
        <Animated.Text entering={FadeIn.duration(140)} numberOfLines={1} style={styles.value}>
          {value}
        </Animated.Text>
      )}
      <Text numberOfLines={1} style={styles.label}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    bottom: 0,
    elevation: 12,
    gap: 18,
    left: 0,
    paddingHorizontal: 24,
    paddingTop: 8,
    position: 'absolute',
    right: 0,
    shadowColor: '#1F0F14',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
  },
  handleArea: {
    alignItems: 'center',
  },
  handleTarget: {
    paddingVertical: 8,
  },
  handle: {
    backgroundColor: colors.inputLine,
    borderRadius: 2,
    height: 4,
    width: 32,
  },
  content: {
    gap: 18,
  },
  header: {
    gap: 12,
  },
  avatar: {
    alignItems: 'center',
    backgroundColor: colors.ink,
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  avatarText: {
    color: colors.white,
    fontSize: 22,
    fontWeight: '700',
  },
  identity: {
    gap: 2,
  },
  name: {
    color: colors.ink,
    fontFamily: fonts.displayBold,
    fontSize: 26,
    lineHeight: 32,
  },
  email: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  tiles: {
    flexDirection: 'row',
    gap: 12,
  },
  tile: {
    alignItems: 'center',
    backgroundColor: colors.sand,
    borderRadius: 16,
    flex: 1,
    gap: 2,
    height: 72,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  value: {
    color: colors.ink,
    fontFamily: fonts.displayBold,
    fontSize: 22,
    lineHeight: 26,
  },
  placeholder: {
    backgroundColor: colors.line,
    borderRadius: 4,
    // The value's line height, so nothing shifts when the numbers land.
    height: 26,
    opacity: 0.6,
    width: 32,
  },
  label: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 14,
  },
  failure: {
    alignItems: 'center',
    backgroundColor: colors.sand,
    borderRadius: 16,
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  failureText: {
    color: colors.ink,
    fontSize: 15,
    textAlign: 'center',
  },
  retry: {
    alignItems: 'center',
    borderColor: colors.line,
    borderRadius: 28,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 20,
  },
  retryText: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '600',
  },
  signOutMessage: {
    color: colors.red,
    fontSize: 14,
  },
  signOut: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: 48,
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
