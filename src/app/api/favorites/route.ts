import { NextRequest, NextResponse } from "next/server";

import { requireApiAuth } from "@/lib/auth-helpers";
import {
  addUserFavorite,
  FavoriteServiceError,
  getUserFavorites,
} from "@/services/favorites/favorites.service";
import {
  FavoriteValidationError,
  validateAddFavoriteBody,
} from "@/services/favorites/favorites.validation";

function toErrorResponse(error: unknown, operation: string): NextResponse {
  if (error instanceof FavoriteValidationError) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }

  if (error instanceof FavoriteServiceError) {
    if (error.status >= 500) {
      console.error(`[api/favorites] ${operation} failed`, {
        code: error.code,
        status: error.status,
      });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }

  console.error(`[api/favorites] Unexpected error during ${operation}`);
  return NextResponse.json(
    { success: false, error: "An unexpected error occurred." },
    { status: 500 }
  );
}

/**
 * GET /api/favorites
 * Retrieves the authenticated user's favorite movies, newest first.
 */
export async function GET() {
  const { session, error } = await requireApiAuth();
  if (error) {
    return error;
  }

  try {
    const data = await getUserFavorites(session.user.id);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (err) {
    return toErrorResponse(err, "GET");
  }
}

/**
 * POST /api/favorites
 * Synchronizes the TMDB movie and adds it to the authenticated user's favorites.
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
    const { tmdbId } = validateAddFavoriteBody(body);
    const data = await addUserFavorite(session.user.id, tmdbId);
    const status = data.alreadyFavorited ? 200 : 201;

    return NextResponse.json({ success: true, data }, { status });
  } catch (err) {
    return toErrorResponse(err, "POST");
  }
}
