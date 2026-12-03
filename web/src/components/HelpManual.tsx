import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.ts';
import { BackIcon } from '../icons.tsx';
import { navigate } from '../router.ts';

/** Tiny markdown subset renderer: headings, bold, code, links, lists, paragraphs. */
function mdToHtml(md: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*]+)\*/g, '<i>$1</i>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" loading="lazy" />')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, href: string) => {
      const chapter = href.match(/^(?:\.\/)?([a-z0-9-]+)\.md(?:#(.*))?$/i);
      if (chapter) return `<a href="/help/${chapter[1]}${chapter[2] ? '#' + encodeURIComponent(chapter[2]) : ''}">${label}</a>`;
      const safeHref = /^(?:https?:\/\/|\/(?!\/))/.test(href) ? href.replaceAll('"', '&quot;') : '#';
      return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inList: '' | 'ul' | 'ol' = ''; let para: string[] = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (inList) { out.push(`</${inList}>`); inList = ''; } };
  let table: string[][] | null = null;
  const flushTable = () => {
    if (!table) return;
    const [head, ...rows] = table;
    out.push(`<table class="help-table"><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
      rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    table = null;
  };
  for (const line of lines) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushPara(); flushList();
      const cells = line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
      if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue; // the |---|---| divider
      (table ??= []).push(cells);
      continue;
    }
    flushTable();
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) { flushPara(); flushList(); out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`); continue; }
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    const li = ul ?? ol;
    if (li) {
      const kind = ul ? 'ul' : 'ol';
      flushPara();
      if (inList !== kind) { flushList(); out.push(`<${kind}>`); inList = kind; }
      out.push(`<li>${inline(li[1])}</li>`); continue;
    }
    if (line.trim() === '') { flushPara(); flushList(); continue; }
    para.push(line.trim());
  }
  flushPara(); flushList(); flushTable();
  return out.join('\n');
}

export default function HelpManual({ chapter }: { chapter?: string }) {
  const [pages, setPages] = useState<{ id: string; title: string }[]>([]);
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<{ query: string; results: { id: string; title: string; snippet: string }[]; failed?: boolean }>();
  const content = useRef<HTMLElement>(null);
  const term = query.trim();
  const page = pages.find((entry) => entry.id === chapter) ?? pages[0];

  useEffect(() => {
    void api.get<{ id: string; title: string }[]>('/api/help')
      .then((entries) => { setPages(entries); if (!entries.length) setError('The manual is unavailable.'); })
      .catch(() => setError('The manual could not be loaded.'));
  }, []);

  useEffect(() => {
    if (!page) return;
    const controller = new AbortController();
    document.title = `${page.title} | Seamless Help`;
    setHtml('');
    setError('');
    void fetch(`/api/help/${page.id}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('The chapter could not be loaded.');
        return response.text();
      })
      .then((md) => setHtml(mdToHtml(md)))
      .catch(() => { if (!controller.signal.aborted) setError('The chapter could not be loaded.'); });
    return () => controller.abort();
  }, [page]);

  useEffect(() => {
    if (!term) {
      setSearch(undefined);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`/api/help/search?q=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error('Manual search failed.');
          return response.json();
        })
        .then((results) => { if (!controller.signal.aborted) setSearch({ query: term, results }); })
        .catch(() => {
          if (!controller.signal.aborted) setSearch({ query: term, results: [], failed: true });
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [term]);

  function openChapter(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setQuery('');
    content.current?.scrollTo(0, 0);
    navigate({ page: 'help', chapter: id });
  }

  return (
    <div className="help-manual">
      <header className="help-manual-header">
        <h1>Seamless Help &amp; manual</h1>
        <a className="btn" href="/"><BackIcon size={16} /> Back to mail</a>
      </header>
      <div className="help-manual-search" role="search" aria-label="Help manual">
        <label htmlFor="manual-search">Search the manual</label>
        <input id="manual-search" type="search" value={query} maxLength={160}
          onChange={(event) => setQuery(event.target.value)} />
        {query && <button className="btn" type="button" onClick={() => setQuery('')}>Clear</button>}
      </div>
      <div className="help-manual-layout">
        <nav className="settings-nav" aria-label="Manual chapters">
          {pages.map((entry) => (
            <a key={entry.id} href={`/help/${entry.id}`} className={`side-item ${page?.id === entry.id ? 'active' : ''}`}
              aria-current={page?.id === entry.id ? 'page' : undefined}
              onClick={(event) => openChapter(event, entry.id)}>
              <span className="name">{entry.title}</span>
            </a>
          ))}
        </nav>
        <main className="settings-content help-content" key={page?.id} ref={content}>
          {term ? (
            <>
              <h2>Search results</h2>
              <p role="status">{search?.query !== term ? 'Searching…'
                : search.failed ? 'The manual could not be searched. Clear the search and try again.'
                  : search.results.length === 0 ? 'No matching chapters.'
                    : `${search.results.length} matching ${search.results.length === 1 ? 'chapter' : 'chapters'}.`}</p>
              {search?.query === term && search.results.length > 0 && (
                <ul className="help-search-results">
                  {search.results.map((result) => (
                    <li key={result.id}>
                      <a href={`/help/${result.id}`} onClick={(event) => openChapter(event, result.id)}>{result.title}</a>
                      {result.snippet && <p>{result.snippet}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : error ? <p role="alert">{error}</p> : html
            ? <div dangerouslySetInnerHTML={{ __html: html }} />
            : <p role="status">Loading manual…</p>}
        </main>
      </div>
    </div>
  );
}
