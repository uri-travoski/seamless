/** "?" cheatsheet for the Gmail-compatible shortcuts (T1 F-16). */
import { useEffect } from 'react';
import { useSession } from '../state/session.ts';
import { CloseIcon } from '../icons.tsx';

export const SHORTCUTS: [string, string][][] = [
  [
    ['j / k', 'Older / newer message'],
    ['o or Enter', 'Open message'],
    ['u', 'Back to the list'],
    ['x', 'Toggle selection'],
    ['* a / * n', 'Select loaded messages / clear selection'],
    ['* r / * u', 'Select read / unread messages'],
    ['* s / * t', 'Select starred / unstarred messages'],
    ['/', 'Search'],
    ['c', 'Compose'],
    ['?', 'This cheatsheet'],
  ],
  [
    ['e', 'Archive'],
    ['#', 'Delete'],
    ['!', 'Report spam'],
    ['s', 'Star / unstar'],
    ['Shift+I / Shift+U', 'Mark read / unread'],
    ['b', 'Snooze'],
    ['l', 'Label'],
    ['v', 'Move to'],
  ],
  [
    ['r / a / f', 'Reply / reply all / forward'],
    ['g i / g s', 'Inbox / Starred'],
    ['g b / g t / g d', 'Snoozed / Sent / Drafts'],
    ['g u', 'Unified mailbox'],
    ['g w / g p / g x', 'Work / Personal / Disposable'],
    ['F8', 'Toggle reading focus'],
    ['Ctrl+K', 'Find mail, contacts, settings and actions'],
    ['Ctrl+Shift+K', 'Switch mailbox (type to filter)'],
  ],
];

export default function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const enabled = useSession((s) => s.settings.shortcuts);
  const save = useSession((s) => s.saveSettings);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal small shortcuts-modal" role="dialog" aria-label="Keyboard shortcuts">
        <div className="modal-title">Keyboard shortcuts<button className="icon-btn" onClick={onClose} aria-label="Close"><CloseIcon /></button></div>
        <div className="modal-body">
          <label className="checkbox-line">
            <input type="checkbox" checked={enabled} onChange={(e) => save({ shortcuts: e.target.checked })} />
            Keyboard shortcuts on
          </label>
          <div className="shortcut-grid">
            {SHORTCUTS.map((col, i) => (
              <dl key={i}>
                {col.map(([k, d]) => (
                  <div key={k} className="shortcut-row"><dt>{k.split(' / ').map((p, j) => <span key={j}>{j > 0 && ' / '}<kbd>{p}</kbd></span>)}</dt><dd>{d}</dd></div>
                ))}
              </dl>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
