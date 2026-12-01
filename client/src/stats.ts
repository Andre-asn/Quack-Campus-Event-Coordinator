import { campusDayKey } from './campusTime';
import { apiBaseUrl, sessionCookieName } from './config';

// GET /api/v1/me/stats. Turnout is joins per started, non-cancelled event.
export type HostStats = {
  eventsHosted: number;
  totalJoins: number;
  averageTurnout: number;
  turnout: { month: string; averageTurnout: number }[];
};

export type StatsResult = { ok: true; stats: HostStats } | { ok: false; message: string; retry: boolean };

export async function loadHostStats(sessionId: string, signal?: AbortSignal): Promise<StatsResult> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 15_000);
  const onAbort = () => timeout.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const response = await fetch(`${apiBaseUrl}/api/v1/me/stats`, {
      // The session goes in our own Cookie header; see the note in auth.ts.
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        Cookie: `${sessionCookieName}=${sessionId}`,
      },
      signal: timeout.signal,
    });
    if (response.ok) {
      return { ok: true, stats: (await response.json()) as HostStats };
    }
    if (response.status === 401) {
      return { ok: false, message: 'Your session has expired. Sign out and sign in again.', retry: false };
    }
    return { ok: false, message: 'Couldn’t load your stats. Try again.', retry: true };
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

// Figma shows a whole number ("15"), but a decimal still matters for small turnouts: 2.5, not 3.
export function formatTurnout(value: number): string {
  return value >= 10 ? String(Math.round(value)) : String(Math.round(value * 10) / 10);
}

export type TurnoutBar = { month: string; label: string; value: number | null; current: boolean };

// The API lists only months with a started event; the chart always shows six, oldest first,
// ending with the current campus month. A month with nothing has a null value.
export function turnoutBars(series: HostStats['turnout'], now: Date = new Date()): TurnoutBar[] {
  const [year, month] = campusDayKey(now).split('-').map(Number);
  const byMonth = new Map(series.map((point) => [point.month, point.averageTurnout]));
  return Array.from({ length: 6 }, (_, index) => {
    const first = new Date(Date.UTC(year, month - 1 - (5 - index), 1));
    const key = `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}`;
    return {
      month: key,
      // English, like the rest of the app's copy and the spoken summary.
      label: first.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
      value: byMonth.get(key) ?? null,
      current: index === 5,
    };
  });
}

// The chart's text alternative: every month in order, with the empty ones said out loud.
export function turnoutSummary(bars: TurnoutBar[]): string {
  const months = bars.map((bar) => {
    const name = bar.current ? `${bar.label}, this month` : bar.label;
    return bar.value === null ? `${name}: no events` : `${name}: ${formatTurnout(bar.value)} per event`;
  });
  return `Turnout over the last six months. ${months.join('. ')}.`;
}
