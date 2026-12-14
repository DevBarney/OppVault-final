import { CONTACT, SITE_URL } from '../lib/config';
import type { Opportunity } from '../lib/types';

/** Renders one schema.org block. The `<` escape stops a title from closing the script tag early. */
export default function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

/** Home > Category > Listing trail, so search results can show the path instead of a bare address. */
export function breadcrumbs(trail: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name, item: `${SITE_URL}${t.path}` })),
  };
}

export const ORGANIZATION = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'OppVault',
  // Spellings people type, so "oppvault" is read as this brand and not corrected to a similar word.
  alternateName: ['OppVault.app', 'Opp Vault', 'Opportunity Vault'],
  url: SITE_URL,
  logo: `${SITE_URL}/icon.png`,
  // The official profiles, so search engines tie them to this one brand.
  sameAs: [CONTACT.instagramUrl, CONTACT.xUrl],
};

export const WEBSITE = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'OppVault',
  alternateName: ['OppVault.app', 'Opp Vault'],
  url: SITE_URL,
  potentialAction: {
    '@type': 'SearchAction',
    target: `${SITE_URL}/search?q={search_term_string}`,
    'query-input': 'required name=search_term_string',
  },
};

/**
 * What search engines should know about one listing, using only types that fit what we actually are
 * (a directory that points to the official page). Courses and events have real schema.org types with
 * dates and places; the rest are described as a page with an honest last-changed date.
 */
export function listingSchema(item: Opportunity) {
  const url = `${SITE_URL}/${item.category}/${item.slug}`;
  const provider = { '@type': 'Organization', name: item.provider };
  const online = /online|virtual|remote/i.test(item.location);
  if (item.category === 'courses') {
    return {
      '@context': 'https://schema.org',
      '@type': 'Course',
      name: item.title,
      description: item.summary,
      url,
      provider,
    };
  }
  if (item.category === 'events' && item.deadline) {
    return {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: item.title,
      description: item.summary,
      url,
      startDate: item.deadline,
      eventAttendanceMode: online ? 'https://schema.org/OnlineEventAttendanceMode' : 'https://schema.org/OfflineEventAttendanceMode',
      location: online
        ? { '@type': 'VirtualLocation', url: item.source_url ?? url }
        : { '@type': 'Place', name: item.location, address: item.location },
      organizer: provider,
    };
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: item.title,
    description: item.summary,
    url,
    datePublished: item.created_at,
    dateModified: item.updated_at ?? item.created_at,
    isPartOf: { '@type': 'WebSite', name: 'OppVault', url: SITE_URL },
    about: provider,
  };
}
