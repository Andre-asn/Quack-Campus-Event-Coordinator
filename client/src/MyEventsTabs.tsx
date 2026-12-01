import { Fragment, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import ChevronIcon from '../assets/profile/chevron.svg';
import { categoryLabel } from './categories';
import HostAvatar from './HostAvatar';
import { loadMyEvents, rowTime, type MyEvent, type MyEventsTab } from './myEvents';
import { colors } from './theme';

const TABS: { key: MyEventsTab; label: string; empty: string }[] = [
  { key: 'hosting', label: 'Hosting', empty: 'Nothing coming up that you’re hosting. Pin an event from the map.' },
  { key: 'joined', label: 'Joined', empty: 'Events you join show up here.' },
  { key: 'past', label: 'Past', empty: 'Events you hosted or joined show up here once they’re over.' },
];

type State =
  | { status: 'loading' }
  | { status: 'loaded'; events: MyEvent[] }
  | { status: 'failed'; message: string; retry: boolean };

type Props = {
  sessionId: string;
  tab: MyEventsTab;
  onTabChange: (tab: MyEventsTab) => void;
  onOpenEvent: (id: string, token: string | null) => void;
};

// Figma 10: Hosting, Joined and Past under the profile tiles. Refetched on every tab change.
export default function MyEventsTabs({ sessionId, tab, onTabChange, onOpenEvent }: Props) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    loadMyEvents(sessionId, tab, controller.signal)
      .then((result) => setState(result.ok
        ? { status: 'loaded', events: result.events }
        : { status: 'failed', message: result.message, retry: result.retry }))
      .catch(() => undefined);
    return () => controller.abort();
  }, [sessionId, tab, attempt]);

  const now = new Date();
  const empty = TABS.find((item) => item.key === tab)?.empty ?? '';

  return (
    <View style={styles.section}>
      <View accessibilityRole="tablist" style={styles.tabs}>
        {TABS.map((item) => {
          const selected = item.key === tab;
          return (
            <Pressable
              accessibilityLabel={item.label}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              key={item.key}
              onPress={() => onTabChange(item.key)}
              style={[styles.tab, selected && styles.tabSelected]}
            >
              <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {state.status === 'loading' ? (
        <View accessibilityLabel="Loading your events" style={styles.placeholder}>
          <ActivityIndicator color={colors.red} />
        </View>
      ) : state.status === 'failed' ? (
        <View style={styles.placeholder}>
          <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.message}>
            {state.message}
          </Text>
          {state.retry ? (
            <Pressable
              accessibilityLabel="Try loading your events again"
              accessibilityRole="button"
              onPress={() => setAttempt((value) => value + 1)}
              style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
            >
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      ) : state.events.length === 0 ? (
        <Animated.View entering={FadeIn.duration(140)} style={styles.placeholder}>
          <Text style={styles.message}>{empty}</Text>
        </Animated.View>
      ) : (
        <Animated.View entering={FadeIn.duration(140)}>
          {state.events.map((event, index) => {
            const cancelled = event.status === 'cancelled';
            const meta = [
              cancelled ? 'Cancelled' : rowTime(new Date(event.startsAt), now),
              categoryLabel(event.category),
              `${event.attendeeCount} going`,
            ].join(' · ');
            return (
              <Fragment key={event.id}>
                {index > 0 ? <View style={styles.divider} /> : null}
                <Pressable
                  accessibilityHint="Opens event details"
                  accessibilityLabel={`${event.happeningNow ? 'Happening now. ' : ''}${event.title}, ${meta}`}
                  accessibilityRole="button"
                  onPress={() => onOpenEvent(event.id, event.shareToken ?? null)}
                  style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                >
                  <HostAvatar host={event.host} size={40} />
                  <View style={styles.rowText}>
                    <View style={styles.titleLine}>
                      <Text numberOfLines={1} style={styles.title}>{event.title}</Text>
                      {event.happeningNow ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>Now</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text numberOfLines={1} style={styles.meta}>{meta}</Text>
                  </View>
                  <ChevronIcon height={24} width={24} />
                </Pressable>
              </Fragment>
            );
          })}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
  },
  tabs: {
    backgroundColor: colors.sand,
    borderRadius: 12,
    flexDirection: 'row',
    padding: 4,
  },
  tab: {
    alignItems: 'center',
    borderRadius: 10,
    flex: 1,
    justifyContent: 'center',
    // 32pt in Figma; 40 keeps the target closer to the 44pt minimum inside the 4pt track.
    minHeight: 40,
  },
  tabSelected: {
    backgroundColor: colors.paper,
    elevation: 2,
    shadowColor: '#1F0F14',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
  },
  tabText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
  },
  tabTextSelected: {
    color: colors.ink,
  },
  placeholder: {
    alignItems: 'center',
    gap: 12,
    justifyContent: 'center',
    minHeight: 96,
    paddingHorizontal: 8,
  },
  message: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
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
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 14,
    paddingVertical: 12,
  },
  rowPressed: {
    opacity: 0.7,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  titleLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  title: {
    color: colors.ink,
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 22,
  },
  badge: {
    backgroundColor: colors.yellow,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  badgeText: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  meta: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  divider: {
    backgroundColor: colors.divider,
    height: 1,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
});
