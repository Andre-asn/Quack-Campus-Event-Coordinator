package edu.stevens.quack.event;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class HostStatsRepository {

    // Joins per event, zero for an event nobody joined. A host joining their own event isn't turnout.
    private static final String JOINS = """
            from events e
            left join lateral (
                select count(*) as joins from event_attendance a where a.event_id = e.id and a.user_id <> e.host_id
            ) j on true
            """;

    private final JdbcTemplate jdbc;

    HostStatsRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // Cancelled events count as hosted but stay out of the average, and so do events that have not started yet.
    HostStatsService.HostStats totals(UUID hostId, Instant now) {
        return jdbc.queryForObject("""
                select count(*) as hosted,
                       coalesce(sum(j.joins), 0) as total_joins,
                       coalesce(round(avg(j.joins) filter (where e.status = 'active' and e.starts_at <= ?), 1), 0)
                           as average_turnout
                """ + JOINS + """
                where e.host_id = ?
                """,
                (rs, row) -> new HostStatsService.HostStats(
                        rs.getLong("hosted"), rs.getLong("total_joins"), rs.getDouble("average_turnout"), List.of()),
                Timestamp.from(now), hostId);
    }

    // Only months with a started active event appear, oldest first.
    List<HostStatsService.MonthTurnout> turnoutByMonth(UUID hostId, Instant from, Instant now) {
        return jdbc.query("""
                select to_char(e.starts_at at time zone 'America/New_York', 'YYYY-MM') as month,
                       round(avg(j.joins), 1) as average_turnout
                """ + JOINS + """
                where e.host_id = ? and e.status = 'active' and e.starts_at >= ? and e.starts_at <= ?
                group by month
                order by month
                """,
                (rs, row) -> new HostStatsService.MonthTurnout(rs.getString("month"), rs.getDouble("average_turnout")),
                hostId, Timestamp.from(from), Timestamp.from(now));
    }
}
