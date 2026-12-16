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

/** Both clean-ups, for any free text field of a listing. */
export function tidyText(s: string): string {
  return stripPromo(tidySummary(s));
}
