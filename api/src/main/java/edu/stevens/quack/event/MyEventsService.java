package edu.stevens.quack.event;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.annotation.JsonInclude;

import edu.stevens.quack.auth.CurrentUser;
import edu.stevens.quack.user.User;

@Service
public class MyEventsService {

    private static final int DEFAULT_LIMIT = 20;
    private static final int MAX_LIMIT = 100;
    private static final Instant LATEST_CURSOR = Instant.parse("9999-12-31T23:59:59Z");

    enum Tab { HOSTING, JOINED, PAST }

    private final MyEventsRepository repository;
    private final CurrentUser currentUser;
    private final Clock clock;

    public MyEventsService(MyEventsRepository repository, CurrentUser currentUser, Clock clock) {
        this.repository = repository;
        this.currentUser = currentUser;
        this.clock = clock;
    }

    // Hosting and Joined are events still to come or under way, soonest first. Past is anything over or
    // cancelled that the caller hosted or joined, newest first. Only the caller's own events are listed.
    @Transactional(readOnly = true)
    public MyEventsPage mine(String tabText, String limitText, String cursor) {
        User user = currentUser.require();
        Tab tab = tab(tabText);
        int limit = limit(limitText);
        Instant cursorStartsAt = null;
        UUID cursorId = null;
        if (cursor != null && !cursor.isBlank()) {
            String[] parts = cursor.split("\\|", 2);
            try {
                cursorStartsAt = Instant.EPOCH.plus(Long.parseLong(parts[0]), ChronoUnit.MICROS);
                cursorId = UUID.fromString(parts[1]);
                // Postgres can't hold these, so they would fail as a 500 in the query.
                if (cursorStartsAt.isBefore(Instant.EPOCH) || cursorStartsAt.isAfter(LATEST_CURSOR)) {
                    throw malformed("cursor is not a page token.");
                }
            } catch (MapQueryException ex) {
                throw ex;
            } catch (RuntimeException ex) {
                throw malformed("cursor is not a page token.");
            }
        }
        List<MyEvent> rows = repository.find(tab, user.getId(), clock.instant(), cursorStartsAt, cursorId, limit + 1);
        String nextCursor = null;
        if (rows.size() > limit) {
            MyEvent last = rows.get(limit - 1);
            nextCursor = ChronoUnit.MICROS.between(Instant.EPOCH, last.startsAt()) + "|" + last.id();
            rows = rows.subList(0, limit);
        }
        return new MyEventsPage(List.copyOf(rows), nextCursor);
    }

    private static Tab tab(String text) {
        if (text == null || text.isBlank()) {
            return Tab.HOSTING;
        }
        return switch (text.strip()) {
            case "hosting" -> Tab.HOSTING;
            case "joined" -> Tab.JOINED;
            case "past" -> Tab.PAST;
            default -> throw malformed("tab must be hosting, joined, or past.");
        };
    }

    private static int limit(String text) {
        if (text == null || text.isBlank()) {
            return DEFAULT_LIMIT;
        }
        try {
            int limit = Integer.parseInt(text.strip());
            if (limit >= 1 && limit <= MAX_LIMIT) {
                return limit;
            }
        } catch (NumberFormatException ignored) {
            // Falls through to the same error as an out-of-range number.
        }
        throw malformed("limit must be from 1 to 100.");
    }

    private static MapQueryException malformed(String detail) {
        return new MapQueryException(HttpStatus.BAD_REQUEST, "MALFORMED_REQUEST", detail);
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record MyEventsPage(List<MyEvent> events, String nextCursor) {
    }

    // The share token is present only on events the caller hosts.
    public record MyEvent(
            UUID id,
            String title,
            String category,
            Instant startsAt,
            Instant endsAt,
            String status,
            String visibility,
            @JsonInclude(JsonInclude.Include.NON_NULL) UUID shareToken,
            long attendeeCount,
            MapEventPage.MapHost host,
            boolean happeningNow) {
    }
}
