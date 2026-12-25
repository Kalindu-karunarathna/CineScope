import { NextRequest, NextResponse } from "next/server";

import { requireApiAuth } from "@/lib/auth-helpers";
import {
  getUserWatchHistory,
  markMovieAsWatched,
  WatchHistoryServiceError,
} from "@/services/watch-history/watch-history.service";
import {
  validateMarkWatchedBody,
  WatchHistoryValidationError,
} from "@/services/watch-history/watch-history.validation";

function toErrorResponse(error: unknown, operation: string): NextResponse {
  if (error instanceof WatchHistoryValidationError) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }

  if (error instanceof WatchHistoryServiceError) {
    if (error.status >= 500) {
      console.error(`[api/watch-history] ${operation} failed`, {
        code: error.code,
        status: error.status,
      });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }

  console.error(`[api/watch-history] Unexpected error during ${operation}`);
  return NextResponse.json(
    { success: false, error: "An unexpected error occurred." },
    { status: 500 }
  );
}

/**
 * GET /api/watch-history
 * Retrieves the authenticated user's watched movies, most recently watched first.
 */
export async function GET() {
  const { session, error } = await requireApiAuth();
  if (error) {
    return error;
  }

  try {
    const data = await getUserWatchHistory(session.user.id);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (err) {
    return toErrorResponse(err, "GET");
  }
}

/**
 * POST /api/watch-history
 * Synchronizes the TMDB movie and idempotently marks it as watched for the authenticated user.
 */
export async function POST(request: NextRequest) {
  const { session, error } = await requireApiAuth();
  if (error) {
    return error;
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
    const { movieId } = validateMarkWatchedBody(body);
    const data = await markMovieAsWatched(session.user.id, movieId);
    const status = data.alreadyWatched ? 200 : 201;

    return NextResponse.json(
      {
        success: true,
        message: data.alreadyWatched
          ? "Movie is already in your watch history."
          : "Movie marked as watched.",
        data,
      },
      { status }
    );
  } catch (err) {
    return toErrorResponse(err, "POST");
  }
}
