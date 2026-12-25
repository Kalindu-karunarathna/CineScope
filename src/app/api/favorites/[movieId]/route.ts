import { NextRequest, NextResponse } from "next/server";

import { requireApiAuth } from "@/lib/auth-helpers";
import { FavoriteServiceError, removeUserFavorite } from "@/services/favorites/favorites.service";
import {
  FavoriteValidationError,
  validateFavoriteMovieIdParam,
} from "@/services/favorites/favorites.validation";

interface FavoriteRouteContext {
  params: Promise<{
    movieId: string;
  }>;
}

/**
 * DELETE /api/favorites/[movieId]
 * Removes a movie (identified by TMDB ID) from the authenticated user's favorites.
 */
export async function DELETE(_request: NextRequest, { params }: FavoriteRouteContext) {
  const { session, error } = await requireApiAuth();
  if (error) {
    return error;
  }

  try {
    const { movieId } = await params;
    const tmdbId = validateFavoriteMovieIdParam(movieId);
    const data = await removeUserFavorite(session.user.id, tmdbId);

    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (err) {
    if (err instanceof FavoriteValidationError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 400 });
    }

    if (err instanceof FavoriteServiceError) {
      if (err.status >= 500) {
        console.error("[api/favorites/[movieId]] DELETE failed", {
          code: err.code,
          status: err.status,
        });
      }
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }

    console.error("[api/favorites/[movieId]] Unexpected error during DELETE");
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
