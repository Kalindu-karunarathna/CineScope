import type {
  ProfileSummaryDto,
  RatedMoviePreviewDto,
  UserProfileDto,
} from "@/services/profile/profile.validation";

export type { ProfileSummaryDto, RatedMoviePreviewDto, UserProfileDto };

export type ProfileApiErrorCode =
  | "UNAUTHORIZED"
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "SERVER_ERROR"
  | "NETWORK_ERROR"
  | "INVALID_RESPONSE";

export class ProfileApiError extends Error {
  readonly status: number;
  readonly code: ProfileApiErrorCode;

  constructor(code: ProfileApiErrorCode, message: string, status: number) {
    super(message);
    this.name = "ProfileApiError";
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

function toHttpError(response: Response, payload: ApiEnvelope<unknown> | null): ProfileApiError {
  const apiMessage = getSafeErrorMessage(payload);

  if (response.status === 401) {
    return new ProfileApiError("UNAUTHORIZED", "Please sign in to view your profile.", 401);
  }

  if (response.status === 400) {
    return new ProfileApiError(
      "BAD_REQUEST",
      apiMessage ?? "Please check your input and try again.",
      400
    );
  }

  if (response.status === 404) {
    return new ProfileApiError("NOT_FOUND", apiMessage ?? "Account not found.", 404);
  }

  return new ProfileApiError(
    "SERVER_ERROR",
    "Something went wrong while loading your profile. Please try again.",
    response.status
  );
}

async function requestProfileApi<T>(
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
    throw new ProfileApiError(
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
    throw new ProfileApiError(
      "INVALID_RESPONSE",
      "Received an unexpected response from the server.",
      response.status
    );
  }

  return payload.data;
}

function isUserProfileEnvelope(data: unknown): data is { user: UserProfileDto } {
  if (data === null || typeof data !== "object") return false;
  const user = (data as Record<string, unknown>).user as Record<string, unknown> | null | undefined;
  return (
    user !== null &&
    user !== undefined &&
    typeof user === "object" &&
    typeof user.id === "string" &&
    typeof user.createdAt === "string" &&
    Array.isArray(user.providers)
  );
}

function isProfileSummaryDto(data: unknown): data is ProfileSummaryDto {
  if (data === null || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  const validAvg = record.averageRating === null || typeof record.averageRating === "number";
  return (
    typeof record.favoritesCount === "number" &&
    typeof record.watchHistoryCount === "number" &&
    typeof record.ratingsCount === "number" &&
    validAvg &&
    Array.isArray(record.recentRatings)
  );
}

/**
 * Retrieves the authenticated user's safe profile from GET /api/me.
 */
export async function getProfile(): Promise<UserProfileDto> {
  const result = await requestProfileApi<{ user: UserProfileDto }>(
    "/api/me",
    { method: "GET" },
    isUserProfileEnvelope
  );
  return result.user;
}

/**
 * Updates the authenticated user's display name via PATCH /api/me.
 */
export async function updateProfile(name: string): Promise<UserProfileDto> {
  const result = await requestProfileApi<{ user: UserProfileDto }>(
    "/api/me",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    },
    isUserProfileEnvelope
  );
  return result.user;
}

/**
 * Retrieves the authenticated user's activity counts, personal average rating,
 * and recent personal ratings from GET /api/me/summary.
 */
export async function getProfileSummary(): Promise<ProfileSummaryDto> {
  return requestProfileApi<ProfileSummaryDto>(
    "/api/me/summary",
    { method: "GET" },
    isProfileSummaryDto
  );
}
