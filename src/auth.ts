import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";

import { prisma } from "@/lib/prisma";

function getRequiredEnv(name: "AUTH_SECRET" | "AUTH_GOOGLE_ID" | "AUTH_GOOGLE_SECRET"): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required authentication environment variable: ${name}`);
  }

  return value;
}

const googleClientId = getRequiredEnv("AUTH_GOOGLE_ID");
const googleClientSecret = getRequiredEnv("AUTH_GOOGLE_SECRET");
const authSecret = getRequiredEnv("AUTH_SECRET");

export const { handlers, auth, signIn, signOut } = NextAuth({
  // Prisma 7 generates the client into src/generated/prisma, while @auth/prisma-adapter
  // types its parameter against @prisma/client. The runtime delegates match identically.
  adapter: PrismaAdapter(prisma as unknown as Parameters<typeof PrismaAdapter>[0]),
  secret: authSecret,
  trustHost: true,
  session: {
    strategy: "database",
  },
  providers: [
    Google({
      clientId: googleClientId,
      clientSecret: googleClientSecret,
    }),
  ],
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    session({ session, user }) {
      return {
        ...session,
        user: {
          id: user.id,
          name: user.name ?? null,
          email: user.email ?? null,
          image: user.image ?? null,
          role: user.role,
        },
      };
    },
    redirect({ url, baseUrl }) {
      if (url.startsWith("/") && !url.startsWith("//")) {
        return `${baseUrl}${url}`;
      }

      try {
        const parsed = new URL(url);
        if (parsed.origin === baseUrl) {
          return parsed.toString();
        }
      } catch {
        // Fall through to baseUrl on malformed redirect targets
      }

      return baseUrl;
    },
  },
});
