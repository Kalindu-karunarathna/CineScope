import { MovieValidationError, parseTmdbMovieId } from "@/services/movies/movie.mapper";

export interface FavoriteMovieDto {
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
  favoritedAt: string;
}

export interface UserFavoritesDto {
  favorites: FavoriteMovieDto[];
  total: number;
}

export interface AddFavoriteDto {
  favorite: {
    tmdbId: number;
    title: string;
    favoritedAt: string;
  };
  alreadyFavorited: boolean;
}

export interface RemoveFavoriteDto {
  tmdbId: number;
  removed: boolean;
}

export class FavoriteValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FavoriteValidationError";
  }
}

/**
 * Validates the POST /api/favorites request payload.
 * Requires `tmdbId` to be a strictly positive safe integer number (rejects strings,
 * decimals, zero, negative numbers, and non-object payloads).
 */
export function validateAddFavoriteBody(body: unknown): { tmdbId: number } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new FavoriteValidationError("Request body must be a JSON object.");
  }

  const record = body as Record<string, unknown>;

  if (!("tmdbId" in record)) {
    throw new FavoriteValidationError("Missing required field: tmdbId.");
  }

  const { tmdbId } = record;

  if (typeof tmdbId !== "number" || !Number.isSafeInteger(tmdbId) || tmdbId <= 0) {
    throw new FavoriteValidationError("tmdbId must be a positive integer.");
  }

  return { tmdbId };
}

/**
 * Validates the DELETE /api/favorites/[movieId] route parameter as a positive safe integer.
 */
export function validateFavoriteMovieIdParam(movieIdParam: string): number {
  try {
    return parseTmdbMovieId(movieIdParam);
  } catch (error) {
    if (error instanceof MovieValidationError) {
      throw new FavoriteValidationError("movieId must be a positive integer.");
    }
    throw error;
  }
}
