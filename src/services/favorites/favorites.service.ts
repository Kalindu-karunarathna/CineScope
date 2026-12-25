import type { Movie as PrismaMovie } from "@/generated/prisma/client";
import { MovieSyncError, syncMovieFromTMDB } from "@/services/movies/movie-sync.service";
import type {
  AddFavoriteDto,
  FavoriteMovieDto,
  RemoveFavoriteDto,
  UserFavoritesDto,
} from "./favorites.validation";

export type FavoriteServiceErrorCode =
  "INVALID_INPUT" | "MOVIE_NOT_FOUND" | "TMDB_UNAVAILABLE" | "DATABASE_ERROR";

export class FavoriteServiceError extends Error {
  readonly code: FavoriteServiceErrorCode;
  readonly status: number;

  constructor(
    code: FavoriteServiceErrorCode,
    message: string,
    options: { status: number; cause?: unknown }
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "FavoriteServiceError";
    this.code = code;
    this.status = options.status;
  }
}

export interface SelectedFavoriteWithMovie {
  createdAt: Date;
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

export interface FavoritesDatabase {
  movie: {
    findUnique: (args: {
      where: { tmdbId: number };
      select: { id: true };
    }) => Promise<{ id: string } | null>;
  };
  favorite: {
    findMany: (args: {
      where: { userId: string };
      orderBy: Array<{ createdAt?: "desc" | "asc"; id?: "desc" | "asc" }>;
      select: {
        createdAt: true;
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
    }) => Promise<SelectedFavoriteWithMovie[]>;
    create: (args: {
      data: { userId: string; movieId: string };
      select: { createdAt: true };
    }) => Promise<{ createdAt: Date }>;
    findUnique: (args: {
      where: { userId_movieId: { userId: string; movieId: string } };
      select: { createdAt: true };
    }) => Promise<{ createdAt: Date } | null>;
    deleteMany: (args: {
      where: { userId: string; movieId: string };
    }) => Promise<{ count: number }>;
  };
}

export interface FavoritesServiceDependencies {
  db?: FavoritesDatabase;
  syncMovie?: (tmdbId: number) => Promise<Pick<PrismaMovie, "id" | "tmdbId" | "title">>;
}

function assertServerOnly(): void {
  if (typeof window !== "undefined") {
    throw new Error("[favorites-service] Favorites service can only execute on the server.");
  }
}

async function getDefaultDb(): Promise<FavoritesDatabase> {
  const { prisma } = await import("@/lib/prisma");
  return prisma as unknown as FavoritesDatabase;
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "P2002"
  );
}

function mapMovieSyncError(error: unknown): FavoriteServiceError {
  if (error instanceof FavoriteServiceError) {
    return error;
  }

  if (error instanceof MovieSyncError) {
    switch (error.code) {
      case "INVALID_TMDB_ID":
        return new FavoriteServiceError("INVALID_INPUT", "tmdbId must be a positive integer.", {
          status: 400,
          cause: error,
        });
      case "MOVIE_NOT_FOUND":
        return new FavoriteServiceError("MOVIE_NOT_FOUND", "Movie not found on TMDB.", {
          status: 404,
          cause: error,
        });
      case "TMDB_RATE_LIMITED":
      case "TMDB_TIMEOUT":
      case "TMDB_UNAVAILABLE":
      case "INVALID_TMDB_RESPONSE":
        return new FavoriteServiceError(
          "TMDB_UNAVAILABLE",
          "Movie service is temporarily unavailable. Please try again later.",
          { status: 503, cause: error }
        );
      case "DATABASE_ERROR":
        return new FavoriteServiceError("DATABASE_ERROR", "Unable to save favorite right now.", {
          status: 500,
          cause: error,
        });
    }
  }

  return new FavoriteServiceError("DATABASE_ERROR", "Unable to save favorite right now.", {
    status: 500,
    cause: error,
  });
}

function toFavoriteMovieDto(record: SelectedFavoriteWithMovie): FavoriteMovieDto {
  return {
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
    favoritedAt: record.createdAt.toISOString(),
  };
}

/**
 * Retrieves all favorites owned by `userId`, ordered newest first.
 */
export async function getUserFavorites(
  userId: string,
  deps?: Pick<FavoritesServiceDependencies, "db">
): Promise<UserFavoritesDto> {
  assertServerOnly();
  const db = deps?.db ?? (await getDefaultDb());

  try {
    const records = await db.favorite.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        createdAt: true,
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

    const favorites = records.map(toFavoriteMovieDto);

    return {
      favorites,
      total: favorites.length,
    };
  } catch (error) {
    throw new FavoriteServiceError("DATABASE_ERROR", "Unable to retrieve favorites right now.", {
      status: 500,
      cause: error,
    });
  }
}

/**
 * Synchronizes the TMDB movie into PostgreSQL via Step 5.1's `syncMovieFromTMDB`,
 * then idempotently adds it to `userId`'s favorites.
 */
export async function addUserFavorite(
  userId: string,
  tmdbId: number,
  deps?: FavoritesServiceDependencies
): Promise<AddFavoriteDto> {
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
    const created = await db.favorite.create({
      data: {
        userId,
        movieId: movie.id,
      },
      select: {
        createdAt: true,
      },
    });

    return {
      favorite: {
        tmdbId: movie.tmdbId,
        title: movie.title,
        favoritedAt: created.createdAt.toISOString(),
      },
      alreadyFavorited: false,
    };
  } catch (error) {
    if (isPrismaUniqueConstraintError(error)) {
      try {
        const existing = await db.favorite.findUnique({
          where: {
            userId_movieId: {
              userId,
              movieId: movie.id,
            },
          },
          select: {
            createdAt: true,
          },
        });

        return {
          favorite: {
            tmdbId: movie.tmdbId,
            title: movie.title,
            favoritedAt: (existing?.createdAt ?? new Date()).toISOString(),
          },
          alreadyFavorited: true,
        };
      } catch (lookupError) {
        throw new FavoriteServiceError("DATABASE_ERROR", "Unable to save favorite right now.", {
          status: 500,
          cause: lookupError,
        });
      }
    }

    throw new FavoriteServiceError("DATABASE_ERROR", "Unable to save favorite right now.", {
      status: 500,
      cause: error,
    });
  }
}

/**
 * Idempotently removes a favorite owned by `userId` for the given TMDB movie ID.
 * Never deletes the underlying Movie record or another user's favorites.
 */
export async function removeUserFavorite(
  userId: string,
  tmdbId: number,
  deps?: Pick<FavoritesServiceDependencies, "db">
): Promise<RemoveFavoriteDto> {
  assertServerOnly();
  const db = deps?.db ?? (await getDefaultDb());

  try {
    const movie = await db.movie.findUnique({
      where: { tmdbId },
      select: { id: true },
    });

    if (!movie) {
      return {
        tmdbId,
        removed: false,
      };
    }

    const result = await db.favorite.deleteMany({
      where: {
        userId,
        movieId: movie.id,
      },
    });

    return {
      tmdbId,
      removed: result.count > 0,
    };
  } catch (error) {
    throw new FavoriteServiceError("DATABASE_ERROR", "Unable to remove favorite right now.", {
      status: 500,
      cause: error,
    });
  }
}
