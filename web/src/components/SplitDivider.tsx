import { useLayoutEffect, useRef, useState } from 'react';

const key = 'mail.split.width';
const initial = 305;

export default function SplitDivider() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => Number(localStorage.getItem(key)) || initial);
  const [max, setMax] = useState(600);
  const actual = Math.max(280, Math.min(width, max));
  useLayoutEffect(() => {
    const node = ref.current!;
    const main = node.parentElement!;
    const sidebar = main.querySelector('.sidebar')!;
    const measure = () => setMax(Math.max(280, Math.min(600, main.clientWidth - sidebar.clientWidth - 470)));
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    observer.observe(sidebar);
    measure();
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const list = ref.current!.previousElementSibling as HTMLElement;
    list.style.setProperty('--split-width', actual + 'px');
    return () => { list.style.removeProperty('--split-width'); };
  }, [actual]);
  const resize = (px: number) => {
    const value = Math.round(Math.max(280, Math.min(max, px)));
    setWidth(value);
    localStorage.setItem(key, String(value));
  };
  return <div ref={ref} className="split-divider" role="separator" tabIndex={0} aria-label="Inbox width"
    aria-orientation="vertical" aria-valuemin={280} aria-valuemax={max} aria-valuenow={actual}
    onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId))
      resize(e.clientX - e.currentTarget.previousElementSibling!.getBoundingClientRect().left); }}
    onDoubleClick={() => resize(initial)}
    onKeyDown={e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      resize(actual + (e.key === 'ArrowLeft' ? -16 : 16));
    }} />;
}
