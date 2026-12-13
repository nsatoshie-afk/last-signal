// Share buttons for WhatsApp, X and Discord. WhatsApp and X open their own share pages;
// Discord has no share page, so its button copies the text for pasting.
export function gameUrl(): string {
  if (typeof location === 'undefined') return '';
  return location.origin + location.pathname;
}

export function ShareRow({ text, url, onCopy, compact = false }: { text: string; url: string; onCopy: (t: string) => void; compact?: boolean }) {
  const full = url ? `${text} ${url}` : text;
  const enc = encodeURIComponent(full);
  return (
    <div className={'share-row' + (compact ? ' compact' : '')}>
      <a className="sbtn wa" href={`https://wa.me/?text=${enc}`} target="_blank" rel="noopener noreferrer" aria-label="Share on WhatsApp">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3a9 9 0 0 0-7.7 13.6L3 21l4.5-1.2A9 9 0 1 0 12 3Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M8.6 8.2c.2-.4.4-.4.7-.4h.5c.2 0 .4.1.5.4l.7 1.6c.1.2 0 .4-.1.6l-.5.6c-.1.1-.1.3 0 .4.6 1 1.4 1.8 2.4 2.3.2.1.3.1.4 0l.6-.7c.2-.2.4-.2.6-.1l1.6.8c.2.1.3.3.3.5 0 .9-.7 1.7-1.6 1.8-1 .1-2.3-.3-3.9-1.6-1.6-1.4-2.5-2.9-2.6-4-.1-.9.2-1.6.4-2.2Z" fill="currentColor" />
        </svg>
        {!compact && 'WhatsApp'}
      </a>
      <a className="sbtn x" href={`https://x.com/intent/post?text=${enc}`} target="_blank" rel="noopener noreferrer" aria-label="Share on X">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 4l16 16M20 4L4 20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        {!compact && 'Post on X'}
      </a>
      <button type="button" className="sbtn dc" onClick={() => onCopy(full)} aria-label="Copy for Discord">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 7.5c3-1.4 7-1.4 10 0 1.4 2.2 2.2 4.8 2 7.6-1.4 1.1-2.9 1.8-4.4 2.2l-.9-1.5M7 7.5C5.6 9.7 4.8 12.3 5 15.1c1.4 1.1 2.9 1.8 4.4 2.2l.9-1.5M7.6 15c2.9 1.4 5.9 1.4 8.8 0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="9.6" cy="12" r="1.2" fill="currentColor" />
          <circle cx="14.4" cy="12" r="1.2" fill="currentColor" />
        </svg>
        {!compact && 'Discord'}
      </button>
      <button type="button" className="sbtn cp" onClick={() => onCopy(full)} aria-label="Copy">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="8" y="8" width="11" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M5 15V6a2 2 0 0 1 2-2h8" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
        {!compact && 'Copy'}
      </button>
    </div>
  );
}
