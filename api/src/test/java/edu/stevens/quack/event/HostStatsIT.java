package edu.stevens.quack.event;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.client.RestTestClient;

import edu.stevens.quack.PostgresIntegrationTest;
import edu.stevens.quack.auth.AuthService;
import edu.stevens.quack.auth.GoogleIdentity;
import edu.stevens.quack.auth.HandoffCodes;
import edu.stevens.quack.user.User;
import edu.stevens.quack.user.UserRepository;

@AutoConfigureRestTestClient
@Import(HostStatsIT.FixedClockConfig.class)
class HostStatsIT extends PostgresIntegrationTest {

    // Mid-month, so the "this month" event (an hour into the 1st) has started and no month boundary
    // falls between building the fixture and making the request.
    private static final Instant TEST_NOW = Instant.parse("2026-11-15T17:00:00Z");

    @TestConfiguration
    static class FixedClockConfig {
        @Bean
        @Primary
        Clock testClock() {
            return Clock.fixed(TEST_NOW, ZoneOffset.UTC);
        }
    }

    @Autowired
    Clock clock;

    @Autowired
    RestTestClient client;

    @Autowired
    AuthService authService;

    @Autowired
    HandoffCodes handoffCodes;

    @Autowired
    EventRepository events;

    @Autowired
    UserRepository users;

    @Autowired
    JdbcTemplate jdbc;

    @BeforeEach
    @AfterEach
    void clean() {
        jdbc.update("delete from event_view");
        jdbc.update("delete from event_attendance");
        jdbc.update("delete from events");
        users.deleteAll();
    }

    @Test
    void requiresASession() {
        client.get().uri("/api/v1/me/stats")
                .exchange()
                .expectStatus().isUnauthorized();
    }

    @Test
    void returnsZeroesAndAnEmptySeriesForAHostWithNoEvents() {
        client.get().uri("/api/v1/me/stats")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + sessionFor(user("ada")))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.eventsHosted").isEqualTo(0)
                .jsonPath("$.totalJoins").isEqualTo(0)
                .jsonPath("$.averageTurnout").isEqualTo(0.0)
                .jsonPath("$.turnout").isEmpty();
    }

    @Test
    void countsCancelledAndUpcomingEventsAsHostedButLeavesThemOutOfTheAverages() {
        YearMonth thisMonth = YearMonth.now(clock.withZone(EventService.CAMPUS));
        User ada = user("ada");
        User grace = user("grace");
        User alan = user("alan");
        User edsger = user("edsger");

        Event current = save(ada, startOf(thisMonth), "active");
        // Ada joining her own event doesn't count as turnout.
        join(current, grace, alan, ada);
        save(ada, startOf(thisMonth.minusMonths(2)), "active");
        Event cancelled = save(ada, startOf(thisMonth), "cancelled");
        join(cancelled, grace);
        // Not started yet, so its zero joins would only drag the average down.
        save(ada, clock.instant().plus(1, ChronoUnit.HOURS), "active");
        // Outside the six-month window: counted in the totals, not in the series.
        Event old = save(ada, startOf(thisMonth.minusMonths(7)), "active");
        join(old, grace, alan, edsger, user("barbara"));
        // Another host's event never reaches ada's numbers.
        join(save(grace, startOf(thisMonth), "active"), ada, alan);

        client.get().uri("/api/v1/me/stats")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + sessionFor(ada))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.eventsHosted").isEqualTo(5)
                .jsonPath("$.totalJoins").isEqualTo(7)
                // (2 + 0 + 4) joins over three started active events.
                .jsonPath("$.averageTurnout").isEqualTo(2.0)
                .jsonPath("$.turnout.length()").isEqualTo(2)
                .jsonPath("$.turnout[0].month").isEqualTo(thisMonth.minusMonths(2).toString())
                .jsonPath("$.turnout[0].averageTurnout").isEqualTo(0.0)
                .jsonPath("$.turnout[1].month").isEqualTo(thisMonth.toString())
                .jsonPath("$.turnout[1].averageTurnout").isEqualTo(2.0);
    }

    // An hour into the month, so the campus month is unambiguous.
    private static Instant startOf(YearMonth month) {
        return month.atDay(1).atStartOfDay(EventService.CAMPUS).plusHours(1).toInstant();
    }

    private void join(Event event, User... attendees) {
        for (User attendee : attendees) {
            jdbc.update("insert into event_attendance (event_id, user_id) values (?, ?)", event.getId(), attendee.getId());
        }
    }

    private User user(String name) {
        return authService.signIn(new GoogleIdentity(
                name + "-sub", name + "@stevens.edu", true, name, "https://example.test/" + name + ".png"));
    }

    private Event save(User host, Instant startsAt, String status) {
        Event event = events.save(Event.create(
                UUID.randomUUID(),
                host.getId(),
                "CS102 study group",
                "Studying for CS102!",
                "study",
                40.745,
                -74.025,
                "Library, 2nd floor",
                startsAt,
                startsAt.plus(2, ChronoUnit.HOURS),
                "public",
                null,
                Instant.parse("2026-01-01T12:00:00Z")));
        jdbc.update("update events set status = ? where id = ?", status, event.getId());
        return event;
    }

    private String sessionFor(User user) {
        SessionBody session = client.post().uri("/api/v1/auth/session")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("handoff", handoffCodes.issue(user.getId())))
                .exchange()
                .expectStatus().isOk()
                .expectBody(SessionBody.class)
                .returnResult()
                .getResponseBody();
        assertThat(session).isNotNull();
        return session.sessionId();
    }

    record SessionBody(String sessionId) {
    }
}
