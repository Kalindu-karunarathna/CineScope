import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { QUERY_KEYS } from "@/constants/query-keys";
import {
  getWatchHistory,
  mapWatchHistoryMovieToTmdbMovie,
  markMovieAsWatched,
  removeMovieFromWatchHistory,
  WatchHistoryApiError,
} from "@/services/watch-history/watch-history-client";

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

describe("watch-history-client", () => {
  it("retrieves watch history via GET /api/watch-history", async () => {
    mockFetchResponse(200, {
      success: true,
      data: {
        items: [
          {
            movie: {
              tmdbId: 27205,
              title: "Inception",
              originalTitle: "Inception",
              overview: "Dreams",
              posterPath: "/poster.jpg",
              backdropPath: "/backdrop.jpg",
              releaseDate: "2010-07-15T00:00:00.000Z",
              genreIds: [28, 878],
              voteAverage: 8.4,
              popularity: 100,
            },
            watchedAt: "2026-12-25T10:00:00.000Z",
          },
        ],
        total: 1,
      },
    });

    const result = await getWatchHistory();
    assert.equal(result.total, 1);
    assert.equal(result.items[0].movie.tmdbId, 27205);
  });

  it("marks and removes movies via POST and DELETE", async () => {
    mockFetchResponse(201, {
      success: true,
      message: "Movie marked as watched.",
      data: {
        movieId: 27205,
        isWatched: true,
        watchedAt: "2026-12-25T10:00:00.000Z",
        alreadyWatched: false,
      },
    });
    const marked = await markMovieAsWatched(27205);
    assert.equal(marked.isWatched, true);
    assert.equal(marked.alreadyWatched, false);

    mockFetchResponse(200, {
      success: true,
      message: "Removed from watch history.",
      data: { movieId: 27205, isWatched: false, removed: true },
    });
    const removed = await removeMovieFromWatchHistory(27205);
    assert.deepEqual(removed, { movieId: 27205, isWatched: false, removed: true });
  });

  it("handles HTTP 401, 400, 404, 503, 500, network, malformed JSON, DTO mapping, and user-scoped keys", async () => {
    mockFetchResponse(401, { error: "Authentication required." });
    await assert.rejects(
      () => getWatchHistory(),
      (err: unknown) =>
        err instanceof WatchHistoryApiError && err.code === "UNAUTHORIZED" && err.status === 401
    );

    mockFetchResponse(400, { success: false, error: "movieId must be a positive integer." });
    await assert.rejects(
      () => markMovieAsWatched(0),
      (err: unknown) =>
        err instanceof WatchHistoryApiError && err.code === "BAD_REQUEST" && err.status === 400
    );

    mockFetchResponse(404, { success: false, error: "Movie not found on TMDB." });
    await assert.rejects(
      () => markMovieAsWatched(999999999),
      (err: unknown) =>
        err instanceof WatchHistoryApiError && err.code === "NOT_FOUND" && err.status === 404
    );

    mockFetchResponse(503, { success: false, error: "Movie service is temporarily unavailable." });
    await assert.rejects(
      () => markMovieAsWatched(27205),
      (err: unknown) =>
        err instanceof WatchHistoryApiError &&
        err.code === "SERVICE_UNAVAILABLE" &&
        err.status === 503
    );

    mockFetchResponse(500, { success: false, error: "Prisma internal error" });
    await assert.rejects(
      () => getWatchHistory(),
      (err: unknown) =>
        err instanceof WatchHistoryApiError &&
        err.code === "SERVER_ERROR" &&
        !err.message.includes("Prisma")
    );

    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    await assert.rejects(
      () => getWatchHistory(),
      (err: unknown) =>
        err instanceof WatchHistoryApiError && err.code === "NETWORK_ERROR" && err.status === 0
    );

    mockFetchResponse(200, "not-json", true);
    await assert.rejects(
      () => getWatchHistory(),
      (err: unknown) => err instanceof WatchHistoryApiError && err.code === "INVALID_RESPONSE"
    );

    const adapted = mapWatchHistoryMovieToTmdbMovie({
      tmdbId: 27205,
      title: "Inception",
      originalTitle: null,
      overview: null,
      posterPath: null,
      backdropPath: null,
      releaseDate: null,
      genreIds: [28],
      voteAverage: null,
      popularity: null,
    });
    assert.equal(adapted.id, 27205);
    assert.equal(adapted.vote_average, 0);
    assert.equal(adapted.release_date, "");

    assert.notDeepEqual(
      QUERY_KEYS.watchHistory.list("user_a"),
      QUERY_KEYS.watchHistory.list("user_b")
    );
    assert.notDeepEqual(QUERY_KEYS.watchHistory.list("user_a"), QUERY_KEYS.watchHistory.list(null));
  });
});
