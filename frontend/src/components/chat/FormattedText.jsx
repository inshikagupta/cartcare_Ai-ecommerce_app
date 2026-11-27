import { Fragment } from 'react';

/**
 * Safe, minimal formatting for assistant / staff messages:
 *   **bold**, "- " or "* " bullet lists, "1. " numbered lists, line breaks.
 * Everything is rendered as React text nodes — never HTML — so a message
 * containing <script> or a link is shown literally and cannot execute.
 */
function inline(text, keyPrefix) {
  // Split on **bold** spans; odd indexes are the bold parts.
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) =>
    i % 2 === 1 ? <strong key={`${keyPrefix}-${i}`} className="font-semibold">{part}</strong> : <Fragment key={`${keyPrefix}-${i}`}>{part}</Fragment>
  );
}

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

/** Groups lines into paragraphs (split by blank lines) and lists. */
function toBlocks(text) {
  const blocks = [];
  let open = null; // block that the next line may join
  for (const line of String(text || '').split('\n')) {
    if (line.trim() === '') {
      open = null;
      continue;
    }
    const bullet = line.match(BULLET);
    const numbered = !bullet && line.match(NUMBERED);
    const type = bullet ? 'ul' : numbered ? 'ol' : 'p';
    const content = bullet ? bullet[1] : numbered ? numbered[1] : line;
    if (open?.type === type) open.items.push(content);
    else {
      open = { type, items: [content] };
      blocks.push(open);
    }
  }
  return blocks;
}

export function FormattedText({ text, className = '' }) {
  return (
    <div className={`space-y-2 break-words text-sm ${className}`}>
      {toBlocks(text).map((block, b) => {
        if (block.type === 'p') {
          return (
            <p key={b}>
              {block.items.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inline(l, `${b}-${i}`)}</Fragment>)}
            </p>
          );
        }
        const List = block.type;
        return (
          <List key={b} className={`space-y-0.5 pl-5 ${List === 'ul' ? 'list-disc' : 'list-decimal'}`}>
            {block.items.map((item, i) => <li key={i}>{inline(item, `${b}-${i}`)}</li>)}
          </List>
        );
      })}
    </div>
  );
}
