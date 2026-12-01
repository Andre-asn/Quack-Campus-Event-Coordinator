package edu.stevens.quack.event;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class MyEventsRepository {

    private final JdbcTemplate jdbc;

    MyEventsRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // An event without an end time (from before V5) counts as over once it starts.
    List<MyEventsService.MyEvent> find(
            MyEventsService.Tab tab, UUID userId, Instant now, Instant cursorStartsAt, UUID cursorId, int limit) {
        String attending = "exists (select 1 from event_attendance a where a.event_id = e.id and a.user_id = ?)";
        String over = "(e.status = 'cancelled' or coalesce(e.ends_at, e.starts_at) <= ?)";
        String where = switch (tab) {
            case HOSTING -> "e.host_id = ? and not " + over;
            case JOINED -> "e.host_id <> ? and " + attending + " and not " + over;
            case PAST -> "(e.host_id = ? or " + attending + ") and " + over;
        };
        boolean newestFirst = tab == MyEventsService.Tab.PAST;
        String sql = """
                select e.id, e.title, e.category, e.starts_at, e.ends_at, e.status, e.visibility,
                       -- Host only, as on the map and the detail sheet.
                       case when e.host_id = ? then e.share_token end as share_token,
                       u.display_name, u.avatar_url,
                       -- Same definition as the map and the detail sheet, so "going" matches everywhere.
                       (select count(*) from event_attendance a where a.event_id = e.id) as attendee_count,
                       (e.status = 'active' and e.starts_at <= ? and e.ends_at > ?) as happening_now
                from events e
                join users u on u.id = e.host_id
                where
                """ + where;
        List<Object> args = new ArrayList<>(List.of(userId, Timestamp.from(now), Timestamp.from(now), userId));
        if (tab != MyEventsService.Tab.HOSTING) {
            args.add(userId);
        }
        args.add(Timestamp.from(now));
        if (cursorStartsAt != null) {
            sql += newestFirst
                    ? " and (e.starts_at < ? or (e.starts_at = ? and e.id < ?))"
                    : " and (e.starts_at > ? or (e.starts_at = ? and e.id > ?))";
            args.add(Timestamp.from(cursorStartsAt));
            args.add(Timestamp.from(cursorStartsAt));
            args.add(cursorId);
        }
        sql += newestFirst ? " order by e.starts_at desc, e.id desc limit ?" : " order by e.starts_at, e.id limit ?";
        args.add(limit);

        return jdbc.query(sql, (rs, row) -> {
            Timestamp endsAt = rs.getTimestamp("ends_at");
            return new MyEventsService.MyEvent(
                    rs.getObject("id", UUID.class),
                    rs.getString("title"),
                    rs.getString("category"),
                    rs.getTimestamp("starts_at").toInstant(),
                    endsAt == null ? null : endsAt.toInstant(),
                    rs.getString("status"),
                    rs.getString("visibility"),
                    rs.getObject("share_token", UUID.class),
                    rs.getLong("attendee_count"),
                    new MapEventPage.MapHost(rs.getString("display_name"), rs.getString("avatar_url")),
                    rs.getBoolean("happening_now"));
        }, args.toArray());
    }
}
