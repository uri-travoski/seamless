import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { helpHeadingId } from '@seamless/shared';
import { BookOpen, MagnifyingGlass, List, ArrowRight, X } from '@phosphor-icons/react';
import { api } from '../api/client.ts';
import { BackIcon } from '../icons.tsx';
import { navigate } from '../router.ts';

/** Tiny markdown subset renderer: headings, bold, code, links, lists, paragraphs. */
function renderManual(md: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inline = (s: string) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*]+)\*/g, '<i>$1</i>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt: string, url: string) => /^(?:https?:\/\/|\/(?!\/))/.test(url)
      ? `<img src="${url}" alt="${alt}" loading="lazy" />` : alt)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, href: string) => {
      const chapter = href.match(/^(?:\.\/)?([a-z0-9-]+)\.md(?:#(.*))?$/i);
      if (chapter) return `<a href="/help/${chapter[1]}${chapter[2] ? '#' + encodeURIComponent(chapter[2]) : ''}">${label}</a>`;
      if (href.startsWith('#')) return `<a href="${href}">${label}</a>`;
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
    out.push(`<div class="help-table-scroll"><table class="help-table"><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
      rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    table = null;
  };
  let code: string[] | null = null;
  const headings: { id: string; title: string; depth: number }[] = [];
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (code) { out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); code = null; }
      else { flushPara(); flushList(); flushTable(); code = []; }
      continue;
    }
    if (code) { code.push(line); continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushPara(); flushList();
      const cells = line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
      if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue; // the |---|---| divider
      (table ??= []).push(cells);
      continue;
    }
    flushTable();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushPara(); flushList();
      const depth = h[1]!.length;
      const id = helpHeadingId(h[2]!);
      if (depth === 1) continue; // The page shell renders the chapter title.
      headings.push({ id, title: h[2]!.replace(/[*`]/g, ''), depth });
      out.push(`<h${depth} id="${id}" tabindex="-1">${inline(h[2]!)}</h${depth}>`);
      continue;
    }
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
  if (code) out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
  return { html: out.join('\n'), headings };
}

type Page = { id: string; title: string };
type SearchResult = Page & { snippet: string; section?: string; anchor?: string };

const groups = [
  { name: 'Getting started', chapters: ['01', '35', '05', '25', '28', '24', '09'] },
  { name: 'Read and organise', chapters: ['02', '03', '04', '19', '26', '14', '27'] },
  { name: 'Viewer and storage', chapters: ['30', '11', '17', '34'] },
  { name: 'Automation and teams', chapters: ['06', '07', '16', '18', '20', '21'] },
  { name: 'Devices and contacts', chapters: ['08', '32', '33'] },
  { name: 'Security and support', chapters: ['10', '12', '13', '15', '22', '23', '29', '31'] },
];

const featured = [
  { id: '30-viewing-old-mail', title: 'Back up mail with Viewer', text: 'Connect read-only IMAP, import Gmail Takeout, or recover an archive.' },
  { id: '35-docker-startup-storage', title: 'Run Seamless with Docker', text: 'Start either app and connect it to an existing storage bucket.' },
  { id: '03-searching', title: 'Find email', text: 'Search folders and labels, combine filters, and save smart views.' },
];

