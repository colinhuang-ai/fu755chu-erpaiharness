// Tiện ích: tải dữ liệu (tự tải lại khi app được focus), định dạng, màu trạng thái, công thức hoa hồng.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { useSession } from './session';

export { vnd, num, fmtDate, fmtDateTime, fmtDateShort, fmtTime, vndShort, toISO } from '@shared/format';

/** GET path; tải lại khi cửa sổ/tab được focus lại (poll on focus). path=null → không tải. */
export function useApi<T>(path: string | null) {
  const { showError } = useSession();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const pathRef = useRef(path);
  pathRef.current = path;

  const reload = useCallback(async () => {
    const p = pathRef.current;
    if (!p) return;
    setLoading(true);
    try {
      const d = await api.get<T>(p);
      if (pathRef.current === p) { setData(d); setError(null); }
    } catch (e) {
      if (e instanceof ApiError) setError(e);
      else showError(e);
    } finally { setLoading(false); }
  }, [showError]);

  useEffect(() => { setData(null); void reload(); }, [path, reload]);

  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible') void reload(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => { window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [reload]);

  return { data, error, loading, reload, setData };
}

/** Màu chip theo trạng thái */
export function toneOf(s: string): string {
  if (!s) return 'gray';
  if (/Hoạt động|Đã duyệt|Đã chi|Đủ điều kiện|Bảo vệ – đã có đơn|Hoàn tất|Đã giao|Sẵn hàng|Đã thanh toán|Đã thu|Đã xác nhận|Đã chốt|Sales đã xác nhận/.test(s)) return 'green';
  if (/Bị chặn|Từ chối|Không đủ|Đã hủy|Chấm dứt|Tạm hết|Quá hạn|Thu hồi|Hết hiệu lực|Bị trả lại/.test(s)) return 'red';
  if (/Chờ|Hạn chế|Tạm giữ|Tạm ngưng|Bổ sung|Tranh chấp|Khiếu nại/.test(s)) return 'orange';
  if (/Trong bảng|Bảo vệ|Đã gửi|Đang|Dự kiến/.test(s)) return 'blue';
  return 'gray';
}

/** Hoa hồng còn lại / lít khi nhường g đ/lít (KB-R2, mục 7) – giống rules.line_commission ở backend */
export function commissionUnit(method: string, rate: number, giveaway: number, vatRate: number, sharePct: number): number {
  if (rate <= 0 || giveaway > rate) return 0;
  if (method === 'B') return Math.round(((rate - giveaway) / (1 + vatRate)) * sharePct) / 100;
  return rate - giveaway;
}

export const fmtUnit = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

/** Ngày mai theo giờ VN, dạng yyyy-mm-dd cho ô chọn ngày */
export function tomorrowYmd(): string {
  const t = new Date(Date.now() + 7 * 3600_000 + 86400_000);
  return t.toISOString().slice(0, 10);
}

/** Đường dẫn trong app từ link thông báo/việc cần làm của backend */
export function appLink(link: string | null | undefined): string | null {
  if (!link) return null;
  if (link.startsWith('/commissions')) return '/commissions';
  if (link.startsWith('/customers')) return '/customers';
  if (link.startsWith('/orders/')) return link;
  if (link.startsWith('/quotes/')) return link;
  if (link.startsWith('/profile')) return '/profile';
  return null;
}

export const PROTECTED = ['Bảo vệ – chờ đơn đầu', 'Bảo vệ – đã có đơn'];
export const SELLING_STATUSES = ['Hoạt động', 'Tạm ngưng'];
export const CUSTOMER_TYPES = ['Đại lý', 'Cửa hàng xăng dầu', 'Khách công nghiệp'];
export const PAY_NOTE = 'Chỉ thanh toán vào tài khoản công ty';

export function initials(name: string) {
  return name.split(' ').filter(Boolean).slice(-2).map(x => x[0]).join('').toUpperCase();
}

export function maskAccount(a: string | null | undefined) {
  if (!a) return '—';
  return a.length > 4 ? `•••• ${a.slice(-4)}` : a;
}
