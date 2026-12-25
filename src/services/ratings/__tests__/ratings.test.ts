import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MovieSyncError } from "@/services/movies/movie-sync.service";
import {
  getMovieRatings,
  RatingServiceError,
  removeUserRating,
  upsertUserRating,
  type RatingsDatabase,
} from "@/services/ratings/ratings.service";
import {
  RatingValidationError,
  validateRatingBody,
  validateRatingMovieIdParam,
  validateRatingScore,
} from "@/services/ratings/ratings.validation";

interface InMemoryMovie {
  id: string;
  tmdbId: number;
  title: string;
}

interface InMemoryRating {
  userId: string;
  movieId: string;
  score: number;
  updatedAt: Date;
}

function createInMemoryRatingsDb() {
  const movies = new Map<number, InMemoryMovie>();
  const ratings = new Map<string, InMemoryRating>();
  let movieSeq = 1;

  function ensureMovie(tmdbId: number, title = `Movie ${tmdbId}`): InMemoryMovie {
    const existing = movies.get(tmdbId);
    if (existing) return existing;
    const created: InMemoryMovie = { id: `movie_${movieSeq++}`, tmdbId, title };
    movies.set(tmdbId, created);
    return created;
  }

  const db: RatingsDatabase = {
    movie: {
      async findUnique({ where }) {
        const movie = movies.get(where.tmdbId);
        return movie ? { id: movie.id } : null;
      },
    },
    rating: {
      async aggregate({ where }) {
        const list = [...ratings.values()].filter((r) => r.movieId === where.movieId);
        if (list.length === 0) {
          return { _avg: { score: null }, _count: { _all: 0 } };
        }
        const sum = list.reduce((acc, r) => acc + r.score, 0);
        return { _avg: { score: sum / list.length }, _count: { _all: list.length } };
      },
      async findUnique({ where }) {
        const key = `${where.userId_movieId.userId}:${where.userId_movieId.movieId}`;
        const existing = ratings.get(key);
        return existing ? { score: existing.score, updatedAt: existing.updatedAt } : null;
      },
      async upsert({ where, create, update }) {
        const key = `${where.userId_movieId.userId}:${where.userId_movieId.movieId}`;
        const existing = ratings.get(key);
        const now = new Date();
        if (existing) {
          existing.score = update.score;
          existing.updatedAt = now;
          return { score: existing.score, updatedAt: existing.updatedAt };
        }
        const created: InMemoryRating = {
          userId: create.userId,
          movieId: create.movieId,
          score: create.score,
          updatedAt: now,
        };
        ratings.set(key, created);
        return { score: created.score, updatedAt: created.updatedAt };
      },
      async deleteMany({ where }) {
        const key = `${where.userId}:${where.movieId}`;
        const existed = ratings.delete(key);
        return { count: existed ? 1 : 0 };
      },
    },
  };

  return { db, movies, ratings, ensureMovie };
}

describe("ratings.validation", () => {
  it("accepts integer scores 1 through 10 and rejects all invalid values", () => {
    for (let score = 1; score <= 10; score++) {
      assert.equal(validateRatingScore(score), score);
    }

    const invalidScores: unknown[] = [
      0,
      11,
      -1,
      8.5,
      "8",
      null,
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      true,
    ];
    for (const invalid of invalidScores) {
      assert.throws(() => validateRatingScore(invalid), RatingValidationError);
    }
  });

  it("validates PUT request bodies and ignores extraneous fields", () => {
    assert.deepEqual(validateRatingBody({ score: 9 }), { score: 9 });
    assert.deepEqual(validateRatingBody({ score: 7, userId: "attacker" }), { score: 7 });

    for (const bad of [null, [], "9", {}, { score: "9" }, { score: 0 }, { score: 11 }]) {
      assert.throws(() => validateRatingBody(bad), RatingValidationError);
    }
  });

  it("validates TMDB movieId route parameters strictly", () => {
    assert.equal(validateRatingMovieIdParam("550"), 550);

    for (const bad of ["", "0", "-5", "1.5", "abc", "550abc"]) {
      assert.throws(() => validateRatingMovieIdParam(bad), RatingValidationError);
    }
  });
});

