package edu.stevens.quack.event;

import java.time.Instant;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

// What the detail sheet shows. Attendee names are deliberately absent: only attendees may see them,
// through the attendee list. The share token and the view and join counts are present only for the host.
public record EventDetail(
        UUID id,
        String title,
        String description,
        String category,
        String locationLabel,
        double latitude,
        double longitude,
        Instant startsAt,
        Instant endsAt,
        String status,
        Host host,
        long attendeeCount,
        String visibility,
        @JsonInclude(JsonInclude.Include.NON_NULL) UUID shareToken,
        boolean joined,
        boolean hosting,
        boolean startingSoon,
        @JsonInclude(JsonInclude.Include.NON_NULL) HostCounts hostCounts) {

    public record Host(String displayName, String avatarUrl) {
    }

    // Views are one per viewer per campus day; neither count includes the host.
    public record HostCounts(long views, long joins) {
    }
}
