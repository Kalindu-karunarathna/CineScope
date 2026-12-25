import { MovieValidationError, parseTmdbMovieId } from "@/services/movies/movie.mapper";

export const MIN_RATING_SCORE = 1;
export const MAX_RATING_SCORE = 10;

export interface CommunityRatingDto {
  average: number | null;
  count: number;
}

export interface UserRatingDto {
  score: number;
  updatedAt: string;
}

export interface MovieRatingsDto {
  movieId: number;
  communityRating: CommunityRatingDto;
  userRating: UserRatingDto | null;
}

export class RatingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RatingValidationError";
  }
}

/**
 * Strictly validates a movie rating score as an integer between 1 and 10 inclusive.
 * Rejects strings, decimals, booleans, null, undefined, NaN, Infinity, and out-of-range values.
 */
export function validateRatingScore(score: unknown): number {
  if (
    typeof score !== "number" ||
    !Number.isInteger(score) ||
    score < MIN_RATING_SCORE ||
    score > MAX_RATING_SCORE
  ) {
    throw new RatingValidationError(
      `Rating score must be an integer between ${MIN_RATING_SCORE} and ${MAX_RATING_SCORE}.`
    );
  }

  return score;
}

/**
 * Validates the PUT /api/ratings/[movieId] request payload.
 * Ignores any extraneous client-supplied fields (such as userId).
 */
export function validateRatingBody(body: unknown): { score: number } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new RatingValidationError("Request body must be a JSON object.");
  }

  const record = body as Record<string, unknown>;

  if (!("score" in record)) {
    throw new RatingValidationError("Missing required field: score.");
  }

  return {
    score: validateRatingScore(record.score),
  };
}

/**
 * Validates the /api/ratings/[movieId] route parameter as a positive safe integer TMDB ID.
 */
export function validateRatingMovieIdParam(movieIdParam: string): number {
  try {
    return parseTmdbMovieId(movieIdParam);
  } catch (error) {
    if (error instanceof MovieValidationError) {
      throw new RatingValidationError("movieId must be a positive integer.");
    }
    throw error;
  }
}
