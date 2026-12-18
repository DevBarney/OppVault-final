import type { Opportunity } from './types';

/**
 * What to show as the cost of a listing. Many imported courses are marked "Free with code" but carry no code,
 * and their link does not include one, so we cannot promise they are free right now. Those say so plainly.
 * Courses that do have a code (stored, or inside the link) keep "Free with code".
 */
export function displayFunding(item: Pick<Opportunity, 'category' | 'funding' | 'coupon_code' | 'source_url'>): string {
  const funding = item.funding ?? '';
  if (item.category !== 'courses' || funding.trim().toLowerCase() !== 'free with code') return funding;
  const hasCode = Boolean(item.coupon_code && item.coupon_code.trim()) || /[?&]couponCode=/i.test(item.source_url ?? '');
  return hasCode ? funding : 'Free offer, check the price';
}
