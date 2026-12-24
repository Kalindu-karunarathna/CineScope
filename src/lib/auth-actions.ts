"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";

import { signIn, signOut } from "@/auth";
import { sanitizeCallbackUrl } from "@/lib/auth-helpers";

export async function signInWithGoogle(callbackUrl?: string): Promise<void> {
  const safeRedirectTo = sanitizeCallbackUrl(callbackUrl, "/");

  try {
    await signIn("google", { redirectTo: safeRedirectTo });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect(`/login?error=${encodeURIComponent(error.type)}`);
    }
    throw error;
  }
}

export async function signOutUser(): Promise<void> {
  await signOut({ redirectTo: "/" });
}
