import { NextResponse } from "next/server";

import { requireApiAuth } from "@/lib/auth-helpers";

/**
 * Returns the currently authenticated user's safe profile derived strictly
 * from the server-side Auth.js database session.
 */
export async function GET() {
  const { session, error } = await requireApiAuth();

  if (error) {
    return error;
  }

  return NextResponse.json({
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      image: session.user.image,
      role: session.user.role,
    },
  });
}
