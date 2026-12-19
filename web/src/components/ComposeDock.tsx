import { lazy, Suspense, useEffect, useState } from 'react';
import { useMail } from '../state/mail.ts';
import { useRouter } from '../router.ts';
import { useCompose } from '../state/compose.ts';
import { useAsk } from '../state/templates.ts';

// TipTap is heavy; load it only when a compose window opens
export const ComposeWindow = lazy(() => import('./ComposeWindow.tsx'));

/** Answers for a template's {{?Question}} placeholders. */
function AskDialog() {
  const { questions, title, resolve } = useAsk();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  useEffect(() => { setAnswers({}); }, [questions]);
  if (!questions || !resolve) return null;
  const done = (ok: boolean) => { resolve(ok ? answers : null); useAsk.setState({ questions: null, resolve: null }); };
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) done(false); }}>
      <div className="modal small" role="dialog" aria-label="Fill in the template">
        <div className="modal-title">{title}</div>
        <form className="modal-body" onSubmit={(e) => { e.preventDefault(); done(true); }}>
          {questions.map((q, i) => (
            <div className="field" key={q}>
              <label>{q}</label>
              <input className="text-input" autoFocus={i === 0} value={answers[q] ?? ''} onChange={(e) => setAnswers({ ...answers, [q]: e.target.value })} />
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn primary" type="submit">Insert</button>
            <button className="btn ghost" type="button" onClick={() => done(false)}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ComposeDock() {
  const windows = useCompose((s) => s.windows);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 600px)').matches);
  const [picked, setPicked] = useState('');
  useEffect(() => {
    const query = window.matchMedia('(max-width: 600px)');
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const selected = useMail((s) => s.selectedId ? s.emails[s.selectedId] : undefined);
  const route = useRouter((state) => state.route);
  const thread = selected && route.page === 'mail' && route.folder !== 'templates'
    ? `${selected.accountId}:${selected.threadId}` : undefined;
  const floating = windows.filter((draft) => !draft.inlineThread || draft.inlineThread !== thread);
  const newest = floating.at(-1);
  const active = floating.find((draft) => draft.key === picked) ?? newest;
  // A newly opened composer should take focus on phones.
  useEffect(() => { setPicked(''); }, [newest?.key]);
  return (
    <>
      <AskDialog />
      {floating.length > 0 && (
        <div className="compose-dock">
          {narrow && floating.length > 1 && <select className="text-input compose-dock-picker"
            aria-label="Open composer" value={active?.key} onChange={(event) => setPicked(event.target.value)}>
            {floating.map((draft) => <option key={draft.key} value={draft.key}>{draft.subject || 'New message'}</option>)}
          </select>}
          <Suspense fallback={null}>
            {floating.map((w) => <div className="compose-dock-window" key={w.key} hidden={narrow && w.key !== active?.key}>
              <ComposeWindow draft={w} />
            </div>)}
          </Suspense>
        </div>
      )}
    </>
  );
}
