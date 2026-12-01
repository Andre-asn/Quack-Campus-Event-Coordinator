import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Linking from 'expo-linking';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/bricolage-grotesque';

import AddIcon from './assets/create/add.svg';
import CampusMap, { type PinnedPlace } from './src/CampusMap';
import CreateEventSheet from './src/CreateEventSheet';
import EventDetailSheet from './src/EventDetailSheet';
import LoadingScreen from './src/LoadingScreen';
import ProfileSheet from './src/ProfileSheet';
import type { MyEventsTab } from './src/myEvents';
import SignInScreen, { type SignInError } from './src/SignInScreen';
import { restoreSession, signInWithGoogle, signOut } from './src/auth';
import { syncReminders } from './src/reminders';
import { eventFromLink } from './src/events';
import type { StoredSession } from './src/sessionStore';
import { colors } from './src/theme';
import { campusDayKey, clampCampusDay, reanchorCampusDay } from './src/campusTime';

type Screen =
  | { status: 'loading' }
  | { status: 'signed-out'; error: SignInError | null; busy: boolean }
  | { status: 'signed-in'; session: StoredSession; message: string | null; busy: boolean };

export default function App() {
  return (
    <GestureHandlerRootView style={styles.home}>
      <SafeAreaProvider>
        <QuackApp />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function QuackApp() {
  const insets = useSafeAreaInsets();
  const [screen, setScreen] = useState<Screen>({ status: 'loading' });
  const [creating, setCreating] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileTab, setProfileTab] = useState<MyEventsTab>('hosting');
  const [sheetInset, setSheetInset] = useState(0);
  const [pinned, setPinned] = useState<PinnedPlace | null>(null);
  const [mapRefresh, setMapRefresh] = useState(0);
  const [openEventId, setOpenEventId] = useState<string | null>(null);
  const [openToken, setOpenToken] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState(() => campusDayKey(new Date()));
  const [campusAnchorDay, setCampusAnchorDay] = useState(() => campusDayKey(new Date()));
  const selectedDayRef = useRef(selectedDay);
  selectedDayRef.current = selectedDay;
  const [pendingLink, setPendingLink] = useState<{ id: string; token: string } | null>(null);
  const [fontsLoaded, fontError] = useFonts({
    BricolageGrotesque_600SemiBold,
    BricolageGrotesque_700Bold,
    BricolageGrotesque_800ExtraBold,
  });

  useEffect(() => {
    const reanchor = () => {
      const now = new Date();
      const next = reanchorCampusDay(selectedDayRef.current, now);
      selectedDayRef.current = next.selectedDay;
      setCampusAnchorDay(next.anchorDay);
      setSelectedDay(next.selectedDay);
    };
    reanchor();
    const timer = setInterval(reanchor, 30_000);
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', (state) => {
      if (previous !== 'active' && state === 'active') {
        reanchor();
      }
      previous = state;
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    restoreSession()
      .then((session) => {
        if (cancelled) {
          return;
        }
        setScreen(session
          ? { status: 'signed-in', session, message: null, busy: false }
          : { status: 'signed-out', error: null, busy: false });
      })
      .catch(() => {
        if (!cancelled) {
          setScreen({ status: 'signed-out', error: null, busy: false });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSignIn() {
    // Keep the last error on screen while the browser is open.
    const previous = screen.status === 'signed-out' ? screen.error : null;
    setScreen({ status: 'signed-out', error: previous, busy: true });
    try {
      const result = await signInWithGoogle();
      if (result.type === 'success') {
        setScreen({ status: 'signed-in', session: result.session, message: null, busy: false });
        return;
      }
      setScreen({
        status: 'signed-out',
        error: result.type === 'error' ? { code: result.code, email: result.email ?? null } : previous,
        busy: false,
      });
    } catch {
      setScreen({ status: 'signed-out', error: { code: 'SIGN_IN_FAILED', email: null }, busy: false });
    }
  }

  async function onSignOut() {
    if (screen.status !== 'signed-in') {
      return;
    }
    setScreen({ ...screen, busy: true, message: null });
    const outcome = await signOut(screen.session.sessionId);
    if (outcome === 'signed-out') {
      setProfileOpen(false);
      setProfileTab('hosting');
      setScreen({ status: 'signed-out', error: null, busy: false });
      return;
    }
    setScreen({ ...screen, busy: false, message: 'Could not sign out. Try again.' });
  }

  useEffect(() => {
    function take(url: string | null) {
      const event = url ? eventFromLink(url) : null;
      if (!event) {
        return;
      }
      setPendingLink(event);
      setOpenEventId(event.id);
      setOpenToken(event.token);
      // A shared link opens over everything, so the other sheets step aside.
      setProfileOpen(false);
      closeCreate();
    }
    Linking.getInitialURL().then(take).catch(() => undefined);
    const subscription = Linking.addEventListener('url', ({ url }) => take(url));
    return () => subscription.remove();
  }, []);

  const sessionId = screen.status === 'signed-in' ? screen.session.sessionId : null;

  // A cancel or a new start time only deletes the server row. Reconcile the device notification
  // on launch, whenever the app returns, and while it stays open. A closed app cannot run this.
  useEffect(() => {
    if (!sessionId) {
      return;
    }
    void syncReminders(sessionId);
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void syncReminders(sessionId);
      }
    }, 60_000);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        void syncReminders(sessionId);
      }
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [sessionId]);

  useEffect(() => {
    if (screen.status === 'signed-in' && pendingLink) {
      setOpenEventId(pendingLink.id);
      setOpenToken(pendingLink.token);
      setProfileOpen(false);
      closeCreate();
      setPendingLink(null);
    }
  }, [screen.status, pendingLink]);

  function closeCreate() {
    setCreating(false);
    setSheetInset(0);
    setPinned(null);
  }

  // A font that fails to load falls back to the system font rather than blocking sign-in.
  if (screen.status === 'loading' || (!fontsLoaded && !fontError)) {
    return <LoadingScreen />;
  }

  if (screen.status === 'signed-out') {
    return <SignInScreen busy={screen.busy} error={screen.error} onSignIn={() => void onSignIn()} />;
  }

  return (
    <View style={styles.home}>
      {/* accessibilityViewIsModal on the sheet is iOS-only, so TalkBack needs the map hidden explicitly. */}
      <View
        importantForAccessibility={openEventId || profileOpen ? 'no-hide-descendants' : 'auto'}
        style={StyleSheet.absoluteFill}
      >
        <CampusMap
          bottomInset={sheetInset}
          // While pinning a new event or viewing the profile, taps on events stay on that sheet.
          onOpenEvent={creating || profileOpen ? undefined : (id, token) => {
            setOpenEventId(id);
            setOpenToken(token ?? null);
          }}
          onPinMoved={creating ? setPinned : undefined}
          refreshKey={mapRefresh}
          sessionId={screen.session.sessionId}
          campusAnchorDay={campusAnchorDay}
          selectedDay={selectedDay}
          onSelectedDayChange={(day) => setSelectedDay(clampCampusDay(day, new Date()))}
          // The top bar hides while a sheet covers the map.
          account={creating || profileOpen || openEventId !== null ? undefined : {
            user: screen.session.user,
            onOpenProfile: () => {
              // A sign out that failed after the sheet closed shouldn't greet the next open.
              setScreen((current) => (current.status === 'signed-in' ? { ...current, message: null } : current));
              setProfileOpen(true);
            },
          }}
        />
      </View>
      {openEventId ? (
        // No bottom inset: the camera stays put, so closing returns to the same view.
        <EventDetailSheet
          eventId={openEventId}
          key={openEventId}
          onClose={() => {
            setOpenEventId(null);
            setOpenToken(null);
          }}
          onChanged={() => setMapRefresh((value) => value + 1)}
          token={openToken}
          sessionId={screen.session.sessionId}
        />
      ) : profileOpen ? (
        <ProfileSheet
          onClose={() => {
            setProfileOpen(false);
            setScreen((current) => (current.status === 'signed-in' ? { ...current, message: null } : current));
          }}
          onSignOut={() => void onSignOut()}
          // The detail sheet takes over. Closing it reopens the profile on the same tab, refetched and
          // scrolled to the top.
          onOpenEvent={(id, token) => {
            setOpenEventId(id);
            setOpenToken(token);
          }}
          onTabChange={setProfileTab}
          sessionId={screen.session.sessionId}
          signOutMessage={screen.message}
          signingOut={screen.busy}
          tab={profileTab}
          user={screen.session.user}
        />
      ) : creating ? (
        <CreateEventSheet
          onClose={closeCreate}
          onInset={setSheetInset}
          onPosted={() => {
            closeCreate();
            setMapRefresh((value) => value + 1);
          }}
          place={pinned}
          sessionId={screen.session.sessionId}
        />
      ) : (
        <Pressable
          accessibilityLabel="Pin an event"
          accessibilityRole="button"
          onPress={() => setCreating(true)}
          style={({ pressed }) => [styles.fab, { bottom: insets.bottom + 16 }, pressed && styles.pressed]}
        >
          <AddIcon height={24} width={24} />
          <Text style={styles.fabText}>Pin an event</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  home: {
    flex: 1,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
  fab: {
    alignItems: 'center',
    backgroundColor: colors.red,
    borderRadius: 16,
    elevation: 6,
    flexDirection: 'row',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 20,
    paddingVertical: 16,
    position: 'absolute',
    right: 16,
    shadowColor: '#1F0F14',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
  },
  fabText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '600',
  },
});
