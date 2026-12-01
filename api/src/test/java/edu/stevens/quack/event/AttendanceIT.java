package edu.stevens.quack.event;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.Clock;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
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
@Import(AttendanceIT.FixedClockConfig.class)
class AttendanceIT extends PostgresIntegrationTest {

    private static final Instant TEST_NOW = Instant.parse("2026-11-04T17:00:00Z");

    @TestConfiguration
    static class FixedClockConfig {
        @Bean
        @org.springframework.context.annotation.Primary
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
    UserRepository users;

    @Autowired
    EventRepository events;

    @Autowired
    AttendanceRepository attendance;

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
    void joinsAsTheSignedInStudent() {
        User host = user("host");
        User student = user("student");
        UUID eventId = createEvent(host);

        assertThat(attendance.countByEventId(eventId)).isZero();

        join(eventId, sessionFor(student))
                .expectStatus().isOk()
                .expectBody().isEmpty();

        assertThat(attendance.countByEventId(eventId)).isEqualTo(1L);
        assertThat(jdbc.queryForObject(
                "select user_id from event_attendance where event_id = ?",
                UUID.class, eventId)).isEqualTo(student.getId());
    }

    @Test
    void joiningTwiceStillReturns200AndStoresOneRow() {
        User host = user("host");
        User student = user("student");
        UUID eventId = createEvent(host);
        String session = sessionFor(student);

        join(eventId, session).expectStatus().isOk();
        join(eventId, session).expectStatus().isOk();

        assertThat(attendance.countByEventId(eventId)).isEqualTo(1L);
    }

    @Test
    void differentStudentsCanJoinTheSameEvent() {
        User host = user("host");
        UUID eventId = createEvent(host);

        join(eventId, sessionFor(user("student-one")))
                .expectStatus().isOk();
        join(eventId, sessionFor(user("student-two")))
                .expectStatus().isOk();

        assertThat(attendance.countByEventId(eventId)).isEqualTo(2L);
    }

    @Test
    void joinsThenLeavesWithAnEmpty204Response() {
        UUID eventId = createEvent(user("host"));
        String session = sessionFor(user("student"));
        join(eventId, session).expectStatus().isOk();

        leave(eventId, session)
                .expectStatus().isNoContent()
                .expectBody().isEmpty();

        assertThat(attendance.countByEventId(eventId)).isZero();
    }

    @Test
    void repeatedAndNeverJoinedLeavesAreIdempotent() {
        UUID eventId = createEvent(user("host"));
        String session = sessionFor(user("student"));

        leave(eventId, session).expectStatus().isNoContent().expectBody().isEmpty();
        join(eventId, session).expectStatus().isOk();
        leave(eventId, session).expectStatus().isNoContent().expectBody().isEmpty();
        leave(eventId, session).expectStatus().isNoContent().expectBody().isEmpty();

        assertThat(attendance.countByEventId(eventId)).isZero();
    }

    @Test
    void hostCannotLeaveAndTheirAttendanceIsPreserved() {
        User host = user("host");
        UUID eventId = createEvent(host);
        String session = sessionFor(host);
        join(eventId, session).expectStatus().isOk();

        leave(eventId, session)
                .expectStatus().isEqualTo(409)
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .expectBody()
                .jsonPath("$.code").isEqualTo("HOST_CANNOT_LEAVE");

        assertThat(attendance.countByEventId(eventId)).isEqualTo(1L);
    }

    @Test
    void oneStudentCanLeaveWithoutRemovingAnother() {
        UUID eventId = createEvent(user("host"));
        User first = user("student-one");
        User second = user("student-two");
        String firstSession = sessionFor(first);
        join(eventId, firstSession).expectStatus().isOk();
        join(eventId, sessionFor(second)).expectStatus().isOk();

        leave(eventId, firstSession).expectStatus().isNoContent();

        assertThat(attendance.countByEventId(eventId)).isEqualTo(1L);
        assertThat(jdbc.queryForObject(
                "select count(*) from event_attendance where event_id = ? and user_id = ?",
                Long.class, eventId, second.getId())).isEqualTo(1L);
    }

    @Test
    void detailCountDecreasesOnceAfterLeaving() {
        UUID eventId = createEvent(user("host"));
        String firstSession = sessionFor(user("student-one"));
        String secondSession = sessionFor(user("student-two"));
        join(eventId, firstSession).expectStatus().isOk();
        join(eventId, secondSession).expectStatus().isOk();

        detail(eventId, secondSession).expectStatus().isOk().expectBody()
                .jsonPath("$.attendeeCount").isEqualTo(2);
        leave(eventId, firstSession).expectStatus().isNoContent();
        detail(eventId, secondSession).expectStatus().isOk().expectBody()
                .jsonPath("$.attendeeCount").isEqualTo(1);
        leave(eventId, firstSession).expectStatus().isNoContent();
        detail(eventId, secondSession).expectStatus().isOk().expectBody()
                .jsonPath("$.attendeeCount").isEqualTo(1);
    }

