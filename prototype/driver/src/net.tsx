// Kết nối mạng (GN-R1, BR-UX-05): giả lập mất mạng + navigator.onLine; tự đồng bộ PGN chờ khi có mạng.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { nowISO, syncDelivery } from '@shared';
import { useStore } from './store';
import { ACTOR, myTrips } from './lib';

const KEY = 'vibeerp-driver-offline';

export type SyncState = 'offline' | 'sending' | 'ok';
interface NetValue { online: boolean; simulatedOffline: boolean; setSimulatedOffline(v: boolean): void; pending: string[]; sync: SyncState; lastSync?: string }
const Ctx = createContext<NetValue | null>(null);

export function NetProvider({ children }: { children: ReactNode }) {
  const { state, run, toast } = useStore();
  const [sim, setSim] = useState<boolean>(() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } });
  const [navOnline, setNavOnline] = useState(() => navigator.onLine);
  const [sending, setSending] = useState(false);
  const [lastSync, setLastSync] = useState<string>();
  const busy = useRef(false);

  useEffect(() => {
    const on = () => setNavOnline(true), off = () => setNavOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const online = navOnline && !sim;
  const tripReleaseIds = new Set(myTrips(state).flatMap(t => t.releaseIds));
  const pending = state.deliveries.filter(d => d.status === 'Đã ký – chờ đồng bộ' && tripReleaseIds.has(d.releaseId)).map(d => d.id);
  const pendingKey = pending.join(',');

  // tự đồng bộ khi có mạng trở lại
  useEffect(() => {
    if (!online || !pending.length || busy.current) return;
    busy.current = true;
    setSending(true);
    const h = setTimeout(() => {
      const nos: string[] = [];
      run(s => { for (const id of pending) { const g = syncDelivery(s, ACTOR, id, 0); nos.push(`${g.no} → ${g.status}`); } });
      busy.current = false;
      setSending(false);
      setLastSync(nowISO());
      toast(`Đã đồng bộ ${nos.length} phiếu giao nhận (${nos.join(', ')}). Hóa đơn nháp đã được tạo.`, 'success');
    }, 1400);
    return () => { clearTimeout(h); busy.current = false; setSending(false); };
  }, [online, pendingKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const setSimulatedOffline = (v: boolean) => {
    setSim(v);
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* bỏ qua */ }
    toast(v ? 'Đang giả lập mất mạng – dữ liệu sẽ lưu trên máy' : 'Đã có mạng trở lại', 'info');
  };
  const sync: SyncState = !online ? 'offline' : sending || pending.length ? 'sending' : 'ok';
  return <Ctx.Provider value={{ online, simulatedOffline: sim, setSimulatedOffline, pending, sync, lastSync }}>{children}</Ctx.Provider>;
}
export function useNet() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useNet ngoài NetProvider');
  return v;
}
