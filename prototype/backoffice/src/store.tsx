// Store dùng chung cho app: giữ ErpState, lưu localStorage, đồng bộ giữa các tab (cùng origin),
// chạy lệnh nghiệp vụ qua `run()` – lỗi chặn (ActionError) hiện thành hộp thoại.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActionError, createSeed, SEED_VERSION, systemTick, reloadClock, resetClock, CLOCK_STORAGE_KEY, type ErpState,
} from '@shared';

export const STATE_KEY = `vibeerp-state-v${SEED_VERSION}`;

export interface ToastMsg { id: number; text: string; kind: 'info' | 'success' | 'warn' | 'danger' }
export interface BlockMsg { title: string; details: string[] }

interface StoreValue {
  state: ErpState;
  /** Clone state → chạy fn → lưu. Trả về kết quả, hoặc undefined nếu bị chặn. */
  run<T>(fn: (draft: ErpState) => T, okMsg?: string | ((r: T) => string | undefined)): T | undefined;
  reset(): void;
  toast(text: string, kind?: ToastMsg['kind']): void;
  toasts: ToastMsg[];
  block: BlockMsg | null;
  clearBlock(): void;
  tick: number;
}

const Ctx = createContext<StoreValue | null>(null);

function load(): ErpState {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as ErpState;
      if (s.version === SEED_VERSION) return s;
    }
  } catch { /* dữ liệu hỏng → tạo lại */ }
  const s = createSeed();
  save(s);
  return s;
}
function save(s: ErpState) {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch { /* đầy bộ nhớ – bỏ qua */ }
}

let toastSeq = 0;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ErpState>(load);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [block, setBlock] = useState<BlockMsg | null>(null);
  const [tick, setTick] = useState(0);

  const toast = useCallback((text: string, kind: ToastMsg['kind'] = 'success') => {
    const id = ++toastSeq;
    setToasts(t => [...t, { id, text, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4200);
  }, []);

  const commit = useCallback((next: ErpState) => { stateRef.current = next; setState(next); save(next); }, []);

  const run = useCallback(<T,>(fn: (draft: ErpState) => T, okMsg?: string | ((r: T) => string | undefined)) => {
    const draft = structuredClone(stateRef.current);
    try {
      const r = fn(draft);
      commit(draft);
      const msg = typeof okMsg === 'function' ? okMsg(r) : okMsg;
      if (msg) toast(msg, 'success');
      return r;
    } catch (e) {
      if (e instanceof ActionError) setBlock({ title: e.message, details: e.details });
      else { console.error(e); setBlock({ title: 'Lỗi không mong muốn', details: [String(e)] }); }
      return undefined;
    }
  }, [commit, toast]);

  const reset = useCallback(() => {
    resetClock();
    const s = createSeed();
    commit(s);
    toast('Đã đặt lại dữ liệu demo', 'info');
  }, [commit, toast]);

  // đồng bộ giữa các tab cùng origin
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STATE_KEY && e.newValue) {
        try { const s = JSON.parse(e.newValue) as ErpState; stateRef.current = s; setState(s); } catch { /* bỏ qua */ }
      }
      if (e.key === CLOCK_STORAGE_KEY) { reloadClock(); setTick(t => t + 1); }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // nhịp hệ thống: cập nhật đồng hồ, chạy GIA-R5 / BG-R3
  useEffect(() => {
    const runTick = () => {
      setTick(t => t + 1);
      const draft = structuredClone(stateRef.current);
      const msg = systemTick(draft);
      if (msg) { commit(draft); toast(msg, 'warn'); }
    };
    runTick();
    const h = setInterval(runTick, 15_000);
    return () => clearInterval(h);
  }, [commit, toast]);

  return (
    <Ctx.Provider value={{ state, run, reset, toast, toasts, block, clearBlock: () => setBlock(null), tick }}>
      {children}
    </Ctx.Provider>
  );
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore ngoài StoreProvider');
  return v;
}
/** Buộc render lại định kỳ (đồng hồ, SLA) */
export function useTick() { return useStore().tick; }