describe("ratings.service", () => {
  it("returns empty community stats and null userRating when movie has no ratings", async () => {
    const { db } = createInMemoryRatingsDb();
    const res = await getMovieRatings(550, "user_a", { db });

    assert.deepEqual(res, {
      movieId: 550,
      communityRating: { average: null, count: 0 },
      userRating: null,
    });
  });

  it("creates, updates, and aggregates ratings without creating duplicates", async () => {
    const { db, ratings, ensureMovie } = createInMemoryRatingsDb();
    const syncMovie = async (tmdbId: number) => ensureMovie(tmdbId, "Fight Club");

    const r1 = await upsertUserRating("user_a", 550, 8, { db, syncMovie });
    assert.equal(r1.userRating?.score, 8);
    assert.deepEqual(r1.communityRating, { average: 8, count: 1 });

    // User A updates their rating (no duplicate row)
    const r2 = await upsertUserRating("user_a", 550, 9, { db, syncMovie });
    assert.equal(ratings.size, 1);
    assert.equal(r2.userRating?.score, 9);
    assert.deepEqual(r2.communityRating, { average: 9, count: 1 });

    // User B rates the same movie
    const r3 = await upsertUserRating("user_b", 550, 7, { db, syncMovie });
    assert.equal(ratings.size, 2);
    assert.equal(r3.userRating?.score, 7);
    assert.deepEqual(r3.communityRating, { average: 8, count: 2 });

    // Public unauthenticated retrieval returns community stats and userRating: null
    const publicView = await getMovieRatings(550, null, { db });
    assert.deepEqual(publicView.communityRating, { average: 8, count: 2 });
    assert.equal(publicView.userRating, null);

    // User A sees their own rating (9), not User B's (7)
    const userAView = await getMovieRatings(550, "user_a", { db });
    assert.equal(userAView.userRating?.score, 9);
  });

  it("removes only the authenticated user's rating, preserves Movie and other users, and is idempotent", async () => {
    const { db, movies, ensureMovie } = createInMemoryRatingsDb();
    const syncMovie = async (tmdbId: number) => ensureMovie(tmdbId, "Fight Club");

    await upsertUserRating("user_a", 550, 9, { db, syncMovie });
    await upsertUserRating("user_b", 550, 7, { db, syncMovie });

    // User A removes their rating
    const removed = await removeUserRating("user_a", 550, { db });
    assert.equal(removed.removed, true);
    assert.equal(removed.userRating, null);
    assert.deepEqual(removed.communityRating, { average: 7, count: 1 });

    // Repeated DELETE is safe and idempotent
    const removedAgain = await removeUserRating("user_a", 550, { db });
    assert.equal(removedAgain.removed, false);
    assert.deepEqual(removedAgain.communityRating, { average: 7, count: 1 });

    // Movie record and User B's rating remain intact
    assert.equal(movies.has(550), true);
    const userBView = await getMovieRatings(550, "user_b", { db });
    assert.equal(userBView.userRating?.score, 7);
  });

  it("maps TMDB 404 and upstream failures to controlled RatingServiceError codes", async () => {
    const { db } = createInMemoryRatingsDb();

    await assert.rejects(
      () =>
        upsertUserRating("user_a", 999999999, 8, {
          db,
          syncMovie: async () => {
            throw new MovieSyncError("MOVIE_NOT_FOUND", "Not found", { status: 404 });
          },
        }),
      (err: unknown) =>
        err instanceof RatingServiceError && err.code === "MOVIE_NOT_FOUND" && err.status === 404
    );

    await assert.rejects(
      () =>
        upsertUserRating("user_a", 550, 8, {
          db,
          syncMovie: async () => {
            throw new MovieSyncError("TMDB_UNAVAILABLE", "Unavailable", { status: 502 });
          },
        }),
      (err: unknown) =>
        err instanceof RatingServiceError && err.code === "TMDB_UNAVAILABLE" && err.status === 503
    );
  });
});
