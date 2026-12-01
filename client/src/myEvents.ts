import { apiBaseUrl, sessionCookieName } from './config';

export type MyEventsTab = 'hosting' | 'joined' | 'past';

// GET /api/v1/me/events. Hosting and Joined are soonest first; Past is newest first.
export type MyEvent = {
  id: string;
  title: string;
  category: string;
  startsAt: string;
  endsAt: string | null;
  status: 'active' | 'cancelled';
  visibility: 'public' | 'link_only';
  shareToken?: string | null;
  attendeeCount: number;
  host: { displayName: string; avatarUrl: string | null };
  happeningNow: boolean;
};

export type MyEventsResult = { ok: true; events: MyEvent[] } | { ok: false; message: string; retry: boolean };

// shortcut: one page of 50 per tab; follow nextCursor if a student ever has more than that.
const PAGE = 50;

export async function loadMyEvents(sessionId: string, tab: MyEventsTab, signal?: AbortSignal): Promise<MyEventsResult> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 15_000);
  const onAbort = () => timeout.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const response = await fetch(`${apiBaseUrl}/api/v1/me/events?tab=${tab}&limit=${PAGE}`, {
      // The session goes in our own Cookie header; see the note in auth.ts.
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        Cookie: `${sessionCookieName}=${sessionId}`,
      },
      signal: timeout.signal,
    });
    if (response.ok) {
      return { ok: true, events: ((await response.json()) as { events: MyEvent[] }).events };
    }
    if (response.status === 401) {
      return { ok: false, message: 'Your session has expired. Sign out and sign in again.', retry: false };
    }
    return { ok: false, message: 'Couldn’t load your events. Try again.', retry: true };
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    return { ok: false, message: 'Couldn’t reach Quack!. Check your connection.', retry: true };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// Figma 10 rows: "7:00 PM" today, "Tue 7:00 PM" within a week either way, otherwise just the date.
export function rowTime(date: Date, now: Date = new Date()): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(date) - midnight(now)) / 86_400_000);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days === 0) {
    return time;
  }
  if (Math.abs(days) < 7) {
    return `${date.toLocaleDateString([], { weekday: 'short' })} ${time}`;
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
