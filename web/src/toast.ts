import { create } from 'zustand';

export interface ToastAction { label: string; run: () => void; linkStyle?: boolean; keepOpen?: boolean }
export interface Toast { id: number; text: string; kind: 'info' | 'error'; action?: ToastAction; extraAction?: ToastAction; progress?: number; busy?: boolean }

let id = 0;

export const useToasts = create<{
  toasts: Toast[];
  push: (text: string, kind?: Toast['kind'], action?: ToastAction, ms?: number) => number;
  update: (id: number, patch: Partial<Omit<Toast, 'id'>>) => void;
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
  update: (tid, patch) => set({ toasts: get().toasts.map((t) => t.id === tid ? { ...t, ...patch } : t) }),
  dismiss: (tid) => set({ toasts: get().toasts.filter((t) => t.id !== tid) }),
}));

export const toast = (text: string, kind: Toast['kind'] = 'info') => useToasts.getState().push(text, kind);

/** A toast with an Undo button (5 s). */
export const undoToast = (text: string, undo: () => void) =>
  useToasts.getState().push(text, 'info', { label: 'Undo', run: undo });

/** Show zero briefly at release and expire the Cancel action at the deadline. */
export function countdownToast(label: (secs: number) => string, remainingMs: number, cancel: () => Promise<boolean>, sendNow: () => Promise<boolean>): void {
  const duration = Math.max(0, remainingMs);
  const deadline = performance.now() + duration;
  const state = useToasts.getState();
  const id = state.push(label(Math.ceil(duration / 1000)), 'info', undefined, duration + 500);
  let busy = false;
  const act = (run: () => Promise<boolean>) => () => {
    if (busy || performance.now() >= deadline) return;
    busy = true;
    state.update(id, { busy: true });
    void run().then((done) => {
      if (done) state.dismiss(id);
    }).finally(() => {
      busy = false;
      state.update(id, { busy: false });
    });
  };
  if (duration > 0) state.update(id, {
    action: { label: 'Cancel send', linkStyle: true, keepOpen: true, run: act(cancel) },
    extraAction: { label: 'Send now', keepOpen: true, run: act(sendNow) },
    progress: 1,
  });
  const timer = setInterval(() => {
    if (!useToasts.getState().toasts.some((t) => t.id === id)) {
      clearInterval(timer);
      return;
    }
    const remaining = Math.max(0, deadline - performance.now());
    const seconds = Math.ceil(remaining / 1000);
    state.update(id, {
      text: label(seconds),
      progress: duration ? remaining / duration : 0,
      ...(seconds === 0 ? { action: undefined, extraAction: undefined } : {}),
    });
    if (seconds === 0) clearInterval(timer);
  }, 100);
}
