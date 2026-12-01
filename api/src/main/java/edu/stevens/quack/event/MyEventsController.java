package edu.stevens.quack.event;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MyEventsController {

    private final MyEventsService events;

    public MyEventsController(MyEventsService events) {
        this.events = events;
    }

    @GetMapping("/api/v1/me/events")
    public MyEventsService.MyEventsPage mine(
            @RequestParam(required = false) String tab,
            @RequestParam(required = false) String limit,
            @RequestParam(required = false) String cursor) {
        return events.mine(tab, limit, cursor);
    }
}
