// Store của back-office: dữ liệu lấy từ backend (GET /api/backoffice/snapshot, cấu trúc ErpState), mọi thao tác ghi
// gọi endpoint nghiệp vụ qua `act()` rồi tải lại snapshot. Lỗi chặn (409 action_blocked) hiện thành hộp thoại.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { syncClock, type ErpState } from '@shared';
import { ApiFail, api, bo } from './api';

export interface ToastMsg { id: number; text: string; kind: 'info' | 'success' | 'warn' | 'danger' }
export interface BlockMsg { title: string; details: string[] }

type Snapshot = ErpState & { now: string; simulated: boolean };

interface StoreValue {
  state: ErpState;
  /** Gọi API ghi → tải lại snapshot. Trả kết quả, hoặc undefined nếu bị chặn / lỗi (đã hiện hộp thoại). */
  act<T>(fn: () => Promise<T>, okMsg?: string | ((r: T) => string | undefined)): Promise<T | undefined>;
  refresh(): Promise<void>;
  reset(): Promise<void>;
  toast(text: string, kind?: ToastMsg['kind']): void;
  toasts: ToastMsg[];
  block: BlockMsg | null;
  clearBlock(): void;
  tick: number;
  busy: boolean;
}

const Ctx = createContext<StoreValue | null>(null);
const POLL_MS = 15_000;
let toastSeq = 0;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ErpState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [block, setBlock] = useState<BlockMsg | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const toast = useCallback((text: string, kind: ToastMsg['kind'] = 'success') => {
    const id = ++toastSeq;
    setToasts(t => [...t, { id, text, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4200);
  }, []);

  const refresh = useCallback(async () => {
    const my = ++seq.current;
    try {
      const snap = await bo.get<Snapshot>('/snapshot');
      if (my !== seq.current) return; // đã có lần tải mới hơn
      syncClock(snap.now);
      setState(snap);
      setLoadError(null);
      setTick(t => t + 1);
    } catch (e) {
      if (my === seq.current) setLoadError((e as Error).message);
    }
  }, []);

  const showError = useCallback((e: unknown) => {
    if (e instanceof ApiFail) setBlock({ title: e.message, details: e.details });
    else { console.error(e); setBlock({ title: 'Lỗi không mong muốn', details: [String(e)] }); }
  }, []);

  const act = useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string | ((r: T) => string | undefined)) => {
    setBusy(true);
    try {
      const r = await fn();
      await refresh();
      const msg = typeof okMsg === 'function' ? okMsg(r) : okMsg;
      if (msg) toast(msg, 'success');
      return r;
    } catch (e) {
      showError(e);
      await refresh(); // một phần thao tác có thể đã ghi (vd phát hành hàng loạt)
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [refresh, showError, toast]);

  const reset = useCallback(async () => {
    await act(() => bo.post('/system/reset-demo'), 'Đã đặt lại dữ liệu demo');
  }, [act]);

  // Lần đầu + định kỳ: chạy tác vụ hệ thống (GIA-R5 / BG-R3) rồi tải lại – thấy cả thay đổi từ app tài xế / người khác.
  useEffect(() => {
    refresh();
    const h = setInterval(async () => {
      const r = await api<{ messages: string[] }>('POST', '/backoffice/system/tick').catch(() => null);
      r?.messages?.forEach(m => toast(m, 'warn'));
      refresh();
    }, POLL_MS);
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(h); window.removeEventListener('focus', onFocus); };
  }, [refresh, toast]);

  // Đồng hồ trên màn hình chạy theo giây giữa hai lần tải.
  useEffect(() => {
    const h = setInterval(() => setTick(t => t + 1), 30_000);
    return () => clearInterval(h);
  }, []);

  if (!state) {
    return (
      <div className="boot">
        {loadError
          ? <><b>Không tải được dữ liệu từ backend</b><span>{loadError}</span><button type="button" className="btn" onClick={refresh}>Thử lại</button></>
          : <span>Đang tải dữ liệu từ backend…</span>}
      </div>
    );
  }

  return (
    <Ctx.Provider value={{ state, act, refresh, reset, toast, toasts, block, clearBlock: () => setBlock(null), tick, busy }}>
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
