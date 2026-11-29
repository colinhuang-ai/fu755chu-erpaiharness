// Phiên đăng nhập demo: chọn người dùng để xem theo vai trò. Phân quyền theo mục 14.
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { Actor, Role, User } from '@shared';
import { useStore } from './store';

const KEY = 'vibeerp-bo-user';

export type Perm =
  | 'sales.edit' | 'sales.approve' | 'customer.lock' | 'dispatch' | 'trip.accept' | 'warehouse.export'
  | 'delivery.view' | 'claim.handle' | 'loss.handle' | 'invoice.issue' | 'cash.allocate' | 'cash.receipt'
  | 'debt.view' | 'debt.viewAll' | 'journal.view' | 'pipeline.view' | 'tracking.view';

const PERMS: Record<Role, Perm[]> = {
  NVKD: ['sales.edit', 'claim.handle', 'debt.view', 'delivery.view'],
  TPKD: ['sales.edit', 'sales.approve', 'claim.handle', 'debt.view', 'debt.viewAll', 'pipeline.view', 'tracking.view', 'delivery.view'],
  GD: ['sales.approve', 'customer.lock', 'debt.view', 'debt.viewAll', 'pipeline.view', 'tracking.view', 'loss.handle', 'journal.view', 'delivery.view'],
  DIEUDO: ['dispatch', 'delivery.view', 'claim.handle', 'tracking.view'],
  THUKHO: ['warehouse.export', 'loss.handle', 'delivery.view'],
  TAIXE: ['trip.accept'],
  KTBH: ['invoice.issue', 'debt.view', 'debt.viewAll', 'journal.view'],
  KTCN: ['cash.allocate', 'debt.view', 'debt.viewAll', 'journal.view'],
  THUQUY: ['cash.receipt'],
  KTT: ['invoice.issue', 'cash.allocate', 'customer.lock', 'debt.view', 'debt.viewAll', 'journal.view', 'loss.handle'],
};

export const can = (role: Role, p: Perm) => PERMS[role].includes(p);

interface SessionValue { user: User; actor: Actor; setUserId(id: string): void; can(p: Perm): boolean }
const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const { state } = useStore();
  const staff = state.users.filter(u => u.role !== 'TAIXE');
  const [userId, setUserIdState] = useState<string>(() => {
    try { return localStorage.getItem(KEY) ?? 'u-an'; } catch { return 'u-an'; }
  });
  const user = staff.find(u => u.id === userId) ?? staff[0];
  const setUserId = (id: string) => { setUserIdState(id); try { localStorage.setItem(KEY, id); } catch { /* bỏ qua */ } };
  return (
    <Ctx.Provider value={{ user, actor: { id: user.id, role: user.role }, setUserId, can: p => can(user.role, p) }}>
      {children}
    </Ctx.Provider>
  );
}
export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession ngoài SessionProvider');
  return v;
}

/** Trang chủ mặc định theo vai trò */
export const HOME: Record<Role, string> = {
  NVKD: '/sales', TPKD: '/approvals', GD: '/pipeline', DIEUDO: '/dispatch', THUKHO: '/warehouse', TAIXE: '/sales',
  KTBH: '/invoices', KTCN: '/bank', THUQUY: '/bank', KTT: '/invoices',
};

/** NV KD chỉ thấy khách mình phụ trách (mục 14) */
export function useVisibleCustomerIds(): Set<string> {
  const { state } = useStore();
  const { user } = useSession();
  if (user.role === 'NVKD') return new Set(state.customers.filter(c => c.salesRepId === user.id).map(c => c.id));
  return new Set(state.customers.map(c => c.id));
}
