import type {
  CommunityRatingDto,
  MovieRatingsDto,
  UserRatingDto,
} from "@/services/ratings/ratings.validation";

export type { CommunityRatingDto, MovieRatingsDto, UserRatingDto };

export type RatingsApiErrorCode =
  | "UNAUTHORIZED"
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "SERVICE_UNAVAILABLE"
  | "SERVER_ERROR"
  | "NETWORK_ERROR"
  | "INVALID_RESPONSE";

export class RatingsApiError extends Error {
  readonly status: number;
  readonly code: RatingsApiErrorCode;

  constructor(code: RatingsApiErrorCode, message: string, status: number) {
    super(message);
    this.name = "RatingsApiError";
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

function toHttpError(response: Response, payload: ApiEnvelope<unknown> | null): RatingsApiError {
  const apiMessage = getSafeErrorMessage(payload);

  if (response.status === 401) {
    return new RatingsApiError("UNAUTHORIZED", "Please sign in to rate movies.", 401);
  }

  if (response.status === 400) {
    return new RatingsApiError("BAD_REQUEST", apiMessage ?? "The rating request is invalid.", 400);
  }

  if (response.status === 404) {
    return new RatingsApiError(
      "NOT_FOUND",
      apiMessage ?? "The requested movie could not be found.",
      404
    );
  }

  if (response.status === 503) {
    return new RatingsApiError(
      "SERVICE_UNAVAILABLE",
      apiMessage ?? "Movie service is temporarily unavailable. Please try again.",
      503
    );
  }

  return new RatingsApiError(
    "SERVER_ERROR",
    "Something went wrong while saving your rating. Please try again.",
    response.status
  );
}

function isCommunityRatingDto(value: unknown): value is CommunityRatingDto {
  if (value === null || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const validAvg = record.average === null || typeof record.average === "number";
  return validAvg && typeof record.count === "number";
}

function isUserRatingDto(value: unknown): value is UserRatingDto {
  if (value === null || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.score === "number" && typeof record.updatedAt === "string";
}

function isMovieRatingsDto(data: unknown): data is MovieRatingsDto {
  if (data === null || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  const validUserRating = record.userRating === null || isUserRatingDto(record.userRating);
  return (
    typeof record.movieId === "number" &&
    isCommunityRatingDto(record.communityRating) &&
    validUserRating
  );
}

async function requestRatingsApi(input: string, init: RequestInit): Promise<MovieRatingsDto> {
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
    throw new RatingsApiError(
      "NETWORK_ERROR",
      "Unable to reach the server. Please check your connection and try again.",
      0
    );
  }

  const payload = await parseJsonSafely<MovieRatingsDto>(response);

  if (!response.ok) {
    throw toHttpError(response, payload);
  }

  if (!payload || payload.success !== true || !isMovieRatingsDto(payload.data)) {
    throw new RatingsApiError(
      "INVALID_RESPONSE",
      "Received an unexpected response from the server.",
      response.status
    );
  }

  return payload.data;
}

/**
 * Retrieves CineScope community rating statistics and the authenticated user's
 * rating (if signed in) from GET /api/ratings/[movieId].
 */
export async function getMovieRatings(movieId: number): Promise<MovieRatingsDto> {
  return requestRatingsApi(`/api/ratings/${encodeURIComponent(String(movieId))}`, {
    method: "GET",
  });
}

/**
 * Creates or updates the authenticated user's rating (1–10 integer) via PUT /api/ratings/[movieId].
 */
export async function submitMovieRating(movieId: number, score: number): Promise<MovieRatingsDto> {
  return requestRatingsApi(`/api/ratings/${encodeURIComponent(String(movieId))}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ score }),
  });
}

/**
 * Removes the authenticated user's rating via DELETE /api/ratings/[movieId].
 */
export async function removeMovieRating(movieId: number): Promise<MovieRatingsDto> {
  return requestRatingsApi(`/api/ratings/${encodeURIComponent(String(movieId))}`, {
    method: "DELETE",
  });
}
