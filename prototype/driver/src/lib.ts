// Tiện ích nghiệp vụ phía tài xế.
import { byId, customer, fmtDate, nowISO, isSameDay, type Actor, type ErpState, type ReleaseOrder, type Trip } from '@shared';

export const DRIVER_ID = 'd127';
export const ACTOR: Actor = { id: 'u-tx127', role: 'TAIXE' };

export const me = (s: ErpState) => byId(s.drivers, DRIVER_ID)!;
export const myTrips = (s: ErpState) => s.trips.filter(t => t.driverId === DRIVER_ID);
export const releasesOf = (s: ErpState, t: Trip) => t.releaseIds.map(id => byId(s.releases, id)!).filter(Boolean);

export type Stage = 'Chờ nhận' | 'Đã nhận' | 'Đang xuất' | 'Chờ khởi hành' | 'Đang giao' | 'Hoàn tất' | 'Đã hủy';
export const STAGE_TONE: Record<Stage, string> = {
  'Chờ nhận': 'orange', 'Đã nhận': 'blue', 'Đang xuất': 'purple', 'Chờ khởi hành': 'blue', 'Đang giao': 'blue', 'Hoàn tất': 'green', 'Đã hủy': 'red',
};

/** Trạng thái chuyến nhìn từ phía tài xế (gộp trạng thái các LXK – mục 7.3) */
export function stageOf(s: ErpState, t: Trip): Stage {
  if (t.status === 'Đã hủy') return 'Đã hủy';
  if (t.status === 'Kết thúc') return 'Hoàn tất';
  const st = releasesOf(s, t).filter(r => r.status !== 'Đã hủy').map(r => r.status);
  if (!st.length) return 'Đã hủy';
  if (st.includes('Đã gán xe')) return 'Chờ nhận';
  if (st.includes('Đang xuất')) return 'Đang xuất';
  if (st.includes('Tài xế đã nhận')) return 'Đã nhận';
  if (st.includes('Đã xuất kho')) return 'Chờ khởi hành';
  if (st.includes('Đang giao')) return 'Đang giao';
  return 'Hoàn tất';
}

export type Bucket = 'today' | 'upcoming' | 'history';
export function bucketOf(t: Trip): Bucket {
  const n = nowISO();
  if (isSameDay(t.plannedOut, n)) return 'today';
  return new Date(t.plannedOut).getTime() > new Date(n).getTime() ? 'upcoming' : 'history';
}

/** Tóm tắt mặt hàng theo ngăn của chuyến */
export function loadSummary(s: ErpState, t: Trip) {
  const map = new Map<string, number>();
  for (const r of releasesOf(s, t)) if (r.status !== 'Đã hủy') for (const l of r.lines) map.set(l.productId, (map.get(l.productId) ?? 0) + l.qty);
  return [...map].map(([productId, qty]) => ({ productId, qty }));
}

export function stopName(s: ErpState, r: ReleaseOrder) {
  const c = customer(s, r.customerId);
  const loc = c.locations.find(l => l.id === r.locationId);
  return { customer: c, loc, title: loc?.name ?? c.short };
}

export function tripDateLabel(t: Trip) {
  const n = nowISO();
  return isSameDay(t.plannedOut, n) ? 'Hôm nay' : fmtDate(t.plannedOut);
}

export const mapsUrl = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
export const telUrl = (phone: string) => `tel:${phone.replace(/\s/g, '')}`;
