export const QUERY_KEYS = {
  movies: {
    trending: ["movies", "trending"] as const,
    popular: ["movies", "popular"] as const,
    topRated: ["movies", "top-rated"] as const,
    upcoming: ["movies", "upcoming"] as const,
  },

  movie: {
    details: (movieId: number) => ["movie", "details", movieId] as const,

    credits: (movieId: number) => ["movie", "credits", movieId] as const,

    videos: (movieId: number) => ["movie", "videos", movieId] as const,

    recommendations: (movieId: number) => ["movie", "recommendations", movieId] as const,

    similar: (movieId: number) => ["movie", "similar", movieId] as const,
  },

  search: {
    movies: (query: string, page: number = 1) => ["search", "movies", query, page] as const,
  },

  genres: {
    all: ["genres"] as const,
  },

  favorites: {
    all: ["favorites"] as const,
    list: (userId: string | null) => ["favorites", "list", userId] as const,
  },

  ratings: {
    all: ["ratings"] as const,
    movie: (movieId: number, userId: string | null) =>
      ["ratings", "movie", movieId, userId] as const,
  },

  watchHistory: {
    all: ["watch-history"] as const,
    list: (userId: string | null) => ["watch-history", "list", userId] as const,
  },

  profile: {
    all: ["profile"] as const,
    me: (userId: string | null) => ["profile", "me", userId] as const,
    summary: (userId: string | null) => ["profile", "summary", userId] as const,
  },
} as const;
