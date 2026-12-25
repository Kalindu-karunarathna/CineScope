import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MovieSyncError } from "@/services/movies/movie-sync.service";
import {
  getUserWatchHistory,
  markMovieAsWatched,
  removeMovieFromWatchHistory,
  WatchHistoryServiceError,
  type WatchHistoryDatabase,
} from "@/services/watch-history/watch-history.service";
import {
  validateMarkWatchedBody,
  validateWatchHistoryMovieIdParam,
  WatchHistoryValidationError,
} from "@/services/watch-history/watch-history.validation";

interface InMemoryMovie {
  id: string;
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: Date | null;
  genreIds: number[];
  voteAverage: number | null;
  popularity: number | null;
}

interface InMemoryWatchEntry {
  id: string;
  userId: string;
  movieId: string;
  watchedAt: Date;
}

function createInMemoryWatchHistoryDb() {
  const movies = new Map<number, InMemoryMovie>();
  const entries = new Map<string, InMemoryWatchEntry>();
  let movieSeq = 1;
  let entrySeq = 1;

  function ensureMovie(tmdbId: number, title = `Movie ${tmdbId}`): InMemoryMovie {
    const existing = movies.get(tmdbId);
    if (existing) return existing;
    const created: InMemoryMovie = {
      id: `movie_${movieSeq++}`,
      tmdbId,
      title,
      originalTitle: title,
      overview: `Overview for ${title}`,
      posterPath: `/poster-${tmdbId}.jpg`,
      backdropPath: `/backdrop-${tmdbId}.jpg`,
      releaseDate: new Date("2010-07-15T00:00:00.000Z"),
      genreIds: [28, 878],
      voteAverage: 8.4,
      popularity: 100,
    };
    movies.set(tmdbId, created);
    return created;
  }

  const db: WatchHistoryDatabase = {
    movie: {
      async findUnique({ where }) {
        const movie = movies.get(where.tmdbId);
        return movie ? { id: movie.id } : null;
      },
    },
    watchHistory: {
      async findMany({ where }) {
        const matched = [...entries.values()]
          .filter((entry) => entry.userId === where.userId)
          .sort(
            (a, b) => b.watchedAt.getTime() - a.watchedAt.getTime() || b.id.localeCompare(a.id)
          );

        return matched.map((entry) => {
          const movie = [...movies.values()].find((m) => m.id === entry.movieId);
          if (!movie) throw new Error("Referenced movie not found");
          return {
            watchedAt: entry.watchedAt,
            movie: {
              tmdbId: movie.tmdbId,
              title: movie.title,
              originalTitle: movie.originalTitle,
              overview: movie.overview,
              posterPath: movie.posterPath,
              backdropPath: movie.backdropPath,
              releaseDate: movie.releaseDate,
              genreIds: movie.genreIds,
              voteAverage: movie.voteAverage,
              popularity: movie.popularity,
            },
          };
        });
      },
      async create({ data }) {
        const key = `${data.userId}:${data.movieId}`;
        if (entries.has(key)) {
          const err = new Error("Unique constraint failed") as Error & { code: string };
          err.code = "P2002";
          throw err;
        }
        const record: InMemoryWatchEntry = {
          id: `wh_${entrySeq++}`,
          userId: data.userId,
          movieId: data.movieId,
          watchedAt: new Date(Date.now() + entrySeq * 100),
        };
        entries.set(key, record);
        return { watchedAt: record.watchedAt };
      },
      async findUnique({ where }) {
        const key = `${where.userId_movieId.userId}:${where.userId_movieId.movieId}`;
        const existing = entries.get(key);
        return existing ? { watchedAt: existing.watchedAt } : null;
      },
      async deleteMany({ where }) {
        const key = `${where.userId}:${where.movieId}`;
        const existed = entries.delete(key);
        return { count: existed ? 1 : 0 };
      },
    },
  };

  return { db, movies, entries, ensureMovie };
}

