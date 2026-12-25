import type { Movie as PrismaMovie } from "@/generated/prisma/client";
import { MovieSyncError, syncMovieFromTMDB } from "@/services/movies/movie-sync.service";
import type { CommunityRatingDto, MovieRatingsDto } from "./ratings.validation";

export type RatingServiceErrorCode =
  "INVALID_INPUT" | "MOVIE_NOT_FOUND" | "TMDB_UNAVAILABLE" | "DATABASE_ERROR";

export class RatingServiceError extends Error {
  readonly code: RatingServiceErrorCode;
  readonly status: number;

  constructor(
    code: RatingServiceErrorCode,
    message: string,
    options: { status: number; cause?: unknown }
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "RatingServiceError";
    this.code = code;
    this.status = options.status;
  }
}

export interface RatingsDatabase {
  movie: {
    findUnique: (args: {
      where: { tmdbId: number };
      select: { id: true };
    }) => Promise<{ id: string } | null>;
  };
  rating: {
    aggregate: (args: {
      where: { movieId: string };
      _avg: { score: true };
      _count: { _all: true };
    }) => Promise<{
      _avg: { score: number | null };
      _count: { _all: number };
    }>;
    findUnique: (args: {
      where: { userId_movieId: { userId: string; movieId: string } };
      select: { score: true; updatedAt: true };
    }) => Promise<{ score: number; updatedAt: Date } | null>;
    upsert: (args: {
      where: { userId_movieId: { userId: string; movieId: string } };
      create: { userId: string; movieId: string; score: number };
      update: { score: number };
      select: { score: true; updatedAt: true };
    }) => Promise<{ score: number; updatedAt: Date }>;
    deleteMany: (args: {
      where: { userId: string; movieId: string };
    }) => Promise<{ count: number }>;
  };
}

export interface RatingsServiceDependencies {
  db?: RatingsDatabase;
  syncMovie?: (tmdbId: number) => Promise<Pick<PrismaMovie, "id" | "tmdbId" | "title">>;
}

function assertServerOnly(): void {
  if (typeof window !== "undefined") {
    throw new Error("[ratings-service] Ratings service can only execute on the server.");
  }
}

async function getDefaultDb(): Promise<RatingsDatabase> {
  const { prisma } = await import("@/lib/prisma");
  return prisma as unknown as RatingsDatabase;
}

function mapMovieSyncError(error: unknown): RatingServiceError {
  if (error instanceof RatingServiceError) {
    return error;
  }

  if (error instanceof MovieSyncError) {
    switch (error.code) {
      case "INVALID_TMDB_ID":
        return new RatingServiceError("INVALID_INPUT", "movieId must be a positive integer.", {
          status: 400,
          cause: error,
        });
      case "MOVIE_NOT_FOUND":
        return new RatingServiceError("MOVIE_NOT_FOUND", "Movie not found on TMDB.", {
          status: 404,
          cause: error,
        });
      case "TMDB_RATE_LIMITED":
      case "TMDB_TIMEOUT":
      case "TMDB_UNAVAILABLE":
      case "INVALID_TMDB_RESPONSE":
        return new RatingServiceError(
          "TMDB_UNAVAILABLE",
          "Movie service is temporarily unavailable. Please try again later.",
          { status: 503, cause: error }
        );
      case "DATABASE_ERROR":
        return new RatingServiceError("DATABASE_ERROR", "Unable to save rating right now.", {
          status: 500,
          cause: error,
        });
    }
  }

  return new RatingServiceError("DATABASE_ERROR", "Unable to save rating right now.", {
    status: 500,
    cause: error,
  });
}

async function getCommunityRating(
  db: RatingsDatabase,
  internalMovieId: string
): Promise<CommunityRatingDto> {
  const aggregate = await db.rating.aggregate({
    where: { movieId: internalMovieId },
    _avg: { score: true },
    _count: { _all: true },
  });

  const count = aggregate._count._all;
  const rawAvg = aggregate._avg.score;
  const average = count > 0 && typeof rawAvg === "number" ? Math.round(rawAvg * 10) / 10 : null;

  return { average, count };
}

