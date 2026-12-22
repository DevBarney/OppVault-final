// Small helpers for showing a course's rating and learner numbers.

/** 1234 -> "1.2k", 52000 -> "52k", 1500000 -> "1.5M". */
export function compactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return String(n);
}

/** "4.6 stars, 52k learners" for a card badge, or null when there is nothing worth showing. */
export function ratingBadge(rating?: number | null, learners?: number | null): { stars: string; learners: string | null } | null {
  if (!rating || rating <= 0) return null;
  return { stars: rating.toFixed(1), learners: learners && learners >= 100 ? `${compactCount(learners)} learners` : null };
}
