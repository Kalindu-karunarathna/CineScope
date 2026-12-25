import type {
  AddFavoriteDto,
  FavoriteMovieDto,
  RemoveFavoriteDto,
  UserFavoritesDto,
} from "@/services/favorites/favorites.validation";
import type { Movie } from "@/services/tmdb/types";

export type { AddFavoriteDto, FavoriteMovieDto, RemoveFavoriteDto, UserFavoritesDto };

export type FavoritesApiErrorCode =
  | "UNAUTHORIZED"
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "SERVICE_UNAVAILABLE"
  | "SERVER_ERROR"
  | "NETWORK_ERROR"
  | "INVALID_RESPONSE";

export class FavoritesApiError extends Error {
  readonly status: number;
  readonly code: FavoritesApiErrorCode;

  constructor(code: FavoritesApiErrorCode, message: string, status: number) {
    super(message);
    this.name = "FavoritesApiError";
    this.code = code;
    this.status = status;
  }
}

interface ApiEnvelope<T> {
  success?: unknown;
  data?: T;
  error?: unknown;
}

async function parseJsonSafely<T>(response: Response): Promise<ApiEnvelope<T> | null> {
  try {
    const parsed: unknown = await response.json();
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as ApiEnvelope<T>;
  } catch {
    return null;
  }
}

function getSafeErrorMessage(payload: ApiEnvelope<unknown> | null): string | null {
  return typeof payload?.error === "string" && payload.error.trim().length > 0
    ? payload.error.trim()
    : null;
}

function toHttpError(response: Response, payload: ApiEnvelope<unknown> | null): FavoritesApiError {
  const apiMessage = getSafeErrorMessage(payload);

  if (response.status === 401) {
    return new FavoritesApiError("UNAUTHORIZED", "Please sign in to manage your favorites.", 401);
  }

  if (response.status === 400) {
    return new FavoritesApiError(
      "BAD_REQUEST",
      apiMessage ?? "The request could not be processed.",
      400
    );
  }

  if (response.status === 404) {
    return new FavoritesApiError(
      "NOT_FOUND",
      apiMessage ?? "The requested movie could not be found.",
      404
    );
  }

  if (response.status === 503) {
    return new FavoritesApiError(
      "SERVICE_UNAVAILABLE",
      apiMessage ?? "Movie service is temporarily unavailable. Please try again.",
      503
    );
  }

  return new FavoritesApiError(
    "SERVER_ERROR",
    "Something went wrong while updating favorites. Please try again.",
    response.status
  );
}

async function requestFavoritesApi<T>(
  input: string,
  init: RequestInit,
  validateData: (data: unknown) => data is T
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(input, {
      ...init,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...init.headers,
      },
    });
  } catch {
    throw new FavoritesApiError(
      "NETWORK_ERROR",
      "Unable to reach the server. Please check your connection and try again.",
      0
    );
  }

  const payload = await parseJsonSafely<T>(response);

  if (!response.ok) {
    throw toHttpError(response, payload);
  }

  if (!payload || payload.success !== true || !validateData(payload.data)) {
    throw new FavoritesApiError(
      "INVALID_RESPONSE",
      "Received an unexpected response from the server.",
      response.status
    );
  }

  return payload.data;
}

function isUserFavoritesDto(data: unknown): data is UserFavoritesDto {
  if (data === null || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  return Array.isArray(record.favorites) && typeof record.total === "number";
}

function isAddFavoriteDto(data: unknown): data is AddFavoriteDto {
  if (data === null || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  const favorite = record.favorite as Record<string, unknown> | null | undefined;
  return (
    favorite !== null &&
    favorite !== undefined &&
    typeof favorite === "object" &&
    typeof favorite.tmdbId === "number" &&
    typeof favorite.title === "string" &&
    typeof record.alreadyFavorited === "boolean"
  );
}

function isRemoveFavoriteDto(data: unknown): data is RemoveFavoriteDto {
  if (data === null || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  return typeof record.tmdbId === "number" && typeof record.removed === "boolean";
}

/**
 * Retrieves the authenticated user's database-backed favorites from GET /api/favorites.
 */
export async function getFavorites(): Promise<UserFavoritesDto> {
  return requestFavoritesApi<UserFavoritesDto>(
    "/api/favorites",
    { method: "GET" },
    isUserFavoritesDto
  );
}

/**
 * Adds a movie (by TMDB ID) to the authenticated user's favorites via POST /api/favorites.
 */
export async function addFavorite(tmdbId: number): Promise<AddFavoriteDto> {
  return requestFavoritesApi<AddFavoriteDto>(
    "/api/favorites",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tmdbId }),
    },
    isAddFavoriteDto
  );
}

/**
 * Removes a movie (by TMDB ID) from the authenticated user's favorites via DELETE /api/favorites/[movieId].
 */
export async function removeFavorite(tmdbId: number): Promise<RemoveFavoriteDto> {
  return requestFavoritesApi<RemoveFavoriteDto>(
    `/api/favorites/${encodeURIComponent(String(tmdbId))}`,
    { method: "DELETE" },
    isRemoveFavoriteDto
  );
}

/**
 * Adapts a database-backed FavoriteMovieDto to the TMDB Movie shape expected by MovieCard.
 */
export function mapFavoriteMovieToTmdbMovie(favorite: FavoriteMovieDto): Movie {
  return {
    id: favorite.tmdbId,
    title: favorite.title,
    original_title: favorite.originalTitle ?? favorite.title,
    overview: favorite.overview ?? "",
    poster_path: favorite.posterPath,
    backdrop_path: favorite.backdropPath,
    release_date: favorite.releaseDate ?? "",
    vote_average: favorite.voteAverage ?? 0,
    vote_count: 0,
    popularity: favorite.popularity ?? 0,
    adult: false,
    original_language: "",
    genre_ids: favorite.genreIds,
  };
}
