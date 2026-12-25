import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser, requireApiAuth } from "@/lib/auth-helpers";
import {
  getMovieRatings,
  RatingServiceError,
  removeUserRating,
  upsertUserRating,
} from "@/services/ratings/ratings.service";
import {
  RatingValidationError,
  validateRatingBody,
  validateRatingMovieIdParam,
} from "@/services/ratings/ratings.validation";

interface RatingRouteContext {
  params: Promise<{
    movieId: string;
  }>;
}

function toErrorResponse(error: unknown, operation: string): NextResponse {
  if (error instanceof RatingValidationError) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }

  if (error instanceof RatingServiceError) {
    if (error.status >= 500) {
      console.error(`[api/ratings/[movieId]] ${operation} failed`, {
        code: error.code,
        status: error.status,
      });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }

  console.error(`[api/ratings/[movieId]] Unexpected error during ${operation}`);
  return NextResponse.json(
    { success: false, error: "An unexpected error occurred." },
    { status: 500 }
  );
}

/**
 * GET /api/ratings/[movieId]
 * Returns public CineScope community rating statistics and, if authenticated,
 * the current user's own rating.
 */
export async function GET(_request: NextRequest, { params }: RatingRouteContext) {
  try {
    const { movieId } = await params;
    const tmdbId = validateRatingMovieIdParam(movieId);
    const currentUser = await getCurrentUser();

    const data = await getMovieRatings(tmdbId, currentUser?.id ?? null);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (err) {
    return toErrorResponse(err, "GET");
  }
}

/**
 * PUT /api/ratings/[movieId]
 * Creates or updates the authenticated user's rating (1–10 integer) for a movie.
 */
export async function PUT(request: NextRequest, { params }: RatingRouteContext) {
  const { session, error } = await requireApiAuth();
  if (error) {
    return error;
  }

  let tmdbId: number;
  try {
    const { movieId } = await params;
    tmdbId = validateRatingMovieIdParam(movieId);
  } catch (err) {
    return toErrorResponse(err, "PUT");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  try {
    const { score } = validateRatingBody(body);
    const data = await upsertUserRating(session.user.id, tmdbId, score);

    return NextResponse.json(
      {
        success: true,
        message: "Rating saved successfully.",
        data,
      },
      { status: 200 }
    );
  } catch (err) {
    return toErrorResponse(err, "PUT");
  }
}

/**
 * DELETE /api/ratings/[movieId]
 * Removes only the authenticated user's rating for the movie and returns refreshed stats.
 */
export async function DELETE(_request: NextRequest, { params }: RatingRouteContext) {
  const { session, error } = await requireApiAuth();
  if (error) {
    return error;
  }

  try {
    const { movieId } = await params;
    const tmdbId = validateRatingMovieIdParam(movieId);
    const {
      movieId: resolvedId,
      userRating,
      communityRating,
    } = await removeUserRating(session.user.id, tmdbId);

    return NextResponse.json(
      {
        success: true,
        message: "Rating removed successfully.",
        data: {
          movieId: resolvedId,
          userRating,
          communityRating,
        },
      },
      { status: 200 }
    );
  } catch (err) {
    return toErrorResponse(err, "DELETE");
  }
}
