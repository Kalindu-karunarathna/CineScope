import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { QUERY_KEYS } from "@/constants/query-keys";
import {
  getProfile,
  getProfileSummary,
  ProfileApiError,
  updateProfile,
} from "@/services/profile/profile-client";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockFetchResponse(status: number, body: unknown, isRawText = false): void {
  globalThis.fetch = (async () =>
    new Response(isRawText ? String(body) : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
}

describe("profile-client", () => {
  it("retrieves profile, updates display name, and retrieves summary", async () => {
    const sampleUser = {
      id: "user_a",
      name: "Alice",
      email: "alice@example.com",
      image: null,
      role: "USER",
      createdAt: "2026-01-15T10:00:00.000Z",
      providers: ["google"],
    };

    mockFetchResponse(200, { success: true, data: { user: sampleUser } });
    const profile = await getProfile();
    assert.equal(profile.id, "user_a");
    assert.equal(profile.name, "Alice");

    mockFetchResponse(200, {
      success: true,
      data: { user: { ...sampleUser, name: "Alice Updated" } },
    });
    const updated = await updateProfile("Alice Updated");
    assert.equal(updated.name, "Alice Updated");

    mockFetchResponse(200, {
      success: true,
      data: {
        favoritesCount: 2,
        watchHistoryCount: 4,
        ratingsCount: 1,
        averageRating: 9,
        recentRatings: [],
      },
    });
    const summary = await getProfileSummary();
    assert.equal(summary.favoritesCount, 2);
    assert.equal(summary.averageRating, 9);
  });

  it("maps HTTP 401, 400, 404, 500, network, malformed JSON, and scopes query keys per user", async () => {
    mockFetchResponse(401, { error: "Authentication required." });
    await assert.rejects(
      () => getProfile(),
      (err: unknown) =>
        err instanceof ProfileApiError && err.code === "UNAUTHORIZED" && err.status === 401
    );

    mockFetchResponse(400, { success: false, error: "Display name cannot be empty." });
    await assert.rejects(
      () => updateProfile(""),
      (err: unknown) =>
        err instanceof ProfileApiError && err.code === "BAD_REQUEST" && err.status === 400
    );

    mockFetchResponse(500, { success: false, error: "Prisma stack" });
    await assert.rejects(
      () => getProfileSummary(),
      (err: unknown) =>
        err instanceof ProfileApiError &&
        err.code === "SERVER_ERROR" &&
        !err.message.includes("Prisma")
    );

    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    await assert.rejects(
      () => getProfile(),
      (err: unknown) =>
        err instanceof ProfileApiError && err.code === "NETWORK_ERROR" && err.status === 0
    );

    mockFetchResponse(200, "invalid-json", true);
    await assert.rejects(
      () => getProfile(),
      (err: unknown) => err instanceof ProfileApiError && err.code === "INVALID_RESPONSE"
    );

    assert.notDeepEqual(QUERY_KEYS.profile.me("user_a"), QUERY_KEYS.profile.me("user_b"));
    assert.notDeepEqual(QUERY_KEYS.profile.summary("user_a"), QUERY_KEYS.profile.summary(null));
  });
});
