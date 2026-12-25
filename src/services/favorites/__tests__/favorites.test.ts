import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addUserFavorite,
  FavoriteServiceError,
  getUserFavorites,
  removeUserFavorite,
  type FavoritesDatabase,
} from "@/services/favorites/favorites.service";
import {
  FavoriteValidationError,
  validateAddFavoriteBody,
  validateFavoriteMovieIdParam,
} from "@/services/favorites/favorites.validation";
import { MovieSyncError } from "@/services/movies/movie-sync.service";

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

interface InMemoryFavorite {
  id: string;
  userId: string;
  movieId: string;
  createdAt: Date;
}

function createInMemoryFavoritesDb() {
  const movies = new Map<number, InMemoryMovie>();
  const favorites = new Map<string, InMemoryFavorite>();
  let movieSeq = 1;
  let favSeq = 1;

  function ensureMovie(tmdbId: number, title = `Movie ${tmdbId}`): InMemoryMovie {
    const existing = movies.get(tmdbId);
    if (existing) return existing;

    const created: InMemoryMovie = {
      id: `movie_internal_${movieSeq++}`,
      tmdbId,
      title,
      originalTitle: title,
      overview: `Overview for ${title}`,
      posterPath: `/poster-${tmdbId}.jpg`,
      backdropPath: `/backdrop-${tmdbId}.jpg`,
      releaseDate: new Date("2010-07-15T00:00:00.000Z"),
      genreIds: [28, 878],
      voteAverage: 8.4,
      popularity: 100.5,
    };
    movies.set(tmdbId, created);
    return created;
  }

  const db: FavoritesDatabase = {
    movie: {
      async findUnique({ where }) {
        const movie = movies.get(where.tmdbId);
        return movie ? { id: movie.id } : null;
      },
    },
    favorite: {
      async findMany({ where }) {
        const matched = [...favorites.values()]
          .filter((f) => f.userId === where.userId)
          .sort(
            (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id)
          );

        return matched.map((fav) => {
          const movie = [...movies.values()].find((m) => m.id === fav.movieId);
          if (!movie) {
            throw new Error("Referenced movie not found");
          }
          return {
            createdAt: fav.createdAt,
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
        if (favorites.has(key)) {
          const err = new Error("Unique constraint failed") as Error & { code: string };
          err.code = "P2002";
          throw err;
        }
        const record: InMemoryFavorite = {
          id: `fav_${favSeq++}`,
          userId: data.userId,
          movieId: data.movieId,
          createdAt: new Date(Date.now() + favSeq * 10),
        };
        favorites.set(key, record);
        return { createdAt: record.createdAt };
      },
      async findUnique({ where }) {
        const key = `${where.userId_movieId.userId}:${where.userId_movieId.movieId}`;
        const existing = favorites.get(key);
        return existing ? { createdAt: existing.createdAt } : null;
      },
      async deleteMany({ where }) {
        const key = `${where.userId}:${where.movieId}`;
        const existed = favorites.delete(key);
        return { count: existed ? 1 : 0 };
      },
    },
  };

  return { db, movies, favorites, ensureMovie };
}

describe("favorites.validation", () => {
  it("accepts a valid positive integer tmdbId and ignores extraneous userId", () => {
    assert.deepEqual(validateAddFavoriteBody({ tmdbId: 27205 }), { tmdbId: 27205 });
    assert.deepEqual(validateAddFavoriteBody({ tmdbId: 550, userId: "attacker" }), { tmdbId: 550 });
  });

  it("rejects missing, non-object, zero, negative, decimal, and string tmdbId values", () => {
    const invalidPayloads: unknown[] = [
      null,
      "string",
      [],
      {},
      { tmdbId: 0 },
      { tmdbId: -10 },
      { tmdbId: 12.5 },
      { tmdbId: "27205" },
      { tmdbId: Number.NaN },
      { tmdbId: Number.POSITIVE_INFINITY },
    ];

    for (const payload of invalidPayloads) {
      assert.throws(() => validateAddFavoriteBody(payload), FavoriteValidationError);
    }
  });

  it("validates DELETE movieId route parameters strictly", () => {
    assert.equal(validateFavoriteMovieIdParam("27205"), 27205);

    for (const invalid of ["", "0", "-1", "1.5", "abc", "27205abc"]) {
      assert.throws(() => validateFavoriteMovieIdParam(invalid), FavoriteValidationError);
    }
  });
});

describe("favorites.service", () => {
  it("returns an empty list when the user has no favorites", async () => {
    const { db } = createInMemoryFavoritesDb();
    const result = await getUserFavorites("user_a", { db });

    assert.deepEqual(result, { favorites: [], total: 0 });
  });

  it("adds favorites, returns them newest first, isolates per user, and hides sensitive fields", async () => {
    const { db, ensureMovie } = createInMemoryFavoritesDb();
    const syncMovie = async (tmdbId: number) => ensureMovie(tmdbId, `Title ${tmdbId}`);

    const first = await addUserFavorite("user_a", 27205, { db, syncMovie });
    const second = await addUserFavorite("user_a", 550, { db, syncMovie });
    await addUserFavorite("user_b", 603, { db, syncMovie });

    assert.equal(first.alreadyFavorited, false);
    assert.equal(first.favorite.tmdbId, 27205);
    assert.equal(second.alreadyFavorited, false);

    const userAFavorites = await getUserFavorites("user_a", { db });
    assert.equal(userAFavorites.total, 2);
    assert.deepEqual(
      userAFavorites.favorites.map((m) => m.tmdbId),
      [550, 27205]
    );

    // Ensure no sensitive or internal database fields leak into the DTO
    const serialized = userAFavorites.favorites[0] as unknown as Record<string, unknown>;
    for (const forbidden of [
      "id",
      "userId",
      "movieId",
      "passwordHash",
      "access_token",
      "sessionToken",
    ]) {
      assert.equal(forbidden in serialized, false);
    }

    const userBFavorites = await getUserFavorites("user_b", { db });
    assert.equal(userBFavorites.total, 1);
    assert.equal(userBFavorites.favorites[0].tmdbId, 603);
  });

  it("handles repeated and concurrent duplicate POSTs idempotently without creating duplicates", async () => {
    const { db, favorites, ensureMovie } = createInMemoryFavoritesDb();
    const syncMovie = async (tmdbId: number) => ensureMovie(tmdbId, "Inception");

    const [r1, r2] = await Promise.all([
      addUserFavorite("user_a", 27205, { db, syncMovie }),
      addUserFavorite("user_a", 27205, { db, syncMovie }),
    ]);

    assert.equal(favorites.size, 1);
    assert.equal([r1.alreadyFavorited, r2.alreadyFavorited].sort().join(","), "false,true");

    const r3 = await addUserFavorite("user_a", 27205, { db, syncMovie });
    assert.equal(favorites.size, 1);
    assert.equal(r3.alreadyFavorited, true);
  });

  it("maps unknown TMDB movie (404) and TMDB outage (503) cleanly without creating favorites", async () => {
    const { db, favorites } = createInMemoryFavoritesDb();

    await assert.rejects(
      () =>
        addUserFavorite("user_a", 999999999, {
          db,
          syncMovie: async () => {
            throw new MovieSyncError("MOVIE_NOT_FOUND", "Not found", { status: 404 });
          },
        }),
      (err: unknown) =>
        err instanceof FavoriteServiceError && err.code === "MOVIE_NOT_FOUND" && err.status === 404
    );

    await assert.rejects(
      () =>
        addUserFavorite("user_a", 27205, {
          db,
          syncMovie: async () => {
            throw new MovieSyncError("TMDB_UNAVAILABLE", "Upstream error", { status: 502 });
          },
        }),
      (err: unknown) =>
        err instanceof FavoriteServiceError && err.code === "TMDB_UNAVAILABLE" && err.status === 503
    );

    assert.equal(favorites.size, 0);
  });

  it("removes only the authenticated user's favorite while preserving the Movie and other users' favorites", async () => {
    const { db, movies, ensureMovie } = createInMemoryFavoritesDb();
    const syncMovie = async (tmdbId: number) => ensureMovie(tmdbId, "Inception");

    await addUserFavorite("user_a", 27205, { db, syncMovie });
    await addUserFavorite("user_b", 27205, { db, syncMovie });

    // User A removes their favorite
    const removed = await removeUserFavorite("user_a", 27205, { db });
    assert.deepEqual(removed, { tmdbId: 27205, removed: true });

    // Repeating DELETE is idempotent
    const removedAgain = await removeUserFavorite("user_a", 27205, { db });
    assert.deepEqual(removedAgain, { tmdbId: 27205, removed: false });

    // Movie record must remain in database
    assert.equal(movies.has(27205), true);

    // User B's favorite must remain untouched
    const userBFavorites = await getUserFavorites("user_b", { db });
    assert.equal(userBFavorites.total, 1);
    assert.equal(userBFavorites.favorites[0].tmdbId, 27205);

    // Deleting a movie not in local DB is idempotent
    const missing = await removeUserFavorite("user_a", 123456, { db });
    assert.deepEqual(missing, { tmdbId: 123456, removed: false });
  });
});
