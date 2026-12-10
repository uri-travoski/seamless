import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ApiMailbox } from '@seamless/shared';
import { api } from '../api/client.ts';

type Hit = { uid: number; subject: string; from: string; receivedAt: string | null };
type Page = { validity: number; next: number | null; items: Hit[] };
type Preview = { subject: string; from: string; text: string; attachments: string[] };

const folderUrl = (id: string) => `/api/monitor/folders/${id.slice(3)}`;

function fetchPage(folder: ApiMailbox, query: string, cursor?: Page) {
  const params = new URLSearchParams({ q: query });
  if (cursor?.next) {
    params.set('before', String(cursor.next));
    params.set('validity', String(cursor.validity));
  }
  return api.get<Page>(`${folderUrl(folder.id)}?${params}`);
}

function PreviewMessage({ url }: { url: string }) {
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void api.get<Preview>(url).then((result) => {
      if (active) setPreview(result);
    }).catch((reason: Error) => {
      if (active) setError(reason.message);
    });
    return () => { active = false; };
  }, [url]);

  return (
    <div className="monitor-preview">
      {error ? <p role="status">{error}</p> : !preview ? <p role="status">Opening message…</p> : <>
        <p>{preview.from}</p>
        <pre>{preview.text}</pre>
        {preview.attachments.length > 0 && <p>Attachments: {preview.attachments.join(', ')}</p>}
      </>}
      <a href={`${url}?download=1`} download>Download original email</a>
    </div>
  );
}

function HistoryRows({ folder, page }: { folder: ApiMailbox; page: Page }) {
  const [selected, setSelected] = useState<number | null>(null);
  return (
    <ul className="monitor-messages">
      {page.items.map((hit) => (
        <li key={hit.uid}>
          <button className="switch-row" aria-expanded={selected === hit.uid} onClick={() => setSelected(selected === hit.uid ? null : hit.uid)}>
            <span className="switch-text">
              <span className="switch-name">{hit.subject || '(no subject)'}</span>
              <span className="switch-sub">{hit.from}</span>
            </span>
            {hit.receivedAt && <span className="dim">{new Date(hit.receivedAt).toLocaleDateString()}</span>}
          </button>
          {selected === hit.uid && <PreviewMessage key={hit.uid} url={`${folderUrl(folder.id)}/${page.validity}/${hit.uid}`} />}
        </li>
      ))}
    </ul>
  );
}

type Results = Record<string, { page?: Page; error?: string }>;

export default function MonitorHistory({ folders, query, search, scroll }: {
  folders: ApiMailbox[];
  query: string;
  search: boolean;
  scroll: RefObject<HTMLDivElement>;
}) {
  const [folderId, setFolderId] = useState('');
  const [results, setResults] = useState<Results>({});
  const [loading, setLoading] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const active = useRef(true);
  const selectedFolder = folders.find(({ id }) => id === folderId);
  const targets = selectedFolder ? [selectedFolder] : search || folders.length === 1 ? folders : [];
  const hasMore = targets.some(({ id }) => results[id] === undefined || (!results[id].error && results[id].page?.next != null));

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const fetchMore = async (retry = false) => {
    const needed = targets.filter(({ id }) => !results[id] || (results[id].error ? retry : results[id].page?.next != null));
    if (busy.current || !needed.length) return;
    busy.current = true;
    setLoading(true);
    for (let i = 0; i < needed.length && active.current; i += 3) {
      await Promise.all(needed.slice(i, i + 3).map(async (folder) => {
        const last = results[folder.id]?.page;
        try {
          const page = await fetchPage(folder, query, retry && results[folder.id]?.error ? undefined : last);
          if (active.current) setResults((old) => ({
            ...old,
            [folder.id]: { page: { ...page, items: last && !results[folder.id]?.error ? [...last.items, ...page.items] : page.items } },
          }));
        } catch (reason) {
          if (active.current) setResults((old) => ({
            ...old,
            [folder.id]: { page: last, error: reason instanceof Error ? reason.message : 'Could not load IMAP history.' },
          }));
        }
      }));
    }
    busy.current = false;
    if (active.current) setLoading(false);
  };

  // Folder history loads at the end of the local list and continues as the reader scrolls.
  // Searching all remote folders is explicit so changing the search bar stays responsive.
  const atEnd = useRef(false);
  const requestAutomatically = useRef(fetchMore);
  requestAutomatically.current = fetchMore;
  useEffect(() => {
    if (search || !hasMore || loading || !sentinel.current || !scroll.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && !atEnd.current) {
        atEnd.current = true;
        void requestAutomatically.current();
      } else if (!entry?.isIntersecting) {
        atEnd.current = false;
      }
    }, { root: scroll.current, rootMargin: '0px 0px 160px 0px' });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [search, hasMore, loading, scroll, folderId]);

  const errors = targets.some(({ id }) => results[id]?.error);
  return (
    <section className="monitor-history" aria-label="IMAP history">
      <div className="monitor-history-head">
        <strong>{search ? 'Search older mail on IMAP' : 'Older mail on IMAP'}</strong>
        {folders.length > 1 && (
          <select value={folderId} aria-label="IMAP folder" disabled={loading} onChange={(event) => { atEnd.current = false; setFolderId(event.target.value); }}>
            <option value="">{search ? 'All folders in this view' : 'Choose an IMAP folder'}</option>
            {folders.map((folder) => <option value={folder.id} key={folder.id}>{folder.monitorAccount} · {folder.path}</option>)}
          </select>
        )}
      </div>
      {targets.flatMap((folder) => {
        const result = results[folder.id];
        if (!result?.error && !result?.page?.items.length) return [];
        return [<div key={folder.id}>
          {targets.length > 1 && <h4>{folder.monitorAccount} · {folder.path}</h4>}
          {result.error && <p role="status">{result.error}</p>}
          {result.page && <HistoryRows folder={folder} page={result.page} />}
        </div>];
      })}
      {targets.length > 0 && !hasMore && !loading && !errors && targets.every(({ id }) => !results[id]?.page?.items.length)
        && <p className="dim">{search ? 'No older messages match.' : 'No older messages in this folder.'}</p>}
      <div ref={sentinel} />
      {loading && <p role="status">Loading IMAP history…</p>}
      {!loading && (hasMore || errors) && <button className="btn ghost small" onClick={() => void fetchMore(errors)}>
        {errors ? 'Retry IMAP history' : search && !targets.some(({ id }) => results[id]) ? 'Search IMAP' : 'Load older messages'}
      </button>}
    </section>
  );
}
