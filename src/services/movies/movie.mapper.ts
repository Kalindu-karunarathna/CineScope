import type { Prisma } from "@/generated/prisma/client";
import type { MovieDetails } from "@/services/tmdb/types";

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const INVALID_STRING_SENTINELS = new Set(["undefined", "null"]);

export class MovieValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MovieValidationError";
  }
}

/**
 * Strictly validates and parses a TMDB movie identifier.
 * Accepts positive safe integers or digit-only strings representing positive integers.
 */
export function parseTmdbMovieId(value: number | string): number {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new MovieValidationError("TMDB movie ID must be a positive integer.");
    }
    return value;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new MovieValidationError("TMDB movie ID must be a positive integer.");
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new MovieValidationError("TMDB movie ID must be a positive integer.");
    }
    return parsed;
  }

  throw new MovieValidationError("TMDB movie ID must be a positive integer.");
}

/**
 * Normalizes optional string fields from TMDB, rejecting empty strings and
 * sentinel literals such as "undefined" or "null".
 */
export function normalizeOptionalString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed || INVALID_STRING_SENTINELS.has(trimmed.toLowerCase())) {
    return null;
  }

  return trimmed;
}

/**
 * Parses a TMDB release_date string (YYYY-MM-DD) into a UTC Date object.
 * Returns null for empty, missing, or calendar-invalid dates.
 */
export function parseReleaseDate(value: unknown): Date | null {
  const normalized = normalizeOptionalString(value);
  if (!normalized) {
    return null;
  }

  const match = ISO_DATE_PATTERN.exec(normalized);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

/**
 * Extracts deduplicated positive integer genre IDs from either `genres`
 * (returned by /movie/{id}) or `genre_ids` (returned by list endpoints).
 */
export function extractGenreIds(source: { genres?: unknown; genre_ids?: unknown }): number[] {
  const seen = new Set<number>();
  const result: number[] = [];

  const pushIfValid = (candidate: unknown) => {
    if (typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate > 0) {
      if (!seen.has(candidate)) {
        seen.add(candidate);
        result.push(candidate);
      }
    }
  };

  if (Array.isArray(source.genres)) {
    for (const genre of source.genres) {
      if (genre !== null && typeof genre === "object" && "id" in genre) {
        pushIfValid((genre as { id: unknown }).id);
      }
    }
  }

  if (result.length === 0 && Array.isArray(source.genre_ids)) {
    for (const id of source.genre_ids) {
      pushIfValid(id);
    }
  }

  return result;
}

function normalizeFiniteNonNegativeNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

interface NormalizedMovieFields {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: Date | null;
  originalLanguage: string | null;
  genreIds: number[];
  voteAverage: number | null;
  popularity: number | null;
}

function validateAndNormalizeTmdbMovie(input: unknown): NormalizedMovieFields {
  if (input === null || typeof input !== "object") {
    throw new MovieValidationError("TMDB movie response must be a valid object.");
  }

  const record = input as Partial<MovieDetails> & Record<string, unknown>;

  if (typeof record.id !== "number" || !Number.isSafeInteger(record.id) || record.id <= 0) {
    throw new MovieValidationError("TMDB movie response is missing a valid positive integer id.");
  }

  const title = normalizeOptionalString(record.title);
  if (!title) {
    throw new MovieValidationError("TMDB movie response is missing a valid title.");
  }

  return {
    tmdbId: record.id,
    title,
    originalTitle: normalizeOptionalString(record.original_title),
    overview: normalizeOptionalString(record.overview),
    posterPath: normalizeOptionalString(record.poster_path),
    backdropPath: normalizeOptionalString(record.backdrop_path),
    releaseDate: parseReleaseDate(record.release_date),
    originalLanguage: normalizeOptionalString(record.original_language),
    genreIds: extractGenreIds(record),
    voteAverage: normalizeFiniteNonNegativeNumber(record.vote_average),
    popularity: normalizeFiniteNonNegativeNumber(record.popularity),
  };
}

/**
 * Maps a TMDB movie details payload into Prisma's `MovieCreateInput` and
 * non-destructive `MovieUpdateInput` payloads.
 *
 * Update policy (single source of truth):
 * - Always updates `title` (validated non-empty).
 * - Only updates optional nullable fields when the incoming normalized value is non-null,
 *   preventing empty or malformed upstream responses from erasing valid stored metadata.
 * - Only updates `genreIds` when the incoming list is non-empty.
 */
export function mapTmdbMovieToPrismaUpsertData(input: unknown): {
  tmdbId: number;
  create: Prisma.MovieCreateInput;
  update: Prisma.MovieUpdateInput;
} {
  const normalized = validateAndNormalizeTmdbMovie(input);

  const create: Prisma.MovieCreateInput = {
    tmdbId: normalized.tmdbId,
    title: normalized.title,
    originalTitle: normalized.originalTitle,
    overview: normalized.overview,
    posterPath: normalized.posterPath,
    backdropPath: normalized.backdropPath,
    releaseDate: normalized.releaseDate,
    originalLanguage: normalized.originalLanguage,
    genreIds: normalized.genreIds,
    voteAverage: normalized.voteAverage,
    popularity: normalized.popularity,
  };

  const update: Prisma.MovieUpdateInput = {
    title: normalized.title,
    ...(normalized.originalTitle !== null && { originalTitle: normalized.originalTitle }),
    ...(normalized.overview !== null && { overview: normalized.overview }),
    ...(normalized.posterPath !== null && { posterPath: normalized.posterPath }),
    ...(normalized.backdropPath !== null && { backdropPath: normalized.backdropPath }),
    ...(normalized.releaseDate !== null && { releaseDate: normalized.releaseDate }),
    ...(normalized.originalLanguage !== null && { originalLanguage: normalized.originalLanguage }),
    ...(normalized.genreIds.length > 0 && { genreIds: normalized.genreIds }),
    ...(normalized.voteAverage !== null && { voteAverage: normalized.voteAverage }),
    ...(normalized.popularity !== null && { popularity: normalized.popularity }),
  };

  return {
    tmdbId: normalized.tmdbId,
    create,
    update,
  };
}
