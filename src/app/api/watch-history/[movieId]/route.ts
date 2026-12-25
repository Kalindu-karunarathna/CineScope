import { NextRequest, NextResponse } from "next/server";

import { requireApiAuth } from "@/lib/auth-helpers";
import {
  removeMovieFromWatchHistory,
  WatchHistoryServiceError,
} from "@/services/watch-history/watch-history.service";
import {
  validateWatchHistoryMovieIdParam,
  WatchHistoryValidationError,
} from "@/services/watch-history/watch-history.validation";

interface WatchHistoryRouteContext {
  params: Promise<{
    movieId: string;
  }>;
}

/**
 * DELETE /api/watch-history/[movieId]
 * Removes a movie (identified by TMDB ID) from the authenticated user's watch history.
 */
export async function DELETE(_request: NextRequest, { params }: WatchHistoryRouteContext) {
  const { session, error } = await requireApiAuth();
  if (error) {
    return error;
  }

  try {
    const { movieId } = await params;
    const tmdbId = validateWatchHistoryMovieIdParam(movieId);
    const data = await removeMovieFromWatchHistory(session.user.id, tmdbId);

    return NextResponse.json(
      {
        success: true,
        message: "Removed from watch history.",
        data,
      },
      { status: 200 }
    );
  } catch (err) {
    if (err instanceof WatchHistoryValidationError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 400 });
    }

    if (err instanceof WatchHistoryServiceError) {
      if (err.status >= 500) {
        console.error("[api/watch-history/[movieId]] DELETE failed", {
          code: err.code,
          status: err.status,
        });
      }
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }

    console.error("[api/watch-history/[movieId]] Unexpected error during DELETE");
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
