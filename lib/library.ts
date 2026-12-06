// The Library: free textbooks and free books to read online. Everything here is free and shared by its owner.
// Textbooks are written by OpenStax (Rice University) and shared under CC BY 4.0, which asks for a credit,
// so every textbook card carries one. Book pages open on the publisher's own site; OppVault hosts no files.

export type LibraryBook = { title: string; line: string; slug: string };
export type LibraryShelf = { id: string; title: string; intro: string; books: LibraryBook[] };

export const TEXTBOOK_CREDIT = 'Credit: OpenStax, Rice University. CC BY 4.0.';
export const textbookUrl = (slug: string) => `https://openstax.org/details/books/${slug}`;

export const SHELVES: LibraryShelf[] = [
  {
    id: 'health',
    title: 'Health and nursing',
    intro: 'Core reading for nursing, medicine and the health sciences.',
    books: [
      { title: 'Fundamentals of Nursing', line: 'Care, assessment and the nursing process.', slug: 'fundamentals-nursing' },
      { title: 'Medical Surgical Nursing', line: 'Caring for adults with medical and surgical needs.', slug: 'medical-surgical-nursing' },
      { title: 'Anatomy and Physiology 2e', line: 'How the human body is built and how it works.', slug: 'anatomy-and-physiology-2e' },
      { title: 'Microbiology', line: 'Microbes, infection and immunity.', slug: 'microbiology' },
      { title: 'Psychology 2e', line: 'Behaviour, the mind and mental health.', slug: 'psychology-2e' },
    ],
  },
  {
    id: 'science',
    title: 'Science',
    intro: 'University-level science you can read online or download.',
    books: [
      { title: 'Biology 2e', line: 'Cells, genetics, evolution and ecology.', slug: 'biology-2e' },
      { title: 'Chemistry 2e', line: 'Matter, reactions and the maths behind them.', slug: 'chemistry-2e' },
      { title: 'College Physics 2e', line: 'Mechanics, waves, electricity and light.', slug: 'college-physics-2e' },
      { title: 'Astronomy 2e', line: 'Stars, galaxies and how we know about them.', slug: 'astronomy-2e' },
    ],
  },
  {
    id: 'maths',
    title: 'Maths and statistics',
    intro: 'From a refresher to the maths your degree expects.',
    books: [
      { title: 'Prealgebra 2e', line: 'A friendly start if maths has been a while.', slug: 'prealgebra-2e' },
      { title: 'College Algebra 2e', line: 'Functions, equations and graphs.', slug: 'college-algebra-2e' },
      { title: 'Calculus Volume 1', line: 'Limits, derivatives and integrals.', slug: 'calculus-volume-1' },
      { title: 'Introductory Statistics 2e', line: 'Data, probability and drawing sound conclusions.', slug: 'introductory-statistics-2e' },
    ],
  },
  {
    id: 'business',
    title: 'Business and economics',
    intro: 'Useful for business degrees, entrepreneurs and case-study essays.',
    books: [
      { title: 'Introduction to Business', line: 'How organisations work, from start-ups to large firms.', slug: 'introduction-business' },
      { title: 'Principles of Management', line: 'Planning, leading and organising teams.', slug: 'principles-management' },
      { title: 'Entrepreneurship', line: 'Turning an idea into a venture.', slug: 'entrepreneurship' },
      { title: 'Principles of Economics 3e', line: 'Micro and macro economics in one book.', slug: 'principles-economics-3e' },
    ],
  },
  {
    id: 'writing',
    title: 'Writing and study skills',
    intro: 'Better essays, personal statements and applications.',
    books: [{ title: 'Writing Guide with Handbook', line: 'Planning, drafting, citing and editing.', slug: 'writing-guide' }],
  },
];
