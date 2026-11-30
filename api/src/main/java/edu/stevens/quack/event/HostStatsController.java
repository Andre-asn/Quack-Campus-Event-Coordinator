package edu.stevens.quack.event;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HostStatsController {

    private final HostStatsService stats;

    public HostStatsController(HostStatsService stats) {
        this.stats = stats;
    }

    @GetMapping("/api/v1/me/stats")
    public HostStatsService.HostStats mine() {
        return stats.mine();
    }
}
