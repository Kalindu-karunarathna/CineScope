import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Movie as PrismaMovie, Prisma } from "@/generated/prisma/client";
import {
  extractGenreIds,
  mapTmdbMovieToPrismaUpsertData,
  MovieValidationError,
  normalizeOptionalString,
  parseReleaseDate,
  parseTmdbMovieId,
} from "@/services/movies/movie.mapper";
import {
  MovieSyncError,
  syncMovieFromTMDB,
  type MovieSyncDatabase,
} from "@/services/movies/movie-sync.service";
import { TmdbApiError } from "@/services/tmdb/tmdb-server";
import type { MovieDetails } from "@/services/tmdb/types";

function createSampleTmdbMovie(overrides: Partial<MovieDetails> = {}): MovieDetails {
  return {
    id: 27205,
    title: "Inception",
    original_title: "Inception",
    overview: "A thief who steals corporate secrets through dream-sharing technology.",
    poster_path: "/poster-inception.jpg",
    backdrop_path: "/backdrop-inception.jpg",
    release_date: "2010-07-16",
    vote_average: 8.36,
    vote_count: 35000,
    popularity: 120.5,
    adult: false,
    original_language: "en",
    genre_ids: [],
    genres: [
      { id: 28, name: "Action" },
      { id: 878, name: "Science Fiction" },
      { id: 12, name: "Adventure" },
    ],
    runtime: 148,
    tagline: "Your mind is the scene of the crime.",
    homepage: "https://www.warnerbros.com/movies/inception",
    budget: 160000000,
    revenue: 836800000,
    status: "Released",
    ...overrides,
  };
}

interface StoredMovieWithRelations extends PrismaMovie {
  favoriteIds: string[];
}

function createInMemoryMovieDb() {
  const store = new Map<number, StoredMovieWithRelations>();
  let sequence = 1;

  const db: MovieSyncDatabase = {
    movie: {
      async upsert({
        where,
        create,
        update,
      }: {
        where: Prisma.MovieWhereUniqueInput;
        create: Prisma.MovieCreateInput;
        update: Prisma.MovieUpdateInput;
      }): Promise<PrismaMovie> {
        const tmdbId = where.tmdbId;
        if (typeof tmdbId !== "number") {
          throw new Error("Expected numeric tmdbId in upsert where clause");
        }

        const existing = store.get(tmdbId);
        const now = new Date();

        if (!existing) {
          const created: StoredMovieWithRelations = {
            id: `cm_test_${sequence++}`,
            tmdbId: create.tmdbId,
            title: create.title,
            originalTitle: create.originalTitle ?? null,
            overview: create.overview ?? null,
            posterPath: create.posterPath ?? null,
            backdropPath: create.backdropPath ?? null,
            releaseDate:
              create.releaseDate instanceof Date
                ? create.releaseDate
                : typeof create.releaseDate === "string"
                  ? new Date(create.releaseDate)
                  : null,
            originalLanguage: create.originalLanguage ?? null,
            genreIds: Array.isArray(create.genreIds) ? [...create.genreIds] : [],
            voteAverage: create.voteAverage ?? null,
            popularity: create.popularity ?? null,
            createdAt: now,
            updatedAt: now,
            favoriteIds: [],
          };
          store.set(tmdbId, created);
          return created;
        }

        const updated: StoredMovieWithRelations = {
          ...existing,
          title: typeof update.title === "string" ? update.title : existing.title,
          originalTitle:
            typeof update.originalTitle === "string"
              ? update.originalTitle
              : existing.originalTitle,
          overview: typeof update.overview === "string" ? update.overview : existing.overview,
          posterPath:
            typeof update.posterPath === "string" ? update.posterPath : existing.posterPath,
          backdropPath:
            typeof update.backdropPath === "string" ? update.backdropPath : existing.backdropPath,
          releaseDate:
            update.releaseDate instanceof Date ? update.releaseDate : existing.releaseDate,
          originalLanguage:
            typeof update.originalLanguage === "string"
              ? update.originalLanguage
              : existing.originalLanguage,
          genreIds: Array.isArray(update.genreIds) ? [...update.genreIds] : existing.genreIds,
          voteAverage:
            typeof update.voteAverage === "number" ? update.voteAverage : existing.voteAverage,
          popularity:
            typeof update.popularity === "number" ? update.popularity : existing.popularity,
          updatedAt: now,
        };
        store.set(tmdbId, updated);
        return updated;
      },
    },
  };

  return { db, store };
}

