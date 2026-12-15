import { create } from 'zustand';

export interface ToastAction { label: string; run: () => void; linkStyle?: boolean }
export interface Toast { id: number; text: string; kind: 'info' | 'error'; action?: ToastAction }

let id = 0;

export const useToasts = create<{
  toasts: Toast[];
  push: (text: string, kind?: Toast['kind'], action?: ToastAction, ms?: number) => number;
  setText: (id: number, text: string, expired: boolean) => void;
  dismiss: (id: number) => void;
}>((set, get) => ({
  toasts: [],
  push: (text, kind = 'info', action, ms) => {
    const t = { id: ++id, text, kind, action };
    set({ toasts: [...get().toasts, t] });
    // undo toasts live 5 s (T1 F-16); errors linger a little longer
    setTimeout(() => get().dismiss(t.id), ms ?? (action ? 5000 : kind === 'error' ? 6000 : 3500));
    return t.id;
  },
  setText: (tid, text, expired) => set({ toasts: get().toasts.map((t) =>
    t.id === tid ? { ...t, text, action: expired ? undefined : t.action } : t) }),
  dismiss: (tid) => set({ toasts: get().toasts.filter((t) => t.id !== tid) }),
}));

export const toast = (text: string, kind: Toast['kind'] = 'info') => useToasts.getState().push(text, kind);

/** A toast with an Undo button (5 s). */
export const undoToast = (text: string, undo: () => void) =>
  useToasts.getState().push(text, 'info', { label: 'Undo', run: undo });

/** Show zero briefly at release and expire the Cancel action at the deadline. */
export function countdownToast(label: (secs: number) => string, remainingMs: number, cancel: () => void): void {
  const duration = Math.max(0, remainingMs);
  const deadline = performance.now() + duration;
  const state = useToasts.getState();
  const id = state.push(label(Math.ceil(duration / 1000)), 'info', duration > 0 ? {
    label: 'Cancel', linkStyle: true, run: () => { if (performance.now() < deadline) cancel(); },
  } : undefined, duration + 500);
  let previous = Math.ceil(duration / 1000);
  const timer = setInterval(() => {
    const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
    if (seconds !== previous) {
      state.setText(id, label(seconds), seconds === 0);
      previous = seconds;
    }
    if (seconds === 0 || !useToasts.getState().toasts.some((t) => t.id === id)) clearInterval(timer);
  }, 100);
}
