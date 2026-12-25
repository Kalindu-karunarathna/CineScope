import { NextResponse } from "next/server";

import { requireApiAuth } from "@/lib/auth-helpers";
import { getUserProfileSummary, ProfileServiceError } from "@/services/profile/profile.service";

/**
 * GET /api/me/summary
 * Returns database-aggregated activity counts, personal average rating,
 * and recent personal ratings for the authenticated user only.
 */
export async function GET() {
  const { session, error } = await requireApiAuth();
  if (error) {
    return error;
  }

  try {
    const summary = await getUserProfileSummary(session.user.id);
    return NextResponse.json({ success: true, data: summary }, { status: 200 });
  } catch (err) {
    if (err instanceof ProfileServiceError) {
      if (err.status >= 500) {
        console.error("[api/me/summary] GET failed", {
          code: err.code,
          status: err.status,
        });
      }
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }

    console.error("[api/me/summary] Unexpected error during GET");
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
