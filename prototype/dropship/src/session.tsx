// Phiên đăng nhập (demo: X-User-Id lưu localStorage), hồ sơ "me", thông báo nổi và hộp thoại lỗi nghiệp vụ.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, getUserId, setUserId, type Me } from './api';

export interface ToastMsg { id: number; text: string; kind: 'info' | 'success' | 'warn' | 'danger' }
export interface BlockMsg { title: string; details: string[] }

interface SessionValue {
  userId: string | null;
  me: Me | null;
  loadingMe: boolean;
  login(userId: string, me?: Me): void;
  logout(): void;
  refreshMe(): Promise<void>;
  setMe(me: Me): void;
  toast(text: string, kind?: ToastMsg['kind']): void;
  toasts: ToastMsg[];
  block: BlockMsg | null;
  showError(e: unknown): void;
  clearBlock(): void;
  /** Chạy lệnh gọi API; lỗi → hộp thoại (message + details). Trả undefined nếu lỗi. */
  act<T>(fn: () => Promise<T>, okMsg?: string | ((r: T) => string | undefined)): Promise<T | undefined>;
}

const Ctx = createContext<SessionValue | null>(null);
let seq = 0;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [userId, setUid] = useState<string | null>(getUserId);
  const [me, setMe] = useState<Me | null>(null);
  const [loadingMe, setLoadingMe] = useState(false);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [block, setBlock] = useState<BlockMsg | null>(null);

  const toast = useCallback((text: string, kind: ToastMsg['kind'] = 'success') => {
    const id = ++seq;
    setToasts(t => [...t, { id, text, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4200);
  }, []);

  const showError = useCallback((e: unknown) => {
    if (e instanceof ApiError) {
      const title = e.status === 409 ? e.message : e.status === 403 ? `Không có quyền: ${e.message}` : e.message;
      setBlock({ title, details: e.details });
    } else setBlock({ title: 'Có lỗi xảy ra', details: [String(e)] });
  }, []);

  const logout = useCallback(() => { setUserId(null); setUid(null); setMe(null); }, []);

  const refreshMe = useCallback(async () => {
    if (!getUserId()) return;
    setLoadingMe(true);
    try {
      setMe(await api.get<Me>('/dropship/me'));
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        showError(e);
        logout();
      } else showError(e);
    } finally { setLoadingMe(false); }
  }, [logout, showError]);

  const login = useCallback((id: string, m?: Me) => {
    setUserId(id);
    setUid(id);
    setMe(m ?? null);
  }, []);

  useEffect(() => { if (userId && !me) void refreshMe(); }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tab khác đổi người dùng → đồng bộ
  useEffect(() => {
    const on = () => { const id = getUserId(); if (id !== userId) { setUid(id); setMe(null); } };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, [userId]);

  const act = useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string | ((r: T) => string | undefined)) => {
    try {
      const r = await fn();
      const m = typeof okMsg === 'function' ? okMsg(r) : okMsg;
      if (m) toast(m);
      return r;
    } catch (e) {
      showError(e);
      return undefined;
    }
  }, [toast, showError]);

  return (
    <Ctx.Provider value={{ userId, me, loadingMe, login, logout, refreshMe, setMe, toast, toasts, block, showError, clearBlock: () => setBlock(null), act }}>
      {children}
    </Ctx.Provider>
  );
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('SessionProvider missing');
  return v;
}
