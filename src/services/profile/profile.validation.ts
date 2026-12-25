import type { UserRole } from "@/generated/prisma/enums";

export const MIN_DISPLAY_NAME_LENGTH = 1;
export const MAX_DISPLAY_NAME_LENGTH = 80;

const ALLOWED_UPDATE_FIELDS = new Set(["name"]);
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;

export interface UserProfileDto {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role: UserRole;
  createdAt: string;
  providers: string[];
}

export interface RatedMoviePreviewDto {
  movie: {
    tmdbId: number;
    title: string;
    posterPath: string | null;
    releaseDate: string | null;
    voteAverage: number | null;
  };
  score: number;
  updatedAt: string;
}

export interface ProfileSummaryDto {
  favoritesCount: number;
  watchHistoryCount: number;
  ratingsCount: number;
  averageRating: number | null;
  recentRatings: RatedMoviePreviewDto[];
}

export class ProfileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfileValidationError";
  }
}

/**
 * Validates and normalizes an editable display name.
 * Trims surrounding whitespace and rejects empty, control-character, or overly long values.
 */
export function validateDisplayName(value: unknown): string {
  if (typeof value !== "string") {
    throw new ProfileValidationError("Display name must be a string.");
  }

  const trimmed = value.trim();

  if (trimmed.length < MIN_DISPLAY_NAME_LENGTH) {
    throw new ProfileValidationError("Display name cannot be empty.");
  }

  if (trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
    throw new ProfileValidationError(
      `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`
    );
  }

  if (CONTROL_CHAR_PATTERN.test(trimmed)) {
    throw new ProfileValidationError("Display name contains invalid characters.");
  }

  return trimmed;
}

/**
 * Validates the PATCH /api/me request payload.
 * Strictly rejects any unsupported properties (such as email, role, id, userId, passwordHash).
 */
export function validateUpdateProfileBody(body: unknown): { name: string } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new ProfileValidationError("Request body must be a JSON object.");
  }

  const record = body as Record<string, unknown>;
  const keys = Object.keys(record);

  const unsupportedKeys = keys.filter((key) => !ALLOWED_UPDATE_FIELDS.has(key));
  if (unsupportedKeys.length > 0) {
    throw new ProfileValidationError(
      `Unsupported field(s): ${unsupportedKeys.join(", ")}. Only display name can be updated.`
    );
  }

  if (!("name" in record)) {
    throw new ProfileValidationError("Missing required field: name.");
  }

  return {
    name: validateDisplayName(record.name),
  };
}
