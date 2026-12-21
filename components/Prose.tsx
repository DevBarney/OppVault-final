import type { ReactNode } from 'react';

const LABEL_LINE = /^([A-Z][^:\n]{1,44}):\s+(\S.*)$/;
const HEADING_LINE = /^[A-Z][^.!?:;,]{3,80}$/;

/** Lines that arrive on their own line in the source ("Location: Seattle") stay on their own line, and a short title line becomes a sub-heading. */
function plainBlock(lines: string[], key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = lines;
  if (rest.length > 1 && HEADING_LINE.test(rest[0]) && !LABEL_LINE.test(rest[0]) && /^[A-Z]/.test(rest[1])) {
    out.push(<h3 key={`${key}h`}>{rest[0]}</h3>);
    rest = rest.slice(1);
  }
  const labelled = rest.filter((l) => LABEL_LINE.test(l)).length;
  if (rest.length >= 2 && labelled >= 2 && labelled / rest.length >= 0.6) {
    out.push(
      <ul key={`${key}f`} className="prose-facts">
        {rest.map((l, j) => {
          const m = l.match(LABEL_LINE);
          return m ? (
            <li key={j}>
              <strong>{m[1]}:</strong> {m[2]}
            </li>
          ) : (
            <li key={j}>{l}</li>
          );
        })}
      </ul>,
    );
  } else if (rest.length) {
    out.push(<p key={`${key}p`}>{rest.join(' ')}</p>);
  }
  return out;
}

/**
 * Tiny text-to-HTML renderer for blog posts and descriptions, so no markdown package is needed.
 *   "## Heading"      -> h2
 *   "- item" lines    -> bullet list
 *   anything else     -> paragraph (blank line between paragraphs)
 * Text is always rendered as text, never as HTML.
 */
/** `protect` stops easy text selection on long descriptions. It is a light deterrent only; titles, dates, links and codes stay copyable. */
export default function Prose({ text, protect = false }: { text: string; protect?: boolean }) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const out: ReactNode[] = [];
  blocks.forEach((block, i) => {
    if (block.startsWith('## ')) {
      out.push(<h2 key={i}>{block.slice(3).trim()}</h2>);
    } else if (block.split('\n').every((l) => l.trim().startsWith('- '))) {
      out.push(
        <ul key={i}>
          {block.split('\n').map((l, j) => (
            <li key={j}>{l.trim().slice(2)}</li>
          ))}
        </ul>,
      );
    } else {
      // a heading followed by text in the same block
      const lines = block.split('\n');
      if (lines[0].startsWith('## ')) {
        out.push(<h2 key={`${i}h`}>{lines[0].slice(3).trim()}</h2>);
        out.push(<p key={`${i}p`}>{lines.slice(1).join(' ').trim()}</p>);
      } else {
        out.push(...plainBlock(lines.map((l) => l.trim()).filter(Boolean), String(i)));
      }
    }
  });
  return <div className={protect ? "prose-body prose-body--protect" : "prose-body"}>{out}</div>;
}
