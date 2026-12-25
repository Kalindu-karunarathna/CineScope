import type { Movie as PrismaMovie } from "@/generated/prisma/client";
import { MovieSyncError, syncMovieFromTMDB } from "@/services/movies/movie-sync.service";
import type {
  MarkWatchedDto,
  RemoveWatchHistoryDto,
  UserWatchHistoryDto,
  WatchHistoryItemDto,
} from "./watch-history.validation";

export type WatchHistoryServiceErrorCode =
  "INVALID_INPUT" | "MOVIE_NOT_FOUND" | "TMDB_UNAVAILABLE" | "DATABASE_ERROR";

export class WatchHistoryServiceError extends Error {
  readonly code: WatchHistoryServiceErrorCode;
  readonly status: number;

  constructor(
    code: WatchHistoryServiceErrorCode,
    message: string,
    options: { status: number; cause?: unknown }
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "WatchHistoryServiceError";
    this.code = code;
    this.status = options.status;
  }
}

export interface SelectedWatchHistoryWithMovie {
  watchedAt: Date;
  movie: {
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
  };
}

export interface WatchHistoryDatabase {
  movie: {
    findUnique: (args: {
      where: { tmdbId: number };
      select: { id: true };
    }) => Promise<{ id: string } | null>;
  };
  watchHistory: {
    findMany: (args: {
      where: { userId: string };
      orderBy: Array<{ watchedAt?: "desc" | "asc"; id?: "desc" | "asc" }>;
      select: {
        watchedAt: true;
        movie: {
          select: {
            tmdbId: true;
            title: true;
            originalTitle: true;
            overview: true;
            posterPath: true;
            backdropPath: true;
            releaseDate: true;
            genreIds: true;
            voteAverage: true;
            popularity: true;
          };
        };
      };
    }) => Promise<SelectedWatchHistoryWithMovie[]>;
    create: (args: {
      data: { userId: string; movieId: string };
      select: { watchedAt: true };
    }) => Promise<{ watchedAt: Date }>;
    findUnique: (args: {
      where: { userId_movieId: { userId: string; movieId: string } };
      select: { watchedAt: true };
    }) => Promise<{ watchedAt: Date } | null>;
    deleteMany: (args: {
      where: { userId: string; movieId: string };
    }) => Promise<{ count: number }>;
  };
}

export interface WatchHistoryServiceDependencies {
  db?: WatchHistoryDatabase;
  syncMovie?: (tmdbId: number) => Promise<Pick<PrismaMovie, "id" | "tmdbId" | "title">>;
}

function assertServerOnly(): void {
  if (typeof window !== "undefined") {
    throw new Error(
      "[watch-history-service] Watch History service can only execute on the server."
    );
  }
}

async function getDefaultDb(): Promise<WatchHistoryDatabase> {
  const { prisma } = await import("@/lib/prisma");
  return prisma as unknown as WatchHistoryDatabase;
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "P2002"
  );
}

function mapMovieSyncError(error: unknown): WatchHistoryServiceError {
  if (error instanceof WatchHistoryServiceError) {
    return error;
  }

  if (error instanceof MovieSyncError) {
    switch (error.code) {
      case "INVALID_TMDB_ID":
        return new WatchHistoryServiceError(
          "INVALID_INPUT",
          "movieId must be a positive integer.",
          {
            status: 400,
            cause: error,
          }
        );
      case "MOVIE_NOT_FOUND":
        return new WatchHistoryServiceError("MOVIE_NOT_FOUND", "Movie not found on TMDB.", {
          status: 404,
          cause: error,
        });
      case "TMDB_RATE_LIMITED":
      case "TMDB_TIMEOUT":
      case "TMDB_UNAVAILABLE":
      case "INVALID_TMDB_RESPONSE":
        return new WatchHistoryServiceError(
          "TMDB_UNAVAILABLE",
          "Movie service is temporarily unavailable. Please try again later.",
          { status: 503, cause: error }
        );
      case "DATABASE_ERROR":
        return new WatchHistoryServiceError(
          "DATABASE_ERROR",
          "Unable to update watch history right now.",
          { status: 500, cause: error }
        );
    }
  }

  return new WatchHistoryServiceError(
    "DATABASE_ERROR",
    "Unable to update watch history right now.",
    { status: 500, cause: error }
  );
}

