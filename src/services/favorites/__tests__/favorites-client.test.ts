import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { QUERY_KEYS } from "@/constants/query-keys";
import {
  addFavorite,
  FavoritesApiError,
  getFavorites,
  mapFavoriteMovieToTmdbMovie,
  removeFavorite,
  type FavoriteMovieDto,
} from "@/services/favorites/favorites-client";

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

const SAMPLE_FAVORITE: FavoriteMovieDto = {
  tmdbId: 27205,
  title: "Inception",
  originalTitle: "Inception",
  overview: "A thief steals secrets from dreams.",
  posterPath: "/poster.jpg",
  backdropPath: "/backdrop.jpg",
  releaseDate: "2010-07-15T00:00:00.000Z",
  genreIds: [28, 878, 80],
  voteAverage: 8.373,
  popularity: 74.1987,
  favoritedAt: "2026-12-25T04:56:00.000Z",
};

describe("favorites-client", () => {
  it("retrieves populated favorites from GET /api/favorites", async () => {
    mockFetchResponse(200, {
      success: true,
      data: { favorites: [SAMPLE_FAVORITE], total: 1 },
    });

    const result = await getFavorites();
    assert.equal(result.total, 1);
    assert.equal(result.favorites[0].tmdbId, 27205);
    assert.equal(result.favorites[0].title, "Inception");
  });

  it("handles empty GET /api/favorites response", async () => {
    mockFetchResponse(200, {
      success: true,
      data: { favorites: [], total: 0 },
    });

    const result = await getFavorites();
    assert.deepEqual(result, { favorites: [], total: 0 });
  });

  it("adds a favorite via POST /api/favorites", async () => {
    mockFetchResponse(201, {
      success: true,
      data: {
        favorite: {
          tmdbId: 27205,
          title: "Inception",
          favoritedAt: "2026-12-25T04:56:00.000Z",
        },
        alreadyFavorited: false,
      },
    });

    const result = await addFavorite(27205);
    assert.equal(result.alreadyFavorited, false);
    assert.equal(result.favorite.tmdbId, 27205);
  });

  it("removes a favorite via DELETE /api/favorites/[movieId]", async () => {
    mockFetchResponse(200, {
      success: true,
      data: { tmdbId: 27205, removed: true },
    });

    const result = await removeFavorite(27205);
    assert.deepEqual(result, { tmdbId: 27205, removed: true });
  });

  it("maps HTTP 401, 400, 404, 503, and 500 responses to safe FavoritesApiError instances", async () => {
    mockFetchResponse(401, { error: "Authentication required." });
    await assert.rejects(
      () => getFavorites(),
      (err: unknown) =>
        err instanceof FavoritesApiError && err.code === "UNAUTHORIZED" && err.status === 401
    );

    mockFetchResponse(400, { success: false, error: "tmdbId must be a positive integer." });
    await assert.rejects(
      () => addFavorite(0),
      (err: unknown) =>
        err instanceof FavoritesApiError &&
        err.code === "BAD_REQUEST" &&
        err.status === 400 &&
        err.message === "tmdbId must be a positive integer."
    );

    mockFetchResponse(404, { success: false, error: "Movie not found on TMDB." });
    await assert.rejects(
      () => addFavorite(999999999),
      (err: unknown) =>
        err instanceof FavoritesApiError && err.code === "NOT_FOUND" && err.status === 404
    );

    mockFetchResponse(503, { success: false, error: "Movie service is temporarily unavailable." });
    await assert.rejects(
      () => addFavorite(27205),
      (err: unknown) =>
        err instanceof FavoritesApiError && err.code === "SERVICE_UNAVAILABLE" && err.status === 503
    );

    mockFetchResponse(500, { success: false, error: "Prisma internal stack trace" });
    await assert.rejects(
      () => getFavorites(),
      (err: unknown) =>
        err instanceof FavoritesApiError &&
        err.code === "SERVER_ERROR" &&
        err.status === 500 &&
        !err.message.includes("Prisma")
    );
  });

  it("handles network failures and malformed/unexpected responses safely", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;

    await assert.rejects(
      () => getFavorites(),
      (err: unknown) =>
        err instanceof FavoritesApiError && err.code === "NETWORK_ERROR" && err.status === 0
    );

    mockFetchResponse(200, "not valid json", true);
    await assert.rejects(
      () => getFavorites(),
      (err: unknown) => err instanceof FavoritesApiError && err.code === "INVALID_RESPONSE"
    );

    mockFetchResponse(200, { success: true, data: { unexpected: true } });
    await assert.rejects(
      () => getFavorites(),
      (err: unknown) => err instanceof FavoritesApiError && err.code === "INVALID_RESPONSE"
    );
  });

  it("maps FavoriteMovieDto with nullable fields safely to Movie and scopes query keys per user", () => {
    const mapped = mapFavoriteMovieToTmdbMovie({
      ...SAMPLE_FAVORITE,
      originalTitle: null,
      overview: null,
      posterPath: null,
      backdropPath: null,
      releaseDate: null,
      voteAverage: null,
      popularity: null,
    });

    assert.equal(mapped.id, 27205);
    assert.equal(mapped.title, "Inception");
    assert.equal(mapped.original_title, "Inception");
    assert.equal(mapped.overview, "");
    assert.equal(mapped.release_date, "");
    assert.equal(mapped.vote_average, 0);
    assert.deepEqual(mapped.genre_ids, [28, 878, 80]);

    assert.notDeepEqual(QUERY_KEYS.favorites.list("user_a"), QUERY_KEYS.favorites.list("user_b"));
    assert.notDeepEqual(QUERY_KEYS.favorites.list("user_a"), QUERY_KEYS.favorites.list(null));
  });
});
