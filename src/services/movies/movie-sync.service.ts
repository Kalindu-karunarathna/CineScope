import type { Movie as PrismaMovie, Prisma } from "@/generated/prisma/client";
import { fetchMovieDetailsServer, TmdbApiError } from "@/services/tmdb/tmdb-server";
import type { MovieDetails } from "@/services/tmdb/types";
import {
  mapTmdbMovieToPrismaUpsertData,
  MovieValidationError,
  parseTmdbMovieId,
} from "./movie.mapper";

async function getDefaultDb(): Promise<MovieSyncDatabase> {
  const { prisma } = await import("@/lib/prisma");
  return prisma;
}

export type MovieSyncErrorCode =
  | "INVALID_TMDB_ID"
  | "MOVIE_NOT_FOUND"
  | "TMDB_RATE_LIMITED"
  | "TMDB_TIMEOUT"
  | "TMDB_UNAVAILABLE"
  | "INVALID_TMDB_RESPONSE"
  | "DATABASE_ERROR";

export class MovieSyncError extends Error {
  readonly code: MovieSyncErrorCode;
  readonly status?: number;

  constructor(
    code: MovieSyncErrorCode,
    message: string,
    options?: { status?: number; cause?: unknown }
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "MovieSyncError";
    this.code = code;
    this.status = options?.status;
  }
}

export interface MovieSyncDatabase {
  movie: {
    upsert: (args: {
      where: Prisma.MovieWhereUniqueInput;
      create: Prisma.MovieCreateInput;
      update: Prisma.MovieUpdateInput;
    }) => Promise<PrismaMovie>;
  };
}

export interface SyncMovieDependencies {
  fetchMovieDetails?: (movieId: number) => Promise<MovieDetails>;
  db?: MovieSyncDatabase;
}

function assertServerOnly(): void {
  if (typeof window !== "undefined") {
    throw new Error("[movie-sync] Movie synchronization can only run on the server.");
  }
}

function toTmdbSyncError(error: unknown): MovieSyncError {
  if (error instanceof MovieSyncError) {
    return error;
  }

  if (error instanceof TmdbApiError) {
    switch (error.code) {
      case "NOT_FOUND":
        return new MovieSyncError("MOVIE_NOT_FOUND", "Movie was not found on TMDB.", {
          status: 404,
          cause: error,
        });
      case "RATE_LIMITED":
        return new MovieSyncError("TMDB_RATE_LIMITED", "TMDB API rate limit exceeded.", {
          status: 429,
          cause: error,
        });
      case "TIMEOUT":
        return new MovieSyncError("TMDB_TIMEOUT", "TMDB API request timed out.", {
          status: 504,
          cause: error,
        });
      case "INVALID_RESPONSE":
        return new MovieSyncError("INVALID_TMDB_RESPONSE", "TMDB API returned malformed data.", {
          status: 502,
          cause: error,
        });
      default:
        return new MovieSyncError("TMDB_UNAVAILABLE", "TMDB API is currently unavailable.", {
          status: error.status ?? 502,
          cause: error,
        });
    }
  }

  return new MovieSyncError("TMDB_UNAVAILABLE", "Failed to fetch movie details from TMDB.", {
    status: 502,
    cause: error,
  });
}

/**
 * Persists an already-fetched TMDB movie details payload into Neon PostgreSQL
 * using an atomic, idempotent Prisma `upsert()` keyed by `tmdbId`.
 */
export async function syncMovieRecord(
  tmdbMovie: unknown,
  db?: MovieSyncDatabase
): Promise<PrismaMovie> {
  assertServerOnly();

  let mapped: ReturnType<typeof mapTmdbMovieToPrismaUpsertData>;
  try {
    mapped = mapTmdbMovieToPrismaUpsertData(tmdbMovie);
  } catch (error) {
    if (error instanceof MovieValidationError) {
      throw new MovieSyncError("INVALID_TMDB_RESPONSE", error.message, {
        status: 502,
        cause: error,
      });
    }
    throw error;
  }

  const database = db ?? (await getDefaultDb());

  try {
    return await database.movie.upsert({
      where: { tmdbId: mapped.tmdbId },
      create: mapped.create,
      update: mapped.update,
    });
  } catch (error) {
    throw new MovieSyncError("DATABASE_ERROR", "Failed to persist movie metadata.", {
      status: 503,
      cause: error,
    });
  }
}

/**
 * Reusable server-side Movie Data Synchronization service.
 *
 * 1. Validates the TMDB movie ID.
 * 2. Fetches latest movie details via the existing TMDB server client.
 * 3. Validates and normalizes the payload.
 * 4. Atomically upserts the movie into Neon PostgreSQL by unique `tmdbId`.
 * 5. Returns the persisted Prisma `Movie` record.
 */
export async function syncMovieFromTMDB(
  tmdbId: number | string,
  deps?: SyncMovieDependencies
): Promise<PrismaMovie> {
  assertServerOnly();

  let validatedId: number;
  try {
    validatedId = parseTmdbMovieId(tmdbId);
  } catch (error) {
    throw new MovieSyncError(
      "INVALID_TMDB_ID",
      error instanceof Error ? error.message : "Invalid TMDB movie ID.",
      { status: 400, cause: error }
    );
  }

  const fetchMovieDetails = deps?.fetchMovieDetails ?? fetchMovieDetailsServer;
  const db = deps?.db;

  let tmdbMovie: MovieDetails;
  try {
    tmdbMovie = await fetchMovieDetails(validatedId);
  } catch (error) {
    throw toTmdbSyncError(error);
  }

  if (tmdbMovie && typeof tmdbMovie === "object" && tmdbMovie.id !== validatedId) {
    throw new MovieSyncError(
      "INVALID_TMDB_RESPONSE",
      "TMDB movie response ID does not match the requested TMDB ID.",
      { status: 502 }
    );
  }

  return syncMovieRecord(tmdbMovie, db);
}
