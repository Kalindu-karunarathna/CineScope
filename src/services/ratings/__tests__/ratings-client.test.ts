import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { QUERY_KEYS } from "@/constants/query-keys";
import {
  getMovieRatings,
  RatingsApiError,
  removeMovieRating,
  submitMovieRating,
} from "@/services/ratings/ratings-client";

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

describe("ratings-client", () => {
  it("retrieves community and user ratings via GET /api/ratings/[movieId]", async () => {
    mockFetchResponse(200, {
      success: true,
      data: {
        movieId: 550,
        communityRating: { average: 8.4, count: 25 },
        userRating: { score: 9, updatedAt: "2026-12-25T10:00:00.000Z" },
      },
    });

    const result = await getMovieRatings(550);
    assert.equal(result.movieId, 550);
    assert.deepEqual(result.communityRating, { average: 8.4, count: 25 });
    assert.equal(result.userRating?.score, 9);
  });

  it("submits and removes ratings via PUT and DELETE /api/ratings/[movieId]", async () => {
    mockFetchResponse(200, {
      success: true,
      message: "Rating saved successfully.",
      data: {
        movieId: 550,
        userRating: { score: 8, updatedAt: "2026-12-25T10:00:00.000Z" },
        communityRating: { average: 8.2, count: 26 },
      },
    });

    const saved = await submitMovieRating(550, 8);
    assert.equal(saved.userRating?.score, 8);
    assert.equal(saved.communityRating.count, 26);

    mockFetchResponse(200, {
      success: true,
      message: "Rating removed successfully.",
      data: {
        movieId: 550,
        userRating: null,
        communityRating: { average: 8.3, count: 25 },
      },
    });

    const removed = await removeMovieRating(550);
    assert.equal(removed.userRating, null);
    assert.equal(removed.communityRating.count, 25);
  });

  it("maps HTTP 401, 400, 404, 503, 500, network, and malformed responses safely", async () => {
    mockFetchResponse(401, { error: "Authentication required." });
    await assert.rejects(
      () => submitMovieRating(550, 8),
      (err: unknown) =>
        err instanceof RatingsApiError && err.code === "UNAUTHORIZED" && err.status === 401
    );

    mockFetchResponse(400, {
      success: false,
      error: "Rating score must be an integer between 1 and 10.",
    });
    await assert.rejects(
      () => submitMovieRating(550, 11),
      (err: unknown) =>
        err instanceof RatingsApiError && err.code === "BAD_REQUEST" && err.status === 400
    );

    mockFetchResponse(404, { success: false, error: "Movie not found on TMDB." });
    await assert.rejects(
      () => submitMovieRating(999999999, 8),
      (err: unknown) =>
        err instanceof RatingsApiError && err.code === "NOT_FOUND" && err.status === 404
    );

    mockFetchResponse(503, { success: false, error: "Movie service is temporarily unavailable." });
    await assert.rejects(
      () => submitMovieRating(550, 8),
      (err: unknown) =>
        err instanceof RatingsApiError && err.code === "SERVICE_UNAVAILABLE" && err.status === 503
    );

    mockFetchResponse(500, { success: false, error: "Internal Prisma error" });
    await assert.rejects(
      () => getMovieRatings(550),
      (err: unknown) =>
        err instanceof RatingsApiError &&
        err.code === "SERVER_ERROR" &&
        !err.message.includes("Prisma")
    );

    globalThis.fetch = (async () => {
      throw new TypeError("Network error");
    }) as typeof fetch;
    await assert.rejects(
      () => getMovieRatings(550),
      (err: unknown) =>
        err instanceof RatingsApiError && err.code === "NETWORK_ERROR" && err.status === 0
    );

    mockFetchResponse(200, "not-json", true);
    await assert.rejects(
      () => getMovieRatings(550),
      (err: unknown) => err instanceof RatingsApiError && err.code === "INVALID_RESPONSE"
    );

    assert.notDeepEqual(
      QUERY_KEYS.ratings.movie(550, "user_a"),
      QUERY_KEYS.ratings.movie(550, "user_b")
    );
    assert.notDeepEqual(
      QUERY_KEYS.ratings.movie(550, "user_a"),
      QUERY_KEYS.ratings.movie(550, null)
    );
  });
});