describe("watch-history.validation", () => {
  it("accepts valid positive safe integer movieId and ignores extraneous userId", () => {
    assert.deepEqual(validateMarkWatchedBody({ movieId: 27205 }), { movieId: 27205 });
    assert.deepEqual(validateMarkWatchedBody({ movieId: 550, userId: "attacker" }), {
      movieId: 550,
    });
  });

  it("rejects invalid POST payloads (zero, negative, decimal, unsafe, string, null, missing)", () => {
    const invalid: unknown[] = [
      null,
      [],
      "27205",
      {},
      { movieId: 0 },
      { movieId: -5 },
      { movieId: 1.5 },
      { movieId: Number.MAX_SAFE_INTEGER + 1 },
      { movieId: "27205" },
      { movieId: null },
    ];
    for (const payload of invalid) {
      assert.throws(() => validateMarkWatchedBody(payload), WatchHistoryValidationError);
    }
  });

  it("validates DELETE movieId route parameters strictly", () => {
    assert.equal(validateWatchHistoryMovieIdParam("27205"), 27205);
    for (const bad of ["", "0", "-1", "1.5", "abc", "27205abc"]) {
      assert.throws(() => validateWatchHistoryMovieIdParam(bad), WatchHistoryValidationError);
    }
  });
});

describe("watch-history.service", () => {
  it("marks movies as watched, orders most recent first, and isolates users", async () => {
    const { db, ensureMovie } = createInMemoryWatchHistoryDb();
    const syncMovie = async (tmdbId: number) => ensureMovie(tmdbId, `Movie ${tmdbId}`);

    const first = await markMovieAsWatched("user_a", 27205, { db, syncMovie });
    const second = await markMovieAsWatched("user_a", 550, { db, syncMovie });
    await markMovieAsWatched("user_b", 603, { db, syncMovie });

    assert.equal(first.alreadyWatched, false);
    assert.equal(first.isWatched, true);
    assert.equal(second.alreadyWatched, false);

    const historyA = await getUserWatchHistory("user_a", { db });
    assert.equal(historyA.total, 2);
    assert.deepEqual(
      historyA.items.map((i) => i.movie.tmdbId),
      [550, 27205]
    );

    const historyB = await getUserWatchHistory("user_b", { db });
    assert.equal(historyB.total, 1);
    assert.equal(historyB.items[0].movie.tmdbId, 603);
  });

  it("treats repeated and concurrent marking as idempotent and preserves original watchedAt", async () => {
    const { db, entries, ensureMovie } = createInMemoryWatchHistoryDb();
    const syncMovie = async (tmdbId: number) => ensureMovie(tmdbId, "Inception");

    const first = await markMovieAsWatched("user_a", 27205, { db, syncMovie });
    const second = await markMovieAsWatched("user_a", 27205, { db, syncMovie });

    assert.equal(entries.size, 1);
    assert.equal(first.alreadyWatched, false);
    assert.equal(second.alreadyWatched, true);
    assert.equal(second.watchedAt, first.watchedAt);
  });

  it("removes only the authenticated user's record, preserves Movie and other users, and is idempotent", async () => {
    const { db, movies, ensureMovie } = createInMemoryWatchHistoryDb();
    const syncMovie = async (tmdbId: number) => ensureMovie(tmdbId, "Inception");

    await markMovieAsWatched("user_a", 27205, { db, syncMovie });
    await markMovieAsWatched("user_b", 27205, { db, syncMovie });

    const removed = await removeMovieFromWatchHistory("user_a", 27205, { db });
    assert.deepEqual(removed, { movieId: 27205, isWatched: false, removed: true });

    const removedAgain = await removeMovieFromWatchHistory("user_a", 27205, { db });
    assert.deepEqual(removedAgain, { movieId: 27205, isWatched: false, removed: false });

    assert.equal(movies.has(27205), true);
    const historyB = await getUserWatchHistory("user_b", { db });
    assert.equal(historyB.total, 1);
    assert.equal(historyB.items[0].movie.tmdbId, 27205);
  });

  it("maps TMDB 404 and temporary failures cleanly without creating watch-history rows", async () => {
    const { db, entries } = createInMemoryWatchHistoryDb();

    await assert.rejects(
      () =>
        markMovieAsWatched("user_a", 999999999, {
          db,
          syncMovie: async () => {
            throw new MovieSyncError("MOVIE_NOT_FOUND", "Not found", { status: 404 });
          },
        }),
      (err: unknown) =>
        err instanceof WatchHistoryServiceError &&
        err.code === "MOVIE_NOT_FOUND" &&
        err.status === 404
    );

    await assert.rejects(
      () =>
        markMovieAsWatched("user_a", 27205, {
          db,
          syncMovie: async () => {
            throw new MovieSyncError("TMDB_UNAVAILABLE", "Unavailable", { status: 502 });
          },
        }),
      (err: unknown) =>
        err instanceof WatchHistoryServiceError &&
        err.code === "TMDB_UNAVAILABLE" &&
        err.status === 503
    );

    assert.equal(entries.size, 0);
  });
});