describe("movie.mapper", () => {
  it("parses valid TMDB IDs and rejects invalid values", () => {
    assert.equal(parseTmdbMovieId(550), 550);
    assert.equal(parseTmdbMovieId("550"), 550);
    assert.equal(parseTmdbMovieId(" 27205 "), 27205);

    for (const invalid of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "", "abc", "123abc"]) {
      assert.throws(() => parseTmdbMovieId(invalid), MovieValidationError);
    }
  });

  it("normalizes optional strings and rejects sentinel literals", () => {
    assert.equal(normalizeOptionalString("  Inception  "), "Inception");
    assert.equal(normalizeOptionalString(""), null);
    assert.equal(normalizeOptionalString("   "), null);
    assert.equal(normalizeOptionalString("undefined"), null);
    assert.equal(normalizeOptionalString("null"), null);
    assert.equal(normalizeOptionalString(null), null);
  });

  it("parses valid YYYY-MM-DD release dates and returns null for empty or invalid dates", () => {
    const valid = parseReleaseDate("2010-07-16");
    assert.ok(valid instanceof Date);
    assert.equal(valid.toISOString(), "2010-07-16T00:00:00.000Z");

    assert.equal(parseReleaseDate(""), null);
    assert.equal(parseReleaseDate(null), null);
    assert.equal(parseReleaseDate("not-a-date"), null);
    assert.equal(parseReleaseDate("2024-02-31"), null);
  });

  it("extracts deduplicated positive genre IDs from genres or genre_ids", () => {
    assert.deepEqual(
      extractGenreIds({
        genres: [
          { id: 28, name: "Action" },
          { id: 28, name: "Action" },
          { id: 878, name: "Sci-Fi" },
        ],
      }),
      [28, 878]
    );
    assert.deepEqual(extractGenreIds({ genre_ids: [18, 35, -1, 0] }), [18, 35]);
    assert.deepEqual(extractGenreIds({}), []);
  });

  it("omits null/empty optional fields from update payload to protect existing metadata", () => {
    const mapped = mapTmdbMovieToPrismaUpsertData({
      id: 27205,
      title: "Inception",
      original_title: "",
      overview: "null",
      poster_path: null,
      backdrop_path: null,
      release_date: "",
      original_language: "undefined",
      genres: [],
      vote_average: Number.NaN,
      popularity: -5,
    });

    assert.equal(mapped.create.overview, null);
    assert.equal(mapped.create.releaseDate, null);
    assert.deepEqual(mapped.create.genreIds, []);

    assert.equal(mapped.update.title, "Inception");
    assert.equal("overview" in mapped.update, false);
    assert.equal("releaseDate" in mapped.update, false);
    assert.equal("genreIds" in mapped.update, false);
    assert.equal("voteAverage" in mapped.update, false);
  });
});