/**
 * Retrieves CineScope community rating statistics and, when `userId` is provided,
 * the authenticated user's own rating for the specified TMDB movie ID.
 */
export async function getMovieRatings(
  tmdbId: number,
  userId: string | null,
  deps?: Pick<RatingsServiceDependencies, "db">
): Promise<MovieRatingsDto> {
  assertServerOnly();
  const db = deps?.db ?? (await getDefaultDb());

  try {
    const movie = await db.movie.findUnique({
      where: { tmdbId },
      select: { id: true },
    });

    if (!movie) {
      return {
        movieId: tmdbId,
        communityRating: { average: null, count: 0 },
        userRating: null,
      };
    }

    const [communityRating, existingUserRating] = await Promise.all([
      getCommunityRating(db, movie.id),
      userId
        ? db.rating.findUnique({
            where: { userId_movieId: { userId, movieId: movie.id } },
            select: { score: true, updatedAt: true },
          })
        : Promise.resolve(null),
    ]);

    return {
      movieId: tmdbId,
      communityRating,
      userRating: existingUserRating
        ? {
            score: existingUserRating.score,
            updatedAt: existingUserRating.updatedAt.toISOString(),
          }
        : null,
    };
  } catch (error) {
    throw new RatingServiceError("DATABASE_ERROR", "Unable to retrieve ratings right now.", {
      status: 500,
      cause: error,
    });
  }
}

/**
 * Synchronizes the TMDB movie into PostgreSQL via Step 5.1's `syncMovieFromTMDB`,
 * atomically creates or updates the authenticated user's rating, and returns
 * the saved rating alongside refreshed CineScope community statistics.
 */
export async function upsertUserRating(
  userId: string,
  tmdbId: number,
  score: number,
  deps?: RatingsServiceDependencies
): Promise<MovieRatingsDto> {
  assertServerOnly();
  const db = deps?.db ?? (await getDefaultDb());
  const syncMovie = deps?.syncMovie ?? syncMovieFromTMDB;

  let movie: Pick<PrismaMovie, "id" | "tmdbId" | "title">;
  try {
    movie = await syncMovie(tmdbId);
  } catch (error) {
    throw mapMovieSyncError(error);
  }

  try {
    const saved = await db.rating.upsert({
      where: {
        userId_movieId: {
          userId,
          movieId: movie.id,
        },
      },
      create: {
        userId,
        movieId: movie.id,
        score,
      },
      update: {
        score,
      },
      select: {
        score: true,
        updatedAt: true,
      },
    });

    const communityRating = await getCommunityRating(db, movie.id);

    return {
      movieId: movie.tmdbId,
      userRating: {
        score: saved.score,
        updatedAt: saved.updatedAt.toISOString(),
      },
      communityRating,
    };
  } catch (error) {
    throw new RatingServiceError("DATABASE_ERROR", "Unable to save rating right now.", {
      status: 500,
      cause: error,
    });
  }
}

/**
 * Idempotently removes only the authenticated user's rating for the TMDB movie ID
 * and returns refreshed community statistics without affecting the Movie or other users.
 */
export async function removeUserRating(
  userId: string,
  tmdbId: number,
  deps?: Pick<RatingsServiceDependencies, "db">
): Promise<MovieRatingsDto & { removed: boolean }> {
  assertServerOnly();
  const db = deps?.db ?? (await getDefaultDb());

  try {
    const movie = await db.movie.findUnique({
      where: { tmdbId },
      select: { id: true },
    });

    if (!movie) {
      return {
        movieId: tmdbId,
        userRating: null,
        communityRating: { average: null, count: 0 },
        removed: false,
      };
    }

    const result = await db.rating.deleteMany({
      where: {
        userId,
        movieId: movie.id,
      },
    });

    const communityRating = await getCommunityRating(db, movie.id);

    return {
      movieId: tmdbId,
      userRating: null,
      communityRating,
      removed: result.count > 0,
    };
  } catch (error) {
    throw new RatingServiceError("DATABASE_ERROR", "Unable to remove rating right now.", {
      status: 500,
      cause: error,
    });
  }
}
