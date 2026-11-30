package edu.stevens.quack.event;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class EventViewRepository {

    private final JdbcTemplate jdbc;

    EventViewRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // A second view on the same campus day hits event_view_daily_unique_idx and is dropped.
    void record(UUID eventId, UUID viewerId, Instant viewedAt) {
        jdbc.update("""
                insert into event_view (event_id, viewer_id, viewed_at)
                values (?, ?, ?)
                on conflict do nothing
                """, eventId, viewerId, Timestamp.from(viewedAt));
    }
}