describe("syncMovieFromTMDB", () => {
  it("creates a new movie record when not yet in the database", async () => {
    const { db, store } = createInMemoryMovieDb();
    const movie = await syncMovieFromTMDB(27205, {
      fetchMovieDetails: async () => createSampleTmdbMovie(),
      db,
    });

    assert.equal(store.size, 1);
    assert.equal(movie.tmdbId, 27205);
    assert.equal(movie.title, "Inception");
    assert.deepEqual(movie.genreIds, [28, 878, 12]);
    assert.equal(movie.releaseDate?.toISOString(), "2010-07-16T00:00:00.000Z");
  });

  it("updates existing movie without duplicating records, changing id, or erasing relations", async () => {
    const { db, store } = createInMemoryMovieDb();
    const first = await syncMovieFromTMDB(27205, {
      fetchMovieDetails: async () => createSampleTmdbMovie(),
      db,
    });
    store.get(27205)!.favoriteIds.push("fav_1");

    const second = await syncMovieFromTMDB(27205, {
      fetchMovieDetails: async () =>
        createSampleTmdbMovie({
          title: "Inception (Updated)",
          overview: "",
          release_date: "",
          genres: [],
          popularity: 200.5,
        }),
      db,
    });

    assert.equal(store.size, 1);
    assert.equal(second.id, first.id);
    assert.equal(second.title, "Inception (Updated)");
    assert.equal(second.overview, first.overview);
    assert.equal(second.releaseDate?.toISOString(), first.releaseDate?.toISOString());
    assert.deepEqual(second.genreIds, [28, 878, 12]);
    assert.equal(second.popularity, 200.5);
    assert.deepEqual(store.get(27205)!.favoriteIds, ["fav_1"]);
  });

  it("handles concurrent requests for the same movie without duplicates", async () => {
    const { db, store } = createInMemoryMovieDb();
    const [a, b] = await Promise.all([
      syncMovieFromTMDB(27205, {
        fetchMovieDetails: async () => createSampleTmdbMovie(),
        db,
      }),
      syncMovieFromTMDB(27205, {
        fetchMovieDetails: async () => createSampleTmdbMovie({ popularity: 150 }),
        db,
      }),
    ]);

    assert.equal(store.size, 1);
    assert.equal(a.id, b.id);
  });

  it("rejects invalid TMDB IDs with INVALID_TMDB_ID", async () => {
    const { db } = createInMemoryMovieDb();
    await assert.rejects(
      () =>
        syncMovieFromTMDB("-42", { fetchMovieDetails: async () => createSampleTmdbMovie(), db }),
      (error: unknown) =>
        error instanceof MovieSyncError && error.code === "INVALID_TMDB_ID" && error.status === 400
    );
  });

  it("maps TMDB 404, 429, timeout, and 5xx failures to controlled MovieSyncError codes", async () => {
    const { db } = createInMemoryMovieDb();

    await assert.rejects(
      () =>
        syncMovieFromTMDB(999999999, {
          fetchMovieDetails: async () => {
            throw new TmdbApiError("NOT_FOUND", "Not found", { status: 404 });
          },
          db,
        }),
      (error: unknown) => error instanceof MovieSyncError && error.code === "MOVIE_NOT_FOUND"
    );

    await assert.rejects(
      () =>
        syncMovieFromTMDB(27205, {
          fetchMovieDetails: async () => {
            throw new TmdbApiError("RATE_LIMITED", "Rate limited", { status: 429 });
          },
          db,
        }),
      (error: unknown) => error instanceof MovieSyncError && error.code === "TMDB_RATE_LIMITED"
    );

    await assert.rejects(
      () =>
        syncMovieFromTMDB(27205, {
          fetchMovieDetails: async () => {
            throw new TmdbApiError("TIMEOUT", "Timed out");
          },
          db,
        }),
      (error: unknown) => error instanceof MovieSyncError && error.code === "TMDB_TIMEOUT"
    );

    await assert.rejects(
      () =>
        syncMovieFromTMDB(27205, {
          fetchMovieDetails: async () => {
            throw new TmdbApiError("UPSTREAM_ERROR", "Server error", { status: 503 });
          },
          db,
        }),
      (error: unknown) => error instanceof MovieSyncError && error.code === "TMDB_UNAVAILABLE"
    );
  });

  it("rejects malformed TMDB responses with INVALID_TMDB_RESPONSE", async () => {
    const { db } = createInMemoryMovieDb();
    await assert.rejects(
      () =>
        syncMovieFromTMDB(27205, {
          fetchMovieDetails: async () => createSampleTmdbMovie({ title: "   " }),
          db,
        }),
      (error: unknown) => error instanceof MovieSyncError && error.code === "INVALID_TMDB_RESPONSE"
    );
  });

  it("wraps database failures as controlled DATABASE_ERROR without leaking internals", async () => {
    const failingDb: MovieSyncDatabase = {
      movie: {
        async upsert() {
          throw new Error("FATAL: password authentication failed for user neon");
        },
      },
    };

    await assert.rejects(
      () =>
        syncMovieFromTMDB(27205, {
          fetchMovieDetails: async () => createSampleTmdbMovie(),
          db: failingDb,
        }),
      (error: unknown) =>
        error instanceof MovieSyncError &&
        error.code === "DATABASE_ERROR" &&
        !error.message.includes("password")
    );
  });
});
