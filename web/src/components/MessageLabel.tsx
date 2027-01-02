import type { CSSProperties, ReactNode } from 'react';
import type { ApiLabel } from '@seamless/shared';

export default function MessageLabel({ label, children }: { label: ApiLabel; children?: ReactNode }) {
  return <span className="chip message-label" title={label.name} style={{ '--label-color': label.color } as CSSProperties}>
    {label.name}{children}
  </span>;
}
