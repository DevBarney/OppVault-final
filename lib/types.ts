import type { CategorySlug } from './categories';

export type Opportunity = {
  id: string;
  slug: string;
  category: CategorySlug;
  title: string;
  provider: string;
  summary: string;
  description: string; // paragraphs separated by a blank line
  eligibility: string[];
  benefits: string[];
  how_to_apply: string;
  location: string; // "Online", "Global", "Nigeria", ...
  level: string; // "Undergraduate", "Postgraduate", "Early career", "All levels", ...
  funding: string; // one of the category's fundingOptions
  deadline: string | null; // ISO date (YYYY-MM-DD); null means rolling / no fixed date
  source_url: string | null; // the official announcement
  image_url?: string | null; // thumbnail (https link), optional
  coupon_code?: string | null; // shown on the detail page when present
  topic?: string | null; // student offers: what it is about, used for the topic filter
  offer_type?: 'free' | 'free_trial' | 'discount' | 'credit' | null; // student offers
  applied_count?: number; // only set when a list is sorted by most applied
  rating?: number | null; // courses: average star rating (numbers only, from the course platform)
  review_count?: number | null;
  learner_count?: number | null;
  coupon_stale?: boolean; // courses: not seen on the last few coupon checks, so the code may have ended
  featured: boolean;
  is_sample: boolean; // sample listings are shown with a "Sample" badge
  created_at: string;
  updated_at?: string; // when the listing last changed (used for the sitemap)
};

export type Post = {
  slug: string;
  title: string;
  excerpt: string;
  body: string; // "## Heading", "- bullet" and blank-line separated paragraphs
  author: string;
  tags: string[];
  read_minutes: number;
  published_at: string;
  image_url?: string | null;
  author_avatar?: string | null; // small profile picture of the writer, optional
};

/** An approved visitor review (public). */
export type Review = { id: string; name: string; body: string; rating: number | null; used_for: string; avatar_url: string | null; created_at: string };
