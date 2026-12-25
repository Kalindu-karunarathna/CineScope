import type { Movie } from "@/services/tmdb/types";
import type {
  MarkWatchedDto,
  RemoveWatchHistoryDto,
  UserWatchHistoryDto,
  WatchHistoryItemDto,
  WatchHistoryMovieDto,
} from "@/services/watch-history/watch-history.validation";

export type {
  MarkWatchedDto,
  RemoveWatchHistoryDto,
  UserWatchHistoryDto,
  WatchHistoryItemDto,
  WatchHistoryMovieDto,
};

export type WatchHistoryApiErrorCode =
  | "UNAUTHORIZED"
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "SERVICE_UNAVAILABLE"
  | "SERVER_ERROR"
  | "NETWORK_ERROR"
  | "INVALID_RESPONSE";

export class WatchHistoryApiError extends Error {
  readonly status: number;
  readonly code: WatchHistoryApiErrorCode;

  constructor(code: WatchHistoryApiErrorCode, message: string, status: number) {
    super(message);
    this.name = "WatchHistoryApiError";
    this.code = code;
    this.status = status;
  }
}

interface ApiEnvelope<T> {
  success?: unknown;
  message?: unknown;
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

function toHttpError(
  response: Response,
  payload: ApiEnvelope<unknown> | null
): WatchHistoryApiError {
  const apiMessage = getSafeErrorMessage(payload);

  if (response.status === 401) {
    return new WatchHistoryApiError(
      "UNAUTHORIZED",
      "Please sign in to manage your watch history.",
      401
    );
  }

  if (response.status === 400) {
    return new WatchHistoryApiError(
      "BAD_REQUEST",
      apiMessage ?? "The request could not be processed.",
      400
    );
  }

  if (response.status === 404) {
    return new WatchHistoryApiError(
      "NOT_FOUND",
      apiMessage ?? "The requested movie could not be found.",
      404
    );
  }

  if (response.status === 503) {
    return new WatchHistoryApiError(
      "SERVICE_UNAVAILABLE",
      apiMessage ?? "Movie service is temporarily unavailable. Please try again.",
      503
    );
  }

  return new WatchHistoryApiError(
    "SERVER_ERROR",
    "Something went wrong while updating watch history. Please try again.",
    response.status
  );
}

async function requestWatchHistoryApi<T>(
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
    throw new WatchHistoryApiError(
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
    throw new WatchHistoryApiError(
      "INVALID_RESPONSE",
      "Received an unexpected response from the server.",
      response.status
    );
  }

  return payload.data;
}

function isUserWatchHistoryDto(data: unknown): data is UserWatchHistoryDto {
  if (data === null || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  return Array.isArray(record.items) && typeof record.total === "number";
}

function isMarkWatchedDto(data: unknown): data is MarkWatchedDto {
  if (data === null || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  return (
    typeof record.movieId === "number" &&
    record.isWatched === true &&
    typeof record.watchedAt === "string" &&
    typeof record.alreadyWatched === "boolean"
  );
}

function isRemoveWatchHistoryDto(data: unknown): data is RemoveWatchHistoryDto {
  if (data === null || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  return (
    typeof record.movieId === "number" &&
    record.isWatched === false &&
    typeof record.removed === "boolean"
  );
}

/**
 * Retrieves the authenticated user's watched movies from GET /api/watch-history.
 */
export async function getWatchHistory(): Promise<UserWatchHistoryDto> {
  return requestWatchHistoryApi<UserWatchHistoryDto>(
    "/api/watch-history",
    { method: "GET" },
    isUserWatchHistoryDto
  );
}

/**
 * Marks a movie (by TMDB ID) as watched via POST /api/watch-history.
 */
export async function markMovieAsWatched(movieId: number): Promise<MarkWatchedDto> {
  return requestWatchHistoryApi<MarkWatchedDto>(
    "/api/watch-history",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ movieId }),
    },
    isMarkWatchedDto
  );
}

/**
 * Removes a movie (by TMDB ID) from watch history via DELETE /api/watch-history/[movieId].
 */
export async function removeMovieFromWatchHistory(movieId: number): Promise<RemoveWatchHistoryDto> {
  return requestWatchHistoryApi<RemoveWatchHistoryDto>(
    `/api/watch-history/${encodeURIComponent(String(movieId))}`,
    { method: "DELETE" },
    isRemoveWatchHistoryDto
  );
}

/**
 * Adapts a WatchHistoryMovieDto to the TMDB Movie shape expected by MovieCard.
 */
export function mapWatchHistoryMovieToTmdbMovie(movie: WatchHistoryMovieDto): Movie {
  return {
    id: movie.tmdbId,
    title: movie.title,
    original_title: movie.originalTitle ?? movie.title,
    overview: movie.overview ?? "",
    poster_path: movie.posterPath,
    backdrop_path: movie.backdropPath,
    release_date: movie.releaseDate ?? "",
    vote_average: movie.voteAverage ?? 0,
    vote_count: 0,
    popularity: movie.popularity ?? 0,
    adult: false,
    original_language: "",
    genre_ids: movie.genreIds,
  };
}
