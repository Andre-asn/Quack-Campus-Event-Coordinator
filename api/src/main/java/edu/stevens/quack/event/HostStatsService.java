package edu.stevens.quack.event;

import java.time.Clock;
import java.time.Instant;
import java.time.YearMonth;
import java.util.List;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import edu.stevens.quack.auth.CurrentUser;
import edu.stevens.quack.user.User;

@Service
public class HostStatsService {

    private static final int SERIES_MONTHS = 6;

    private final HostStatsRepository stats;
    private final CurrentUser currentUser;
    private final Clock clock;

    public HostStatsService(HostStatsRepository stats, CurrentUser currentUser, Clock clock) {
        this.stats = stats;
        this.currentUser = currentUser;
        this.clock = clock;
    }

    // Turnout is joins per started event. The series covers the current campus month and the five before it.
    @Transactional(readOnly = true)
    public HostStats mine() {
        User host = currentUser.require();
        Instant now = clock.instant();
        YearMonth thisMonth = YearMonth.from(now.atZone(EventService.CAMPUS));
        HostStats totals = stats.totals(host.getId(), now);
        List<MonthTurnout> series = stats.turnoutByMonth(
                host.getId(),
                thisMonth.minusMonths(SERIES_MONTHS - 1).atDay(1).atStartOfDay(EventService.CAMPUS).toInstant(),
                now);
        return new HostStats(totals.eventsHosted(), totals.totalJoins(), totals.averageTurnout(), series);
    }

    public record HostStats(long eventsHosted, long totalJoins, double averageTurnout, List<MonthTurnout> turnout) {
    }

    public record MonthTurnout(String month, double averageTurnout) {
    }
}
