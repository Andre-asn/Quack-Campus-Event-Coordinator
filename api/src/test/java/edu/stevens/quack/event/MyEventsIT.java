package edu.stevens.quack.event;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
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
@Import(MyEventsIT.FixedClockConfig.class)
class MyEventsIT extends PostgresIntegrationTest {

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

    User ada;
    User grace;
    String adaSession;

    @BeforeEach
    void setUp() {
        clean();
        ada = user("ada");
        grace = user("grace");
        adaSession = sessionFor(ada);
    }

    @AfterEach
    void clean() {
        jdbc.update("delete from event_view");
        jdbc.update("delete from event_attendance");
        jdbc.update("delete from events");
        users.deleteAll();
    }

    @Test
    void requiresASession() {
        client.get().uri("/api/v1/me/events").exchange().expectStatus().isUnauthorized();
    }

    @Test
    void hostingListsMyUpcomingAndOngoingEventsSoonestFirst() {
        save(ada, "Tomorrow", hours(24), hours(26), "active");
        save(ada, "Under way", hours(-1), hours(1), "active");
        save(ada, "Ended", hours(-3), hours(-1), "active");
        save(ada, "Cancelled", hours(5), hours(6), "cancelled");
        save(grace, "Not mine", hours(2), hours(3), "active");

        // No tab means Hosting.
        client.get().uri("/api/v1/me/events")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + adaSession)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.events.length()").isEqualTo(2)
                .jsonPath("$.events[0].title").isEqualTo("Under way")
                .jsonPath("$.events[0].happeningNow").isEqualTo(true)
                .jsonPath("$.events[1].title").isEqualTo("Tomorrow")
                .jsonPath("$.events[1].happeningNow").isEqualTo(false)
                .jsonPath("$.nextCursor").doesNotExist();
    }

    @Test
    void joinedListsOtherHostsEventsIJoinedButNotMyOwn() {
        Event theirs = save(grace, "Grace's study group", hours(2), hours(3), "active");
        Event mine = save(ada, "Mine, joined anyway", hours(2), hours(3), "active");
        Event over = save(grace, "Grace's, over", hours(-3), hours(-2), "active");
        save(grace, "Grace's, not joined", hours(2), hours(3), "active");
        join(theirs, ada);
        join(mine, ada);
        join(over, ada);
        join(theirs, grace);

        client.get().uri("/api/v1/me/events?tab=joined")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + adaSession)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.events.length()").isEqualTo(1)
                .jsonPath("$.events[0].title").isEqualTo("Grace's study group")
                .jsonPath("$.events[0].attendeeCount").isEqualTo(2)
                .jsonPath("$.events[0].host.displayName").isEqualTo("grace");
    }

    @Test
    void pastListsEndedAndCancelledEventsIHostedOrJoinedNewestFirst() {
        save(ada, "Hosted, ended last week", hours(-168), hours(-166), "active");
        Event joined = save(grace, "Joined, ended yesterday", hours(-24), hours(-22), "active");
        join(joined, ada);
        save(ada, "Cancelled tomorrow", hours(24), hours(25), "cancelled");
        save(ada, "Still to come", hours(2), hours(3), "active");
        save(grace, "Grace's, not joined", hours(-24), hours(-22), "active");

        client.get().uri("/api/v1/me/events?tab=past")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + adaSession)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.events.length()").isEqualTo(3)
                .jsonPath("$.events[0].title").isEqualTo("Cancelled tomorrow")
                .jsonPath("$.events[0].status").isEqualTo("cancelled")
                .jsonPath("$.events[1].title").isEqualTo("Joined, ended yesterday")
                .jsonPath("$.events[2].title").isEqualTo("Hosted, ended last week");
    }

    @Test
    void returnsTheShareTokenToTheHostOnly() {
        Event mine = save(ada, "Mine, link only", hours(2), hours(3), "active");
        Event theirs = save(grace, "Grace's, link only", hours(2), hours(3), "active");
        UUID token = UUID.randomUUID();
        jdbc.update("update events set visibility = 'link_only', share_token = ? where id = ?", token, mine.getId());
        jdbc.update("update events set visibility = 'link_only', share_token = ? where id = ?",
                UUID.randomUUID(), theirs.getId());
        join(theirs, ada);

        client.get().uri("/api/v1/me/events?tab=hosting")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + adaSession)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.events[0].shareToken").isEqualTo(token.toString());
        client.get().uri("/api/v1/me/events?tab=joined")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + adaSession)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.events[0].title").isEqualTo("Grace's, link only")
                .jsonPath("$.events[0].shareToken").doesNotExist();
    }

    @Test
    void rejectsACursorPostgresCannotHold() {
        client.get().uri("/api/v1/me/events?cursor={cursor}", "-9000000000000000|00000000-0000-0000-0000-000000000000")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + adaSession)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("MALFORMED_REQUEST");
    }

    @Test
    void pagesWithACursor() {
        save(ada, "First", hours(1), hours(2), "active");
        save(ada, "Second", hours(3), hours(4), "active");

        String cursor = client.get().uri("/api/v1/me/events?tab=hosting&limit=1")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + adaSession)
                .exchange()
                .expectStatus().isOk()
                .expectBody(Map.class)
                .returnResult()
                .getResponseBody()
                .get("nextCursor")
                .toString();

        client.get().uri("/api/v1/me/events?tab=hosting&limit=1&cursor={cursor}", cursor)
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + adaSession)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.events.length()").isEqualTo(1)
                .jsonPath("$.events[0].title").isEqualTo("Second")
                .jsonPath("$.nextCursor").doesNotExist();
    }

    @Test
    void rejectsAnUnknownTab() {
        client.get().uri("/api/v1/me/events?tab=everything")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + adaSession)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("MALFORMED_REQUEST");
    }

    private static Instant hours(long hours) {
        return TEST_NOW.plus(Duration.ofHours(hours));
    }

    private void join(Event event, User attendee) {
        jdbc.update("insert into event_attendance (event_id, user_id) values (?, ?)", event.getId(), attendee.getId());
    }

    private Event save(User host, String title, Instant startsAt, Instant endsAt, String status) {
        Event event = events.save(Event.create(
                UUID.randomUUID(),
                host.getId(),
                title,
                "Studying for CS102!",
                "study",
                40.745,
                -74.025,
                "Library, 2nd floor",
                startsAt,
                endsAt,
                "public",
                null,
                Instant.parse("2026-11-01T12:00:00Z")));
        jdbc.update("update events set status = ? where id = ?", status, event.getId());
        return event;
    }

    private User user(String name) {
        return authService.signIn(new GoogleIdentity(
                name + "-sub", name + "@stevens.edu", true, name, "https://example.test/" + name + ".png"));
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
