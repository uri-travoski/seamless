import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { LABEL_COLORS, type ApiLabel } from '@seamless/shared';
import { useMail } from '../state/mail.ts';
import { api } from '../api/client.ts';
import { toast } from '../toast.ts';

/** WCAG relative luminance → pick dark or white ink so label text stays readable
 *  on both pastel and saturated chips. */
function luminance(hex: string): number {
  const value = hex?.replace(/^#/, '') ?? '';
  const c = value.length === 3 ? value.replace(/./g, (digit) => digit + digit) : value;
  const chan = [0, 2, 4].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
}
export function readableTextOn(hex: string): string {
  return luminance(hex) > 0.179 ? '#000000' : '#ffffff';
}

type LabelLike = ApiLabel & { sort?: number };
const POP_W = 14 * 22 + 13 * 4 + 16; // 14 swatches + gaps + padding

/** Color dot that opens the shared palette on click and saves the picked color.
 *  The popover is position:fixed so it never clips inside scroll containers
 *  (settings panel, sidebar). Pass `stop` inside a clickable row to keep the
 *  dot from triggering the row's own click. */
export default function LabelColorPicker({ label, dotSize = 14, stop, className }: {
  label: LabelLike; dotSize?: number; stop?: boolean; className?: string;
}) {
  const refreshLabels = useMail((s) => s.refreshLabels);
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!anchor) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAnchor(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anchor]);

  const openAt = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 8 - POP_W));
    setAnchor({ left, top: r.bottom + 4 });
  };

  const changeColor = async (color: string) => {
    setAnchor(null);
    if (label.color === color) return;
    try {
      await api.put(`/api/labels/${label.id}`, {
        name: label.name, color, description: label.description, sort: label.sort ?? 0,
        keepDefault: !!label.keepDefault, retentionDays: label.retentionDays ?? null,
        protected: !!label.protected, autoMarkRead: !!label.autoMarkRead,
      });
      await refreshLabels();
    } catch (e: any) {
      toast(e?.message ?? 'Colour change failed', 'error');
    }
  };

  return (
    <span className={`label-color ${className ?? ''}`} style={{ display: 'inline-flex', flex: '0 0 auto' }}>
      <button className="label-dot dot-btn" style={{ background: label.color, width: dotSize, height: dotSize }}
        title="Change colour" aria-label={`Change colour for ${label.name}`}
        onClick={(e) => { if (stop) e.stopPropagation(); anchor ? setAnchor(null) : openAt(e.currentTarget); }} />
      {anchor && createPortal(
        <>
          <div className="color-pop-backdrop" style={{ zIndex: 210 }}
            onClick={(e) => { if (stop) e.stopPropagation(); setAnchor(null); }} />
          <div className="color-pop" style={{ position: 'fixed', left: anchor.left, top: anchor.top, zIndex: 211 }}>
            {LABEL_COLORS.map((c) => (
              <button key={c} className="swatch-mini" style={{ background: c }} title={c} aria-label={c}
                onClick={(e) => { if (stop) e.stopPropagation(); void changeColor(c); }} />
            ))}
          </div>
        </>,
        document.body,
      )}
    </span>
  );
}
