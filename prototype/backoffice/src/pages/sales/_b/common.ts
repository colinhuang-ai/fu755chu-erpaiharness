// Helper dùng chung cho SCR-04, SCR-05, SCR-13, SCR-14.
import {
  addDays, addMinutes, byId, fmtDate, minutesBetween, nowISO, userName,
  type DeliveryNote, type ErpState, type HistoryEntry, type Invoice, type Order, type ReleaseOrder, type Sla, type Trip,
} from '@shared';

/** ISO của ngày chứa `iso` tại giờ hh:mm (giờ VN) */
export function isoAt(iso: string, hhmm: string) {
  const [d, m, y] = fmtDate(iso).split('/');
  return `${y}-${m}-${d}T${hhmm}:00+07:00`;
}
export function slaDue(label: string, holder: string, dueISO: string, spanMin: number): Sla {
  const left = minutesBetween(nowISO(), dueISO);
  return { label, holder, dueAt: dueISO, overdue: left < 0, escalated: left < -spanMin, minutesLeft: left };
}
export const slaFrom = (label: string, holder: string, startISO: string, mins: number) => slaDue(label, holder, addMinutes(startISO, mins), mins);

export const lastAt = (h: HistoryEntry[]) => h[h.length - 1]?.at;
export const firstAt = (h: HistoryEntry[], to: string) => h.find(x => x.to === to)?.at;

// Người chịu trách nhiệm theo trạng thái (mục 5–10)
export const ORDER_HOLDER: Record<string, string> = {
  'Nháp': 'NV kinh doanh', 'Chờ duyệt': 'TP KD / Giám đốc', 'Bị trả lại': 'NV kinh doanh', 'Đã duyệt': 'Điều độ',
  'Đang thực hiện': 'Điều độ', 'Tạm giữ': 'NV KD + người duyệt', 'Đã giao đủ': 'KT bán hàng, KT công nợ',
  'Đóng thiếu': 'KT bán hàng, KT công nợ', 'Hoàn tất': '—', 'Đã hủy': '—',
};
export const RELEASE_HOLDER: Record<string, string> = {
  'Mới': 'Điều độ', 'Tạm giữ – công nợ': 'NV KD + người duyệt', 'Đã gán xe': 'Tài xế (nhận lệnh)', 'Tài xế đã nhận': 'Thủ kho',
  'Đang xuất': 'Thủ kho', 'Đã xuất kho': 'Tài xế', 'Đang giao': 'Tài xế · điều độ theo dõi', 'Đã giao': '—', 'Đã hủy': '—',
};
export const DELIVERY_HOLDER: Record<string, string> = {
  'Chờ giao': 'Tài xế', 'Đã ký – chờ đồng bộ': 'Tài xế', 'Khách khiếu nại': 'NV KD + điều độ', 'Đã xác nhận': 'KT bán hàng',
};
export const INVOICE_HOLDER: Record<string, string> = {
  'Nháp': 'KT bán hàng', 'Đã gửi CQT': 'Hệ thống', 'Lỗi phát hành': 'KT bán hàng', 'Đã cấp mã': 'KT công nợ',
  'Đã gửi khách': 'KT công nợ', 'Đã điều chỉnh': '—', 'Bị thay thế': '—', 'Đã hủy nháp': '—',
};

