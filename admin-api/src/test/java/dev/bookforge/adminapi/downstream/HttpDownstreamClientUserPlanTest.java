package dev.bookforge.adminapi.downstream;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import dev.bookforge.adminapi.config.DownstreamProperties;
import dev.bookforge.adminapi.config.ServiceJwtProperties;
import dev.bookforge.adminapi.dto.UserListResult;
import dev.bookforge.adminapi.dto.UserSearchResultEntry;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.List;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

/** Q1 (19 Nov): the user search and signups rows carry entitlements' {@code subscriptionPlan}. */
class HttpDownstreamClientUserPlanTest {

    private static final WireMockServer ENTITLEMENTS =
            new WireMockServer(WireMockConfiguration.options().bindAddress("127.0.0.1").dynamicPort());
    private static final String ROWS = "["
            + "{\"userId\":\"11111111-1111-4111-8111-111111111111\",\"email\":\"w@x.co\","
            + "\"accountStatus\":\"ACTIVE\",\"createdAt\":\"2026-11-01T00:00:00Z\",\"subscriptionPlan\":\"writer\"},"
            + "{\"userId\":\"22222222-2222-4222-8222-222222222222\",\"email\":\"f@x.co\","
            + "\"accountStatus\":\"ACTIVE\",\"createdAt\":\"2026-11-01T00:00:00Z\",\"subscriptionPlan\":null}"
            + "]";

    private HttpDownstreamClient client;

    @BeforeAll
    static void start() {
        ENTITLEMENTS.start();
    }

    @AfterAll
    static void stop() {
        ENTITLEMENTS.stop();
    }

    @BeforeEach
    void setUp() {
        ENTITLEMENTS.resetAll();
        ObjectMapper mapper = new ObjectMapper();
        String base = "http://127.0.0.1:" + ENTITLEMENTS.port();
        client = new HttpDownstreamClient(
                new DownstreamProperties(base, base, base, base),
                new ServiceAccountTokenFactory(
                        new ServiceJwtProperties("dev-only-hs256-shared-secret-change-me",
                                "bookforge-internal", "admin-api"), mapper),
                mapper, Duration.ofMillis(300));
    }

    @Test
    void searchRowsCarryThePlanAndNullForFree() {
        ENTITLEMENTS.stubFor(get(urlPathEqualTo("/internal/admin/users/search"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody(ROWS)));

        List<UserSearchResultEntry> rows = client.searchUsers("x.co", 10);

        assertThat(rows).extracting(UserSearchResultEntry::subscriptionPlan).containsExactly("writer", null);
    }

    @Test
    void signupRowsCarryThePlan() {
        ENTITLEMENTS.stubFor(get(urlPathEqualTo("/internal/admin/users"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("{\"users\":" + ROWS + ",\"total\":2}")));

        UserListResult page = client.listUsers(null, null, null, null, 0, 50);

        assertThat(page.users()).extracting(UserSearchResultEntry::subscriptionPlan).containsExactly("writer", null);
    }
}