function toWatchHistoryItemDto(record: SelectedWatchHistoryWithMovie): WatchHistoryItemDto {
  return {
    movie: {
      tmdbId: record.movie.tmdbId,
      title: record.movie.title,
      originalTitle: record.movie.originalTitle,
      overview: record.movie.overview,
      posterPath: record.movie.posterPath,
      backdropPath: record.movie.backdropPath,
      releaseDate: record.movie.releaseDate ? record.movie.releaseDate.toISOString() : null,
      genreIds: record.movie.genreIds,
      voteAverage: record.movie.voteAverage,
      popularity: record.movie.popularity,
    },
    watchedAt: record.watchedAt.toISOString(),
  };
}

/**
 * Retrieves all watched movies for `userId`, ordered most recently watched first.
 */
export async function getUserWatchHistory(
  userId: string,
  deps?: Pick<WatchHistoryServiceDependencies, "db">
): Promise<UserWatchHistoryDto> {
  assertServerOnly();
  const db = deps?.db ?? (await getDefaultDb());

  try {
    const records = await db.watchHistory.findMany({
      where: { userId },
      orderBy: [{ watchedAt: "desc" }, { id: "desc" }],
      select: {
        watchedAt: true,
        movie: {
          select: {
            tmdbId: true,
            title: true,
            originalTitle: true,
            overview: true,
            posterPath: true,
            backdropPath: true,
            releaseDate: true,
            genreIds: true,
            voteAverage: true,
            popularity: true,
          },
        },
      },
    });

    const items = records.map(toWatchHistoryItemDto);
    return {
      items,
      total: items.length,
    };
  } catch (error) {
    throw new WatchHistoryServiceError(
      "DATABASE_ERROR",
      "Unable to retrieve watch history right now.",
      { status: 500, cause: error }
    );
  }
}

/**
 * Synchronizes the TMDB movie via Step 5.1's `syncMovieFromTMDB` and idempotently
 * marks it as watched for `userId`. Repeated calls preserve the original `watchedAt`
 * timestamp and return `alreadyWatched: true` without creating duplicates.
 */
export async function markMovieAsWatched(
  userId: string,
  tmdbId: number,
  deps?: WatchHistoryServiceDependencies
): Promise<MarkWatchedDto> {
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
    const created = await db.watchHistory.create({
      data: {
        userId,
        movieId: movie.id,
      },
      select: {
        watchedAt: true,
      },
    });

    return {
      movieId: movie.tmdbId,
      isWatched: true,
      watchedAt: created.watchedAt.toISOString(),
      alreadyWatched: false,
    };
  } catch (error) {
    if (isPrismaUniqueConstraintError(error)) {
      try {
        const existing = await db.watchHistory.findUnique({
          where: {
            userId_movieId: {
              userId,
              movieId: movie.id,
            },
          },
          select: {
            watchedAt: true,
          },
        });

        return {
          movieId: movie.tmdbId,
          isWatched: true,
          watchedAt: (existing?.watchedAt ?? new Date()).toISOString(),
          alreadyWatched: true,
        };
      } catch (lookupError) {
        throw new WatchHistoryServiceError(
          "DATABASE_ERROR",
          "Unable to update watch history right now.",
          { status: 500, cause: lookupError }
        );
      }
    }

    throw new WatchHistoryServiceError(
      "DATABASE_ERROR",
      "Unable to update watch history right now.",
      { status: 500, cause: error }
    );
  }
}

/**
 * Idempotently removes only `userId`'s watch-history record for the given TMDB movie ID.
 * Never deletes the underlying Movie record, Favorites, Ratings, or other users' records.
 */
export async function removeMovieFromWatchHistory(
  userId: string,
  tmdbId: number,
  deps?: Pick<WatchHistoryServiceDependencies, "db">
): Promise<RemoveWatchHistoryDto> {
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
        isWatched: false,
        removed: false,
      };
    }

    const result = await db.watchHistory.deleteMany({
      where: {
        userId,
        movieId: movie.id,
      },
    });

    return {
      movieId: tmdbId,
      isWatched: false,
      removed: result.count > 0,
    };
  } catch (error) {
    throw new WatchHistoryServiceError(
      "DATABASE_ERROR",
      "Unable to remove movie from watch history right now.",
      { status: 500, cause: error }
    );
  }
}
