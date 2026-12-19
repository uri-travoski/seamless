import { useEffect, useState } from 'react';
import type { ApiEmail } from '@seamless/shared';
import { api } from '../api/client';

export function viewerSearchQuery(query: string) {
  const tokens = query.match(/(?:\w+:)?"[^"]*"|\S+/g) ?? [];
  const requested = tokens.some((token) => token.toLowerCase() === 'viewer:yes');
  return { requested, text: tokens.filter((token) => token.toLowerCase() !== 'viewer:yes').join(' ') };
}

type Hit = Pick<ApiEmail, 'id' | 'subject' | 'from' | 'receivedAt' | 'accountEmail'> & { href: string };

export default function ViewerSearchResults({ query }: { query: string }) {
  const [position, setPosition] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ total: number; items: Hit[] }>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setResult(undefined);
    setError('');
    void api.get<{ total: number; items: Hit[] }>(`/api/viewer-search/results?${new URLSearchParams({ q: query, position: String(position) })}`)
      .then((data) => { if (current) setResult(data); })
      .catch((reason) => { if (current) setError(reason instanceof Error ? reason.message : 'Could not search Viewer.'); });
    return () => { current = false; };
  }, [query, position, attempt]);
  return (
    <details className="archive-hint viewer-search-results" open>
      <summary>Results from Seamless Viewer{result && ` · ${result.total.toLocaleString()} matches`}</summary>
      {error ? <p role="status">{error}{' '}
        <button className="btn-link" onClick={() => setAttempt((n) => n + 1)}>Retry</button>{' '}
        <a href="/settings/general">Viewer connection settings</a></p> : !result ? <p role="status">Searching Viewer…</p> : (
        <>
          <p className="dim">These messages open in Viewer.</p>
          {result.items.length > 0 ? <ul className="health-list">
            {result.items.map((hit) => (
              <li key={hit.id}><a href={hit.href} target="_blank" rel="noopener noreferrer">{hit.subject || '(no subject)'}</a>
                {' · '}{hit.from[0]?.name || hit.from[0]?.email || 'Unknown sender'}
                {' · '}{hit.accountEmail}
                {' · '}{new Date(hit.receivedAt).toLocaleDateString()}</li>
            ))}
          </ul> : <p>No Viewer messages match.</p>}
          <button className="btn ghost small" disabled={position === 0} onClick={() => setPosition(Math.max(0, position - 15))}>Previous</button>
          <button className="btn ghost small" disabled={position + 15 >= result.total || position + 15 > 100_000} onClick={() => setPosition(position + 15)}>Next</button>
        </>
      )}
    </details>
  );
}
