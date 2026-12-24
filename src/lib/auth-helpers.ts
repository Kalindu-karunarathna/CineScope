import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import type { Session } from "next-auth";

import { auth } from "@/auth";
import type { UserRole } from "@/generated/prisma/enums";

export interface AuthenticatedUser {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role: UserRole;
}

export interface AuthenticatedSession extends Session {
  user: AuthenticatedUser;
}

/**
 * Validates that a callback URL is a safe relative internal path.
 * Blocks open redirects (external hosts, protocol-relative URLs) and
 * prevents redirect loops back to the login route.
 */
export function sanitizeCallbackUrl(
  callbackUrl: string | null | undefined,
  fallback = "/"
): string {
  if (!callbackUrl) {
    return fallback;
  }

  const trimmed = callbackUrl.trim();

  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return fallback;
  }

  if (trimmed === "/login" || trimmed.startsWith("/login?") || trimmed.startsWith("/login/")) {
    return fallback;
  }

  return trimmed;
}

function toAuthenticatedSession(session: Session | null): AuthenticatedSession | null {
  if (!session?.user?.id || !session.user.role) {
    return null;
  }

  return {
    ...session,
    user: {
      id: session.user.id,
      name: session.user.name ?? null,
      email: session.user.email ?? null,
      image: session.user.image ?? null,
      role: session.user.role,
    },
  };
}

/**
 * Retrieves the currently authenticated user from the server-side Auth.js session.
 * Returns null when the visitor is not signed in.
 */
export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  const session = toAuthenticatedSession(await auth());
  return session?.user ?? null;
}

/**
 * Requires an authenticated session inside a Server Component or Server Action.
 * Redirects unauthenticated visitors to `/login`, preserving a safe `callbackUrl`.
 */
export async function requireAuth(callbackUrl?: string): Promise<AuthenticatedSession> {
  const session = toAuthenticatedSession(await auth());

  if (!session) {
    const safeCallback = sanitizeCallbackUrl(callbackUrl, "");
    const loginPath = safeCallback
      ? `/login?callbackUrl=${encodeURIComponent(safeCallback)}`
      : "/login";
    redirect(loginPath);
  }

  return session;
}

/**
 * Requires an authenticated user whose database-backed role matches `role`.
 * Intended for Server Components / page protection.
 */
export async function requireRole(
  role: UserRole,
  options?: { callbackUrl?: string; redirectTo?: string }
): Promise<AuthenticatedSession> {
  const session = await requireAuth(options?.callbackUrl);

  if (session.user.role !== role) {
    redirect(sanitizeCallbackUrl(options?.redirectTo, "/"));
  }

  return session;
}

export type ApiAuthResult =
  { session: AuthenticatedSession; error: null } | { session: null; error: NextResponse };

/**
 * Requires an authenticated session inside an API Route Handler.
 * Returns HTTP 401 when unauthenticated instead of redirecting.
 */
export async function requireApiAuth(): Promise<ApiAuthResult> {
  const session = toAuthenticatedSession(await auth());

  if (!session) {
    return {
      session: null,
      error: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
    };
  }

  return { session, error: null };
}

/**
 * Requires an authenticated user with a specific database-backed role inside
 * an API Route Handler. Returns HTTP 401 if unauthenticated or HTTP 403 if forbidden.
 */
export async function requireApiRole(role: UserRole): Promise<ApiAuthResult> {
  const result = await requireApiAuth();

  if (result.error) {
    return result;
  }

  if (result.session.user.role !== role) {
    return {
      session: null,
      error: NextResponse.json(
        { error: "You do not have permission to perform this action." },
        { status: 403 }
      ),
    };
  }

  return result;
}

/**
 * Verifies resource ownership against the server-verified session user ID.
 */
export function isResourceOwner(session: AuthenticatedSession, ownerUserId: string): boolean {
  return session.user.id === ownerUserId;
}