    @Test
    void anonymousLeaveIsUnauthorizedAndDoesNotDelete() {
        UUID eventId = createEvent(user("host"));
        String session = sessionFor(user("student"));
        join(eventId, session).expectStatus().isOk();

        client.delete().uri("/api/v1/events/" + eventId + "/attendance")
                .exchange().expectStatus().isUnauthorized();

        assertThat(attendance.countByEventId(eventId)).isEqualTo(1L);
    }

    @Test
    void missingAndHiddenEventsDoNotRevealInformationWhenLeaving() {
        String session = sessionFor(user("student"));
        leave(UUID.randomUUID(), session).expectStatus().isNotFound()
                .expectBody().jsonPath("$.code").isEqualTo("EVENT_NOT_FOUND");

        UUID eventId = createEvent(user("host"));
        UUID token = UUID.randomUUID();
        jdbc.update("update events set visibility = 'link_only', share_token = ? where id = ?", token, eventId);
        leave(eventId, session).expectStatus().isNotFound()
                .expectBody().jsonPath("$.code").isEqualTo("EVENT_NOT_FOUND");
        leaveWithToken(eventId, session, token.toString()).expectStatus().isNoContent();
    }

    @Test
    void canLeaveCancelledAndEndedEvents() {
        UUID cancelled = createEvent(user("host-cancelled"));
        String cancelledSession = sessionFor(user("student-cancelled"));
        join(cancelled, cancelledSession).expectStatus().isOk();
        jdbc.update("update events set status = 'cancelled' where id = ?", cancelled);
        leave(cancelled, cancelledSession).expectStatus().isNoContent();

        UUID ended = createEvent(user("host-ended"));
        String endedSession = sessionFor(user("student-ended"));
        join(ended, endedSession).expectStatus().isOk();
        jdbc.update("update events set starts_at = ?, ends_at = ? where id = ?",
                java.sql.Timestamp.from(TEST_NOW.minusNanos(1_000_000)),
                java.sql.Timestamp.from(TEST_NOW), ended);
        leave(ended, endedSession).expectStatus().isNoContent();
    }

    @Test
    void rejectsJoinsAtTheEndBoundary() {
        UUID eventId = createEvent(user("host"));
        jdbc.update("update events set starts_at = ?, ends_at = ? where id = ?",
                java.sql.Timestamp.from(TEST_NOW.minusNanos(1_000_000)),
                java.sql.Timestamp.from(TEST_NOW), eventId);

        join(eventId, sessionFor(user("student")))
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("EVENT_ENDED");

        assertThat(attendance.countByEventId(eventId)).isZero();
    }

    @Test
    void detailUsesTheRealAttendeeCountAndSameLinkTokenRule() {
        User host = user("host");
        UUID eventId = createEvent(host);
        String studentSession = sessionFor(user("student"));
        join(eventId, studentSession).expectStatus().isOk();

        client.get().uri("/api/v1/events/" + eventId)
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + studentSession)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.attendeeCount").isEqualTo(1)
                .jsonPath("$.endsAt").isNotEmpty();

