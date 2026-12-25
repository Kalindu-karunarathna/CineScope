import type { UserRole } from "@/generated/prisma/enums";
import type { ProfileSummaryDto, UserProfileDto } from "./profile.validation";

export type ProfileServiceErrorCode = "USER_NOT_FOUND" | "DATABASE_ERROR";

export class ProfileServiceError extends Error {
  readonly code: ProfileServiceErrorCode;
  readonly status: number;

  constructor(
    code: ProfileServiceErrorCode,
    message: string,
    options: { status: number; cause?: unknown }
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ProfileServiceError";
    this.code = code;
    this.status = options.status;
  }
}

export interface SelectedUserProfile {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role: UserRole;
  createdAt: Date;
  accounts: Array<{ provider: string }>;
}

export interface SelectedRecentRating {
  score: number;
  updatedAt: Date;
  movie: {
    tmdbId: number;
    title: string;
    posterPath: string | null;
    releaseDate: Date | null;
    voteAverage: number | null;
  };
}

export interface ProfileDatabase {
  user: {
    findUnique: (args: {
      where: { id: string };
      select: {
        id: true;
        name: true;
        email: true;
        image: true;
        role: true;
        createdAt: true;
        accounts: { select: { provider: true } };
      };
    }) => Promise<SelectedUserProfile | null>;
    update: (args: {
      where: { id: string };
      data: { name: string };
      select: {
        id: true;
        name: true;
        email: true;
        image: true;
        role: true;
        createdAt: true;
        accounts: { select: { provider: true } };
      };
    }) => Promise<SelectedUserProfile>;
  };
  favorite: {
    count: (args: { where: { userId: string } }) => Promise<number>;
  };
  watchHistory: {
    count: (args: { where: { userId: string } }) => Promise<number>;
  };
  rating: {
    aggregate: (args: {
      where: { userId: string };
      _avg: { score: true };
      _count: { _all: true };
    }) => Promise<{
      _avg: { score: number | null };
      _count: { _all: number };
    }>;
    findMany: (args: {
      where: { userId: string };
      orderBy: Array<{ updatedAt?: "desc" | "asc"; id?: "desc" | "asc" }>;
      take: number;
      select: {
        score: true;
        updatedAt: true;
        movie: {
          select: {
            tmdbId: true;
            title: true;
            posterPath: true;
            releaseDate: true;
            voteAverage: true;
          };
        };
      };
    }) => Promise<SelectedRecentRating[]>;
  };
}

export interface ProfileServiceDependencies {
  db?: ProfileDatabase;
}

const RECENT_RATINGS_LIMIT = 6;

const USER_PROFILE_SELECT = {
  id: true,
  name: true,
  email: true,
  image: true,
  role: true,
  createdAt: true,
  accounts: { select: { provider: true } },
} as const;

function assertServerOnly(): void {
  if (typeof window !== "undefined") {
    throw new Error("[profile-service] Profile service can only execute on the server.");
  }
}

async function getDefaultDb(): Promise<ProfileDatabase> {
  const { prisma } = await import("@/lib/prisma");
  return prisma as unknown as ProfileDatabase;
}

function isPrismaNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "P2025"
  );
}

function toUserProfileDto(record: SelectedUserProfile): UserProfileDto {
  const providers = [...new Set(record.accounts.map((a) => a.provider))];

  return {
    id: record.id,
    name: record.name,
    email: record.email,
    image: record.image,
    role: record.role,
    createdAt: record.createdAt.toISOString(),
    providers,
  };
}

/**
 * Retrieves safe profile information for the authenticated user ID.
 */
export async function getUserProfile(
  userId: string,
  deps?: ProfileServiceDependencies
): Promise<UserProfileDto> {
  assertServerOnly();
  const db = deps?.db ?? (await getDefaultDb());

  let user: SelectedUserProfile | null;
  try {
    user = await db.user.findUnique({
      where: { id: userId },
      select: USER_PROFILE_SELECT,
    });
  } catch (error) {
    throw new ProfileServiceError("DATABASE_ERROR", "Unable to retrieve profile right now.", {
      status: 500,
      cause: error,
    });
  }

  if (!user) {
    throw new ProfileServiceError("USER_NOT_FOUND", "User account not found.", {
      status: 404,
    });
  }

  return toUserProfileDto(user);
}

/**
 * Updates only the authenticated user's display name and returns a safe profile DTO.
 */
export async function updateUserDisplayName(
  userId: string,
  name: string,
  deps?: ProfileServiceDependencies
): Promise<UserProfileDto> {
  assertServerOnly();
  const db = deps?.db ?? (await getDefaultDb());

  try {
    const updated = await db.user.update({
      where: { id: userId },
      data: { name },
      select: USER_PROFILE_SELECT,
    });

    return toUserProfileDto(updated);
  } catch (error) {
    if (isPrismaNotFoundError(error)) {
      throw new ProfileServiceError("USER_NOT_FOUND", "User account not found.", {
        status: 404,
        cause: error,
      });
    }

    throw new ProfileServiceError("DATABASE_ERROR", "Unable to update profile right now.", {
      status: 500,
      cause: error,
    });
  }
}

/**
 * Computes the authenticated user's activity counts, personal average rating,
 * and recent personal ratings using database-level counts and aggregation.
 */
export async function getUserProfileSummary(
  userId: string,
  deps?: ProfileServiceDependencies
): Promise<ProfileSummaryDto> {
  assertServerOnly();
  const db = deps?.db ?? (await getDefaultDb());

  try {
    const [favoritesCount, watchHistoryCount, ratingAgg, recentRatingRecords] = await Promise.all([
      db.favorite.count({ where: { userId } }),
      db.watchHistory.count({ where: { userId } }),
      db.rating.aggregate({
        where: { userId },
        _avg: { score: true },
        _count: { _all: true },
      }),
      db.rating.findMany({
        where: { userId },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: RECENT_RATINGS_LIMIT,
        select: {
          score: true,
          updatedAt: true,
          movie: {
            select: {
              tmdbId: true,
              title: true,
              posterPath: true,
              releaseDate: true,
              voteAverage: true,
            },
          },
        },
      }),
    ]);

    const ratingsCount = ratingAgg._count._all;
    const rawAvg = ratingAgg._avg.score;
    const averageRating =
      ratingsCount > 0 && typeof rawAvg === "number" ? Math.round(rawAvg * 10) / 10 : null;

    return {
      favoritesCount,
      watchHistoryCount,
      ratingsCount,
      averageRating,
      recentRatings: recentRatingRecords.map((item) => ({
        movie: {
          tmdbId: item.movie.tmdbId,
          title: item.movie.title,
          posterPath: item.movie.posterPath,
          releaseDate: item.movie.releaseDate ? item.movie.releaseDate.toISOString() : null,
          voteAverage: item.movie.voteAverage,
        },
        score: item.score,
        updatedAt: item.updatedAt.toISOString(),
      })),
    };
  } catch (error) {
    throw new ProfileServiceError(
      "DATABASE_ERROR",
      "Unable to retrieve account summary right now.",
      { status: 500, cause: error }
    );
  }
}
