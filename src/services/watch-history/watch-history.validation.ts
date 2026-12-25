import { MovieValidationError, parseTmdbMovieId } from "@/services/movies/movie.mapper";

export interface WatchHistoryMovieDto {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string | null;
  genreIds: number[];
  voteAverage: number | null;
  popularity: number | null;
}

export interface WatchHistoryItemDto {
  movie: WatchHistoryMovieDto;
  watchedAt: string;
}

export interface UserWatchHistoryDto {
  items: WatchHistoryItemDto[];
  total: number;
}

export interface MarkWatchedDto {
  movieId: number;
  isWatched: true;
  watchedAt: string;
  alreadyWatched: boolean;
}

export interface RemoveWatchHistoryDto {
  movieId: number;
  isWatched: false;
  removed: boolean;
}

export class WatchHistoryValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WatchHistoryValidationError";
  }
}

/**
 * Validates the POST /api/watch-history request payload.
 * Requires `movieId` to be a strictly positive safe integer number (rejects strings,
 * decimals, zero, negative numbers, unsafe integers, and non-object payloads).
 */
export function validateMarkWatchedBody(body: unknown): { movieId: number } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new WatchHistoryValidationError("Request body must be a JSON object.");
  }

  const record = body as Record<string, unknown>;

  if (!("movieId" in record)) {
    throw new WatchHistoryValidationError("Missing required field: movieId.");
  }

  const { movieId } = record;

  if (typeof movieId !== "number" || !Number.isSafeInteger(movieId) || movieId <= 0) {
    throw new WatchHistoryValidationError("movieId must be a positive integer.");
  }

  return { movieId };
}

/**
 * Validates the DELETE /api/watch-history/[movieId] route parameter as a positive safe integer.
 */
export function validateWatchHistoryMovieIdParam(movieIdParam: string): number {
  try {
    return parseTmdbMovieId(movieIdParam);
  } catch (error) {
    if (error instanceof MovieValidationError) {
      throw new WatchHistoryValidationError("movieId must be a positive integer.");
    }
    throw error;
  }
}