        UUID token = UUID.randomUUID();
        jdbc.update("update events set visibility = 'link_only', share_token = ? where id = ?", token, eventId);
        // The student already joined, so they still reach it without the token; an outsider doesn't.
        client.get().uri("/api/v1/events/" + eventId)
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + studentSession)
                .exchange()
                .expectStatus().isOk();
        String outsiderSession = sessionFor(user("outsider"));
        client.get().uri("/api/v1/events/" + eventId)
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + outsiderSession)
                .exchange()
                .expectStatus().isNotFound();
        client.get().uri("/api/v1/events/" + eventId + "?token=" + token)
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + outsiderSession)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void rejectsCancelledEventsWithoutAddingAttendance() {
        User host = user("host");
        User student = user("student");
        UUID eventId = createEvent(host);

        jdbc.update(
                "update events set status = 'cancelled' where id = ?",
                eventId);

        join(eventId, sessionFor(student))
                .expectStatus().isEqualTo(409)
                .expectHeader()
                .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .expectBody()
                .jsonPath("$.status").isEqualTo(409)
                .jsonPath("$.code").isEqualTo("EVENT_CANCELLED")
                .jsonPath("$.detail").isNotEmpty();

        assertThat(attendance.countByEventId(eventId)).isZero();
    }

    @Test
    void rejectsMissingEvents() {
        User student = user("student");

        join(UUID.randomUUID(), sessionFor(student))
                .expectStatus().isNotFound()
                .expectHeader()
                .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .expectBody()
                .jsonPath("$.code").isEqualTo("EVENT_NOT_FOUND");

        assertThat(jdbc.queryForObject(
                "select count(*) from event_attendance",
                Long.class)).isZero();
    }

    @Test
    void rejectsAnonymousCallers() {
        UUID eventId = createEvent(user("host"));

        client.put()
                .uri("/api/v1/events/" + eventId + "/attendance")
                .exchange()
                .expectStatus().isUnauthorized();

        assertThat(attendance.countByEventId(eventId)).isZero();
    }

    @Test
    void validLinkOnlyTokenAllowsAnIdempotentJoin() {
        UUID eventId = createEvent(user("host"));
        UUID token = UUID.randomUUID();
        String session = sessionFor(user("student"));

        jdbc.update(
                "update events set visibility = 'link_only', share_token = ? where id = ?",
                token, eventId);

        for (int attempt = 0; attempt < 2; attempt++) {
            joinWithToken(eventId, session, token.toString())
                    .expectStatus().isOk()
                    .expectBody().isEmpty();
        }

        assertThat(attendance.countByEventId(eventId)).isEqualTo(1L);
    }

    @Test
    void missingOrInvalidTokensCannotJoinLinkOnlyEvents() {
        UUID eventId = createEvent(user("host"));
        UUID token = UUID.randomUUID();
        String session = sessionFor(user("student"));

        jdbc.update(
                "update events set visibility = 'link_only', share_token = ? where id = ?",
                token, eventId);

        join(eventId, session)
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("EVENT_NOT_FOUND");

        for (String invalid : new String[] {
                "",
                " ",
                "invalid",
                "1-1-1-1-1",
                UUID.randomUUID().toString()
        }) {
            joinWithToken(eventId, session, invalid)
                    .expectStatus().isNotFound()
                    .expectHeader()
                    .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                    .expectBody()
                    .jsonPath("$.code").isEqualTo("EVENT_NOT_FOUND");
        }

        assertThat(attendance.countByEventId(eventId)).isZero();
    }

    @Test
    void invalidTokenDoesNotRevealCancellation() {
        UUID eventId = createEvent(user("host"));
        String session = sessionFor(user("student"));

        jdbc.update(
                """
                update events
                set visibility = 'link_only', share_token = ?, status = 'cancelled'
                where id = ?
                """,
                UUID.randomUUID(), eventId);

        join(eventId, session)
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("EVENT_NOT_FOUND");

        assertThat(attendance.countByEventId(eventId)).isZero();
    }

    private User user(String name) {
        return authService.signIn(new GoogleIdentity(
                "attendance-" + name,
                name + "@stevens.edu",
                true,
                name,
                null));
    }

    private UUID createEvent(User host) {
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);

        Event event = Event.create(
                UUID.randomUUID(),
                host.getId(),
                "Study group",
                "Study together",
                "study",
                40.7440,
                -74.0255,
                "Library",
                now.plus(2, ChronoUnit.HOURS),
                now.plus(4, ChronoUnit.HOURS),
                "public",
                null,
                now);

        return events.saveAndFlush(event).getId();
    }

    private RestTestClient.ResponseSpec join(UUID eventId, String session) {
        return client.put()
                .uri("/api/v1/events/" + eventId + "/attendance")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + session)
                .exchange();
    }

    private RestTestClient.ResponseSpec joinWithToken(
            UUID eventId, String session, String token) {
        return client.put()
                .uri("/api/v1/events/" + eventId + "/attendance")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + session)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", token))
                .exchange();
    }

    private RestTestClient.ResponseSpec leave(UUID eventId, String session) {
        return client.delete()
                .uri("/api/v1/events/" + eventId + "/attendance")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + session)
                .exchange();
    }

    private RestTestClient.ResponseSpec leaveWithToken(UUID eventId, String session, String token) {
        return client.method(HttpMethod.DELETE)
                .uri("/api/v1/events/" + eventId + "/attendance")
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + session)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", token))
                .exchange();
    }

    private RestTestClient.ResponseSpec detail(UUID eventId, String session) {
        return client.get()
                .uri("/api/v1/events/" + eventId)
                .header(HttpHeaders.COOKIE, "JSESSIONID=" + session)
                .exchange();
    }

    private String sessionFor(User user) {
        SessionBody session = client.post()
                .uri("/api/v1/auth/session")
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
