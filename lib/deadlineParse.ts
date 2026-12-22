// Finds an application deadline in plain text such as "Deadline: February 28, 2027" or "Apply before 31 December 2026".
// Pure functions, no imports, so they are easy to test.

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7,
  august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const MONTH = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?';
const MDY = new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`, 'i');
const DMY = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH},?\\s+(20\\d{2})\\b`, 'i');
const KEY = /(deadline|closing date|closes?|close on|apply (?:before|by)|applications? (?:close|due|must be (?:submitted|received))|submitted by|submit (?:by|before)|last date)/i;

function iso(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
}

function dateIn(s: string): string | null {
  const a = s.match(MDY);
  const b = s.match(DMY);
  const hits: { at: number; v: string | null }[] = [];
  if (a) hits.push({ at: a.index ?? 0, v: iso(Number(a[3]), MONTHS[a[1].toLowerCase().replace('.', '')], Number(a[2])) });
  if (b) hits.push({ at: b.index ?? 0, v: iso(Number(b[3]), MONTHS[b[2].toLowerCase().replace('.', '')], Number(b[1])) });
  hits.sort((x, y) => x.at - y.at);
  return hits.find((h) => h.v)?.v ?? null;
}

/** The deadline as YYYY-MM-DD, or null when the text gives none (or says there is none). */
export function parseDeadline(text: string): string | null {
  const flat = text.replace(/\s+/g, ' ');
  const re = new RegExp(KEY.source, 'ig');
  let m: RegExpExecArray | null;
  while ((m = re.exec(flat))) {
    const window = flat.slice(m.index, m.index + 140);
    if (/not specified|no deadline|not announced|rolling|vary|varies/i.test(window.slice(0, 80))) return null;
    const d = dateIn(window);
    if (d) return d;
  }
  return null;
}
