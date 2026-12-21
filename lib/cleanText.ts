// Small clean-ups for text copied in from other sites, used when a listing is shown and when one is imported.

/** Feeds often end a summary with "[...]" where they cut it short. A plain ellipsis reads better than the bracket marker. */
export function tidySummary(s: string): string {
  return (s ?? '').replace(/\s*\[(?:…|\.{3}|&hellip;|&#8230;)\]/g, '...');
}

/** Removes the "Follow this Video to Get Free Courses..." advert line that the course feeds add, even when it was cut short. */
export function stripPromo(s: string): string {
  return (s ?? '')
    .replace(/^[^\S\n]*(?:💠[^\S\n]*)?Follow this Video to Get Free[^\n]*$/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Websites and newsletters that list opportunities. Listings should point to the official source, not to these. */
const SOURCE_NAMES = [
  'Opportunity Desk',
  'Opportunities for Youth',
  'Opportunities for Africans',
  'Scholarship Region',
  'Scholarship Positions',
  'Scholars4Dev',
  'ScholarshipPortal',
  'After School Africa',
  'Youth Opportunities',
  'YouthOp',
];

const SOURCE_RE = new RegExp(`(^|[.!?]\\s+)?(?:the\\s+)?(?:${SOURCE_NAMES.join('|')})(?:\\s*\\([A-Z]{2,6}\\))?(?:\\s+listing)?`, 'gi');

/**
 * Takes the names of the sites a listing was found on out of its text, so readers are pointed to the official page only.
 * "According to the fellowship announcement shared with X (Y), ..." becomes "According to the fellowship announcement, ...".
 * Any other mention of such a site becomes "the original listing".
 */
export function stripSourceNames(s: string): string {
  return (s ?? '')
    .replace(
      /\b((?:according to|based on)\s+the\s+[A-Za-z\s-]{0,40}?(?:announcement|posting|notice|listing|call))\s+(?:shared|posted|published)\s+(?:with|by|on|via)\s+[^,.;\n]{1,80}/gi,
      '$1',
    )
    .replace(SOURCE_RE, (_m, pre: string | undefined, offset: number) => `${pre ?? ''}${pre || offset === 0 ? 'The' : 'the'} original listing`);
}

/** All clean-ups, for any free text field of a listing. */
export function tidyText(s: string): string {
  return stripSourceNames(stripPromo(tidySummary(s)));
}