function Highlight({ text, query }: { text: string; query: string }) {
  const terms = query.split(/\s+/).filter((term) => term.length >= 3 || /\d/.test(term));
  if (!terms.length) return <>{text}</>;
  const pattern = terms.sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const pieces = text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${pattern})`, 'giu'));
  return <>{pieces.map((piece, i) => i % 2 ? <mark key={i}>{piece}</mark> : piece)}</>;
}

export default function HelpManual({ chapter }: { chapter?: string }) {
  const [pages, setPages] = useState<Page[]>([]);
  const [article, setArticle] = useState<ReturnType<typeof renderManual> & { id: string }>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [browse, setBrowse] = useState(false);
  const [search, setSearch] = useState<{ query: string; results: SearchResult[]; failed?: boolean }>();
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLElement>(null);
  const term = query.trim();
  const page = pages.find((entry) => entry.id === (chapter ?? '00-index'));
  const overview = page?.id === '00-index';
  const headings = article?.headings.filter(({ depth }) => depth <= 3) ?? [];
  const sections = groups.map(({ name, chapters }) => ({
    name, pages: chapters.flatMap((prefix) => pages.filter(({ id }) => id.startsWith(`${prefix}-`))),
  }));
  const ungrouped = pages.filter(({ id }) => id !== '00-index' && !sections.some((section) => section.pages.some((p) => p.id === id)));
  if (ungrouped.length) sections.push({ name: 'More topics', pages: ungrouped });

  useEffect(() => {
    let active = true;
    void api.get<Page[]>('/api/help').then((entries) => {
      if (!active) return;
      setPages(entries);
      if (!entries.length) setError('The manual is unavailable.');
    }).catch(() => { if (active) setError('The manual could not be loaded.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!page) return;
    const controller = new AbortController();
    document.title = `${page.title} | Seamless Help`;
    setError('');
    void fetch(`/api/help/${page.id}`, { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error('The chapter could not be loaded.');
      return response.text();
    }).then((markdown) => {
      if (!controller.signal.aborted) setArticle({ id: page.id, ...renderManual(markdown) });
    }).catch(() => { if (!controller.signal.aborted) setError('The chapter could not be loaded.'); });
    return () => controller.abort();
  }, [page]);

  useEffect(() => {
    if (!term) { setSearch(undefined); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`/api/help/search?q=${encodeURIComponent(term)}`, { signal: controller.signal }).then((response) => {
        if (!response.ok) throw new Error('Manual search failed.');
        return response.json() as Promise<SearchResult[]>;
      }).then((results) => {
        if (!controller.signal.aborted) setSearch({ query: term, results });
      }).catch(() => {
        if (!controller.signal.aborted) setSearch({ query: term, results: [], failed: true });
      });
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !target?.closest('input, textarea, select, [contenteditable]')) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  function jumpToHash() {
    const anchor = location.hash.slice(1);
    if (!anchor) return;
    try { document.getElementById(decodeURIComponent(anchor))?.scrollIntoView(); }
    catch { /* An invalid hash does not prevent reading the chapter. */ }
  }

  useEffect(() => {
    if (!term && page && article?.id === page.id) jumpToHash();
  }, [article, page, term]);

  function openChapter(event: MouseEvent, href: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    setQuery('');
    setBrowse(false);
    navigate(href);
    if (!href.includes('#')) scroller.current?.scrollTo(0, 0);
    else if (!term) requestAnimationFrame(jumpToHash);
    content.current?.focus({ preventScroll: true });
  }

  const chapterHref = (id: string, anchor?: string) => `/help/${id}${anchor ? '#' + encodeURIComponent(anchor) : ''}`;
  const chapterLinks = sections.flatMap((section) => section.pages);
  const chapterIndex = chapterLinks.findIndex(({ id }) => id === page?.id);
  const neighbors = chapterIndex >= 0
    ? [chapterLinks[chapterIndex - 1], chapterLinks[chapterIndex + 1]] : [];

  return (
    <div className="help-manual" ref={scroller}>
      <a className="help-skip" href="#help-main">Skip to article</a>
      <header className="help-manual-header">
        <div className="help-topbar">
          <a className="help-brand" href="/help" onClick={(event) => openChapter(event, '/help')}>
            <BookOpen size={23} weight="duotone" /><span>Seamless Help</span>
          </a>
          <div className="help-manual-search" role="search" aria-label="Help manual">
            <MagnifyingGlass size={18} />
            <input id="manual-search" ref={input} aria-label="Search the manual" type="search" placeholder="Search the manual" value={query} maxLength={160}
              onChange={(event) => { setQuery(event.target.value); scroller.current?.scrollTo(0, 0); }}
              onKeyDown={(event) => { if (event.key === 'Escape') setQuery(''); }} />
            {query ? <button type="button" className="help-clear" aria-label="Clear search" onClick={() => { setQuery(''); input.current?.focus(); }}><X size={16} /></button>
              : <kbd aria-hidden="true">/</kbd>}
          </div>
          <a className="help-back" href="/"><BackIcon size={16} /> <span>Back to mail</span></a>
        </div>
      </header>

      <div className="help-manual-layout">
        <div className="help-navigation">
          <button type="button" className="help-browse" aria-controls="help-chapters" aria-expanded={browse} onClick={() => setBrowse(!browse)}>
            <List size={18} /> Browse chapters
          </button>
          <nav id="help-chapters" className={browse ? 'expanded' : ''} aria-label="Manual chapters">
            <a className="help-chapter" aria-current={overview ? 'page' : undefined} href="/help" onClick={(event) => openChapter(event, '/help')}>Overview</a>
            {sections.filter((section) => section.pages.length).map((section) => (
              <section key={section.name} className="help-chapter-group">
                <h2>{section.name}</h2>
                {section.pages.map((entry) => (
                  <a key={entry.id} className="help-chapter" href={chapterHref(entry.id)} aria-current={page?.id === entry.id ? 'page' : undefined}
                    onClick={(event) => openChapter(event, chapterHref(entry.id))}>{entry.title}</a>
                ))}
              </section>
            ))}
          </nav>
        </div>

        <main id="help-main" ref={content} tabIndex={-1} className="help-content">
          {term ? <section className="help-search-page">
            <h1>Search results</h1>
            <p className="help-status" role="status">{search?.query !== term ? 'Searching…'
              : search.failed ? 'Search couldn’t load. Try again.'
                : search.results.length === 0 ? `No results for “${term}”. Try a shorter query.`
                  : `${search.results.length} ${search.results.length === 1 ? 'result' : 'results'} for “${term}”`}</p>
            {search?.query === term && search.results.length > 0 && (
              <ul className="help-search-results">
                {search.results.map((result) => {
                  const href = chapterHref(result.id, result.anchor);
                  return <li key={result.id}>
                    <a href={href} onClick={(event) => openChapter(event, href)}>{result.title}<ArrowRight size={16} aria-hidden="true" /></a>
                    {result.section && <div className="help-result-section"><Highlight text={result.section} query={term} /></div>}
                    {result.snippet && <p><Highlight text={result.snippet} query={term} /></p>}
                  </li>;
                })}
              </ul>
            )}
          </section> : error ? <p role="alert">{error}</p> : !page && pages.length ? <p role="alert">Chapter not found. Choose a topic from the manual.</p> :
            article && article.id === page?.id ? <>
              <h1>{overview ? 'How can we help?' : page.title}</h1>
              {overview && <section className="help-featured" aria-label="Common tasks">
                {featured.map(({ id, title, text }) => (
                  <a key={id} href={chapterHref(id)} onClick={(event) => openChapter(event, chapterHref(id))}>
                    <strong>{title} <ArrowRight size={16} /></strong><span>{text}</span>
                  </a>
                ))}
              </section>}
              <article className="help-article" onClick={(event) => {
                const target = event.target instanceof Element && event.target.closest('a');
                const href = target && target.getAttribute('href');
                if (href && href.startsWith('/help/')) openChapter(event, href);
              }} dangerouslySetInnerHTML={{ __html: article.html }} />
              {neighbors.some(Boolean) && <nav className="help-neighbors" aria-label="Adjacent chapters">
                {neighbors.map((entry, index) => entry ? <a key={entry.id} href={chapterHref(entry.id)} onClick={(event) => openChapter(event, chapterHref(entry.id))}>
                  <span>{index === 0 ? 'Previous' : 'Next'}</span>{entry.title}
                </a> : <span key={index} />)}
              </nav>}
            </> : <p role="status">Loading manual…</p>}
        </main>

        {!term && page && article?.id === page.id && headings.length > 0 && <aside className="help-outline">
          <nav aria-label="On this page">
            <h2>On this page</h2>
            {headings.map(({ id, title, depth }) => <a key={id} href={`#${id}`} className={depth === 3 ? 'subheading' : undefined}>{title}</a>)}
          </nav>
        </aside>}
      </div>
    </div>
  );
}