export interface Payment { id: string; kind: 'Chuyển khoản' | 'Tiền mặt'; ref: string; at: string; amount: number }
export function paymentsForInvoice(s: ErpState, invoiceId: string): Payment[] {
  const out: Payment[] = [];
  for (const t of s.bankTxns) for (const a of t.allocations) if (a.invoiceId === invoiceId && t.status === 'Đã hạch toán') out.push({ id: t.id + a.invoiceId, kind: 'Chuyển khoản', ref: t.bankRef, at: t.at, amount: a.amount });
  for (const r of s.receipts) for (const a of r.allocations) if (a.invoiceId === invoiceId) out.push({ id: r.id + a.invoiceId, kind: 'Tiền mặt', ref: r.no, at: r.at, amount: a.amount });
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

export interface ChainLink { release: ReleaseOrder; trip?: Trip; delivery?: DeliveryNote; invoices: Invoice[]; payments: Payment[] }
/** Chuỗi chứng từ con của đơn (3.2): LXK → chuyến → PGN → HĐ → thu tiền */
export function chainOf(s: ErpState, o: Order): ChainLink[] {
  return s.releases.filter(r => r.orderId === o.id).sort((a, b) => a.no.localeCompare(b.no)).map(r => {
    const trip = r.tripId ? byId(s.trips, r.tripId) : undefined;
    const delivery = s.deliveries.find(d => d.releaseId === r.id);
    const invoices = delivery ? s.invoices.filter(i => i.deliveryIds.includes(delivery.id)) : [];
    const payments = invoices.flatMap(i => paymentsForInvoice(s, i.id));
    return { release: r, trip, delivery, invoices, payments };
  });
}

export interface AuditRow { at: string; doc: string; link?: string; from?: string; to: string; by: string; note?: string }
/** Nhật ký hợp nhất của đơn và chứng từ con (NK-R1) */
export function auditOf(s: ErpState, o: Order): AuditRow[] {
  const rows: AuditRow[] = [];
  const push = (doc: string, h: HistoryEntry[], link?: string) => h.forEach(x => rows.push({ ...x, doc, link }));
  push(o.no, o.history);
  for (const c of chainOf(s, o)) {
    push(c.release.no, c.release.history, `/warehouse/${c.release.id}`);
    if (c.trip) push(c.trip.no, c.trip.history, '/tracking');
    if (c.delivery) push(c.delivery.no, c.delivery.history, '/claims');
    for (const i of c.invoices) push(i.number ? `HĐ ${i.number}` : 'HĐ nháp', i.history, '/invoices');
  }
  for (const ap of s.approvals.filter(a => a.docId === o.id)) {
    for (const d of ap.decisions) rows.push({ at: d.at, doc: `Duyệt ${o.no}`, link: '/approvals', to: d.action === 'Duyệt' ? 'Đã duyệt' : d.action === 'Trả lại' ? 'Trả lại' : 'Chờ duyệt', by: d.by, note: [d.action, d.note, d.condition && `Điều kiện: ${d.condition}`].filter(Boolean).join(' · ') });
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

export function invoicePayStatus(i: Invoice): string {
  if (i.paid >= i.total && i.total > 0) return 'Đã thu đủ';
  if (Date.parse(i.dueDate) < Date.parse(nowISO()) && i.total - i.paid > 0) return 'Có quá hạn';
  return i.paid > 0 ? 'Thu một phần' : 'Chưa thu';
}

/** Mục đang chờ có thời hạn xử lý (4.5) – dùng cho pipeline */
export interface SlaItem { key: string; kind: string; doc: string; link: string; customer?: string; sla: Sla; escalateTo: string }
export function slaItems(s: ErpState): SlaItem[] {
  const out: SlaItem[] = [];
  const cname = (id: string) => byId(s.customers, id)?.short;
  for (const o of s.orders) {
    if (o.status === 'Chờ duyệt') {
      const start = [...o.history].reverse().find(h => h.to === 'Chờ duyệt')?.at ?? o.date;
      out.push({ key: o.id, kind: 'Đơn chờ duyệt', doc: o.no, link: `/orders/${o.id}`, customer: cname(o.customerId), sla: slaFrom('Đơn chờ duyệt', 'TP KD / GĐ', start, 30), escalateTo: 'Giám đốc' });
    }
    if (o.status === 'Đã duyệt' && !s.releases.some(r => r.orderId === o.id && r.status !== 'Đã hủy')) {
      const due = isoAt(addDays(o.deliveryDate, -1), '16:00');
      out.push({ key: o.id + 'lxk', kind: 'Đơn đã duyệt chưa có LXK', doc: o.no, link: `/orders/${o.id}`, customer: cname(o.customerId), sla: slaDue('Đơn chưa lên lệnh', 'Điều độ', due, 8 * 60), escalateTo: 'TP KD' });
    }
  }
  for (const q of s.quotes) if (q.status === 'Chờ duyệt') {
    const start = [...q.history].reverse().find(h => h.to === 'Chờ duyệt')?.at ?? q.date;
    out.push({ key: q.id, kind: 'Báo giá chờ duyệt', doc: q.no, link: `/quotes/${q.id}`, customer: cname(q.customerId), sla: slaFrom('Báo giá chờ duyệt', 'TP KD / GĐ', start, 120), escalateTo: 'Giám đốc' });
  }
  for (const r of s.releases) {
    const t = r.tripId ? byId(s.trips, r.tripId) : undefined;
    if (r.status === 'Đã gán xe' && t?.assignedAt) out.push({ key: r.id, kind: 'Tài xế chưa nhận lệnh', doc: r.no, link: '/dispatch', customer: cname(r.customerId), sla: slaFrom('Tài xế chưa nhận lệnh', 'Tài xế', t.assignedAt, 30), escalateTo: 'Điều độ' });
    if (r.status === 'Mới') out.push({ key: r.id, kind: 'LXK chưa gán xe', doc: r.no, link: '/dispatch', customer: cname(r.customerId), sla: slaDue('LXK chưa gán xe', 'Điều độ', addMinutes(r.plannedOut, -120), 120), escalateTo: 'Trưởng kho' });
  }
  for (const d of s.deliveries) {
    if (d.status !== 'Chờ giao' && d.status !== 'Đã ký – chờ đồng bộ') continue;
    const r = byId(s.releases, d.releaseId);
    const o = r ? byId(s.orders, r.orderId) : undefined;
    if (!o || !r?.tripId) continue;
    const end = o.deliveryWindow.split('–')[1]?.trim() ?? '17:00';
    out.push({ key: d.id, kind: 'PGN chưa đồng bộ sau giờ giao', doc: d.no, link: `/orders/${o.id}`, customer: cname(d.customerId), sla: slaDue('PGN chưa đồng bộ', 'Tài xế', addMinutes(isoAt(o.deliveryDate, end), 120), 120), escalateTo: 'Điều độ' });
  }
  for (const l of s.lossReports) if (l.kind === 'Khiếu nại số lượng' && l.status !== 'Đóng') {
    out.push({ key: l.id, kind: 'Khiếu nại số lượng chưa xử lý', doc: l.no, link: `/claims/${l.id}`, sla: slaFrom('Khiếu nại chưa xử lý', 'NV KD + điều độ', l.openedAt, 24 * 60), escalateTo: 'TP KD' });
  }
  for (const i of s.invoices) {
    if (i.status === 'Nháp') out.push({ key: i.id, kind: 'HĐ chưa phát hành', doc: 'HĐ nháp', link: '/invoices', customer: cname(i.customerId), sla: slaFrom('HĐ chưa phát hành', 'KT bán hàng', i.createdAt, 120), escalateTo: 'Kế toán trưởng' });
    if (i.status === 'Lỗi phát hành') {
      const start = [...i.history].reverse().find(h => h.to === 'Lỗi phát hành')?.at ?? i.createdAt;
      out.push({ key: i.id, kind: 'HĐ phát hành lỗi', doc: 'HĐ lỗi', link: '/invoices', customer: cname(i.customerId), sla: slaFrom('HĐ phát hành lỗi', 'KT bán hàng', start, 240), escalateTo: 'Kế toán trưởng' });
    }
  }
  for (const t of s.bankTxns) if (t.status === 'Gợi ý' || t.status === 'Chưa xác định') {
    out.push({ key: t.id, kind: 'Giao dịch NH chưa khớp', doc: t.bankRef, link: '/bank', customer: t.customerId ? cname(t.customerId) : undefined, sla: slaFrom('Giao dịch chưa khớp', 'KT công nợ', t.at, 24 * 60), escalateTo: 'Kế toán trưởng' });
  }
  return out.sort((a, b) => a.sla.minutesLeft - b.sla.minutesLeft);
}

export const who = (s: ErpState, id?: string) => userName(s, id);
