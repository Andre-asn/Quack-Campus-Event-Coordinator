create table event_view (
    event_id uuid not null,
    viewer_id uuid not null,
    viewed_at timestamp(6) with time zone not null,

    constraint event_view_event_fk
        foreign key (event_id)
        references events(id),

    constraint event_view_viewer_fk
        foreign key (viewer_id)
        references users(id)
);

-- One view per viewer per event per campus day; a repeat insert hits this and does nothing.
create unique index event_view_daily_unique_idx
    on event_view (event_id, viewer_id, ((viewed_at at time zone 'America/New_York')::date));
