import { NextRequest, NextResponse } from "next/server";

import { requireApiAuth } from "@/lib/auth-helpers";
import {
  getUserProfile,
  ProfileServiceError,
  updateUserDisplayName,
} from "@/services/profile/profile.service";
import {
  ProfileValidationError,
  validateUpdateProfileBody,
} from "@/services/profile/profile.validation";

function toErrorResponse(error: unknown, operation: string): NextResponse {
  if (error instanceof ProfileValidationError) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }

  if (error instanceof ProfileServiceError) {
    if (error.status >= 500) {
      console.error(`[api/me] ${operation} failed`, {
        code: error.code,
        status: error.status,
      });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }

  console.error(`[api/me] Unexpected error during ${operation}`);
  return NextResponse.json(
    { success: false, error: "An unexpected error occurred." },
    { status: 500 }
  );
}

/**
 * GET /api/me
 * Returns the authenticated user's safe profile derived strictly from the
 * server-side Auth.js database session and Prisma User record.
 */
export async function GET() {
  const { session, error } = await requireApiAuth();
  if (error) {
    return error;
  }

  try {
    const user = await getUserProfile(session.user.id);
    return NextResponse.json(
      {
        success: true,
        data: { user },
        user,
      },
      { status: 200 }
    );
  } catch (err) {
    return toErrorResponse(err, "GET");
  }
}

/**
 * PATCH /api/me
 * Updates the authenticated user's editable display name.
 * Rejects unsupported fields (email, role, id, userId, passwordHash, etc.).
 */
export async function PATCH(request: NextRequest) {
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
    const { name } = validateUpdateProfileBody(body);
    const user = await updateUserDisplayName(session.user.id, name);

    return NextResponse.json(
      {
        success: true,
        message: "Profile updated successfully.",
        data: { user },
        user,
      },
      { status: 200 }
    );
  } catch (err) {
    return toErrorResponse(err, "PATCH");
  }
}
