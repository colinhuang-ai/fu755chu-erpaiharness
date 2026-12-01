// Định dạng kiểu Việt Nam + đồng hồ giả lập.

// Đồng hồ giả lập: hôm nay là Thứ Năm 26/11/2026 – ngày điều hành giá (kỳ mới hiệu lực 15:00).
// Giờ bắt đầu 09:20 và chạy theo thời gian thực kể từ lúc mở app.
export const SIM_START = new Date('2026-11-26T09:20:00+07:00').getTime();
const CLOCK_KEY = 'vibeerp-clock';
interface Anchor { real: number; sim: number }
function loadAnchor(): Anchor {
  try {
    const a = JSON.parse(localStorage.getItem(CLOCK_KEY) ?? 'null');
    if (a && typeof a.real === 'number' && typeof a.sim === 'number') return a;
  } catch { /* bỏ qua */ }
  return { real: Date.now(), sim: SIM_START };
}
let anchor: Anchor = loadAnchor();
function saveAnchor() { try { localStorage.setItem(CLOCK_KEY, JSON.stringify(anchor)); } catch { /* bỏ qua */ } }
saveAnchor();

export function now(): Date { return new Date(anchor.sim + (Date.now() - anchor.real)); }
export function nowISO(): string { return toISO(now()); }
/** Tua đồng hồ giả lập (phút) */
export function advanceClock(minutes: number) { anchor = { real: Date.now(), sim: now().getTime() + minutes * 60_000 }; saveAnchor(); }
/** Đặt đồng hồ đến một thời điểm cụ thể (chỉ tiến, không lùi) */
export function setClockTo(iso: string) { const t = new Date(iso).getTime(); if (t > now().getTime()) { anchor = { real: Date.now(), sim: t }; saveAnchor(); } }
export function resetClock() { anchor = { real: Date.now(), sim: SIM_START }; saveAnchor(); }
/** Theo giờ nghiệp vụ của backend (GET snapshot trả `now`) – đi cả hai chiều, không lưu localStorage */
export function syncClock(serverNowIso: string) { anchor = { real: Date.now(), sim: new Date(serverNowIso).getTime() }; }
/** Đọc lại đồng hồ khi tab khác thay đổi */
export function reloadClock() { anchor = loadAnchor(); }
export const CLOCK_STORAGE_KEY = CLOCK_KEY;

/** ISO kèm múi giờ +07:00 */
export function toISO(d: Date): string {
  const t = new Date(d.getTime() + 7 * 3600_000);
  return t.toISOString().replace('Z', '+07:00').replace(/\.\d{3}/, '');
}

/** Tạo ISO tương đối so với ngày giả lập: at(0,'14:30') = hôm nay 14:30; at(-1,'08:00') = hôm qua */
export function at(dayOffset: number, hhmm: string): string {
  const base = new Date('2026-11-26T00:00:00+07:00').getTime() + dayOffset * 86400_000;
  const [h, m] = hhmm.split(':').map(Number);
  return toISO(new Date(base + (h * 60 + m) * 60_000));
}

const nf0 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf4 = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 4, maximumFractionDigits: 4 });

export const num = (n: number) => nf0.format(Math.round(n));
export const num1 = (n: number) => nf1.format(n);
export const num2 = (n: number) => nf2.format(n);
export const num4 = (n: number) => nf4.format(n);
export const vnd = (n: number) => `${nf0.format(Math.round(n))} ₫`;
export const liters = (n: number) => `${nf0.format(Math.round(n))} L`;
export const pct = (n: number, digits = 1) => `${n.toLocaleString('vi-VN', { maximumFractionDigits: digits })}%`;

/** 1,25 tỷ / 850 tr */
export function vndShort(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tỷ`;
  if (a >= 1e6) return `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`;
  return vnd(n);
}

const pad = (n: number) => String(n).padStart(2, '0');
function parts(iso: string) {
  const d = new Date(iso);
  const t = new Date(d.getTime() + 7 * 3600_000);
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), wd: t.getUTCDay() };
}
export function fmtDate(iso?: string) { if (!iso) return '—'; const p = parts(iso); return `${pad(p.d)}/${pad(p.mo)}/${p.y}`; }
export function fmtDateShort(iso?: string) { if (!iso) return '—'; const p = parts(iso); return `${pad(p.d)}/${pad(p.mo)}`; }
export function fmtTime(iso?: string) { if (!iso) return '—'; const p = parts(iso); return `${pad(p.h)}:${pad(p.mi)}`; }
export function fmtDateTime(iso?: string) { if (!iso) return '—'; return `${fmtTime(iso)} ${fmtDateShort(iso)}`; }
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export function weekday(iso: string) { return WD[parts(iso).wd]; }

export function isSameDay(a: string, b: string) { const x = parts(a), y = parts(b); return x.y === y.y && x.mo === y.mo && x.d === y.d; }
export function isToday(iso: string) { return isSameDay(iso, nowISO()); }

export function minutesBetween(a: string, b: string) { return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000); }
export function daysBetween(a: string, b: string) { return Math.floor((new Date(b).getTime() - new Date(a).getTime()) / 86400_000); }
/** Chênh lệch theo ngày lịch (giờ VN) */
export function calendarDays(a: string, b: string) {
  const d = (iso: string) => { const p = parts(iso); return Date.UTC(p.y, p.mo - 1, p.d); };
  return Math.round((d(b) - d(a)) / 86400_000);
}
export function addDays(iso: string, d: number) { return toISO(new Date(new Date(iso).getTime() + d * 86400_000)); }
export function addMinutes(iso: string, m: number) { return toISO(new Date(new Date(iso).getTime() + m * 60_000)); }

/** "12 phút", "2 giờ 5 phút", "3 ngày" */
export function duration(mins: number): string {
  const m = Math.abs(Math.round(mins));
  if (m < 60) return `${m} phút`;
  if (m < 60 * 24) { const h = Math.floor(m / 60), r = m % 60; return r ? `${h} giờ ${r} phút` : `${h} giờ`; }
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return h ? `${d} ngày ${h} giờ` : `${d} ngày`;
}
export function since(iso: string) { return duration(minutesBetween(iso, nowISO())); }
export function relative(iso: string) {
  const m = minutesBetween(nowISO(), iso);
  if (Math.abs(m) < 1) return 'vừa xong';
  return m > 0 ? `còn ${duration(m)}` : `${duration(-m)} trước`;
}
