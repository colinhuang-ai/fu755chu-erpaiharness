// Lệnh nghiệp vụ: mỗi hàm sửa trực tiếp `s` (bản nháp đã clone) và ghi nhật ký, thông báo, bút toán.
// Hàm ném ActionError khi bị chặn để UI hiện lý do.
import type {
  ApprovalRequest, BankTxn, CompartmentReading, DeliveryNote, DeliveryReading, ErpState, HistoryEntry,
  Invoice, Order, Quote, ReleaseOrder, Role, Trip, Allocation, LossReport,
} from './types';
import {
  activePeriod, allocate, availableStock, byId, checkOrder, checkQuote, compartmentIssues, customer, docAmount,
  driverIssues, exposure, invoiceLine, invoiceTotal, lossCalc, matchTxn, nextNo, overdueInvoices, product, vehicleIssues,
  orderProgress, deliveredQty, releasedQty, PARAMS, invBalance, locationOf, vcf, toL15,
} from './rules';
import { addDays, fmtTime, nowISO } from './format';

export class ActionError extends Error {
  constructor(message: string, public details: string[] = []) { super(message); }
}

export interface Actor { id: string; role: Role }

let uid = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}${(uid++).toString(36)}`;

function log(doc: { history: HistoryEntry[]; status?: string }, to: string, by: string, note?: string) {
  doc.history.push({ at: nowISO(), by, from: doc.status, to, note });
}
function setStatus<T extends { status: string; history: HistoryEntry[] }>(doc: T, to: T['status'], by: string, note?: string) {
  log(doc, to, by, note);
  doc.status = to;
}
export function notify(s: ErpState, to: string[], title: string, body: string, link?: string, kind: 'info' | 'warn' | 'danger' | 'success' = 'info') {
  s.notifications.unshift({ id: newId('n'), at: nowISO(), to, title, body, link, kind });
}
function journal(s: ErpState, event: string, docNo: string, debit: string, credit: string, amount: number) {
  s.journal.unshift({ id: newId('j'), at: nowISO(), event, docNo, debit, credit, amount: Math.round(amount) });
}

// =============== Báo giá ===============
export function newQuote(s: ErpState, a: Actor, data: Omit<Quote, 'id' | 'no' | 'status' | 'history' | 'orderIds' | 'createdBy' | 'date'>): Quote {
  const q: Quote = { ...data, id: newId('q'), no: nextNo(s, 'BG'), createdBy: a.id, date: nowISO(), status: 'Nháp', orderIds: [], history: [] };
  log(q, 'Nháp', a.id);
  s.quotes.unshift(q);
  return q;
}
/** BG-R2: Nháp → Chờ duyệt | Đã duyệt */
export function submitQuote(s: ErpState, a: Actor, quoteId: string) {
  const q = byId(s.quotes, quoteId)!;
  const r = checkQuote(s, q, a.role);
  if (r.auto) { setStatus(q, 'Đã duyệt', a.id, 'Không có lý do cần duyệt'); return r; }
  setStatus(q, 'Chờ duyệt', a.id, r.violations.map(v => v.label).join('; '));
  createApproval(s, a, 'Báo giá', q.id, q.no, q.customerId, r.violations, r.finalLevel!, r.escalatedSelf);
  return r;
}
export function sendQuote(s: ErpState, a: Actor, quoteId: string, via: 'Zalo' | 'Email') {
  const q = byId(s.quotes, quoteId)!;
  if (q.status !== 'Đã duyệt') throw new ActionError('Báo giá chưa được duyệt, chưa gửi khách được (BG-R2)');
  q.sentVia = via; q.sentAt = nowISO();
  setStatus(q, 'Đã gửi', a.id, `Gửi qua ${via}`);
}
/** BG-R5: khách chốt → tạo đơn nháp kế thừa dòng và giá */
export function quoteWon(s: ErpState, a: Actor, quoteId: string): Order {
  const q = byId(s.quotes, quoteId)!;
  const c = customer(s, q.customerId);
  if (c.isProspect) throw new ActionError('Khách tiềm năng chưa hoàn thiện hồ sơ (MST, địa chỉ xuất HĐ) – chưa tạo đơn được (BR-BH-30)');
  if (q.status === 'Hết hiệu lực') throw new ActionError('Báo giá đã hết hiệu lực. Dùng "Sao chép thành báo giá mới" để lấy giá mới (BG-R3)');
  if (new Date(q.validUntil).getTime() < Date.parse(nowISO())) throw new ActionError('Báo giá đã quá hạn hiệu lực');
  const o = newOrder(s, a, {
    customerId: q.customerId, quoteId: q.id, contractId: c.contractId, salesRepId: q.salesRepId,
    deliveryDate: addDays(nowISO(), 1), deliveryWindow: '08:00–11:00', receiveMode: q.receiveMode, locationId: q.locationId,
    suggestedWarehouseId: q.warehouseId, paymentTerm: q.paymentTerm, pricingBasis: c.pricingBasis, billingBasis: c.billingBasis,
    lines: q.lines.map((l, i) => ({ ...l, id: `${newId('ol')}-${i}` })),
  });
  q.orderIds.push(o.id);
  if (q.status !== 'Đã chốt') setStatus(q, 'Đã chốt', a.id, `Tạo đơn ${o.no}`);
  return o;
}
export function quoteRejected(s: ErpState, a: Actor, quoteId: string, reason: string) {
  const q = byId(s.quotes, quoteId)!;
  if (!reason) throw new ActionError('Bắt buộc chọn lý do khách từ chối (BG-R6)');
  q.rejectReason = reason;
  setStatus(q, 'Khách từ chối', a.id, reason);
}
export function cancelQuote(s: ErpState, a: Actor, quoteId: string) {
  const q = byId(s.quotes, quoteId)!;
  if (!['Nháp', 'Chờ duyệt', 'Đã duyệt'].includes(q.status)) throw new ActionError('Chỉ hủy được báo giá chưa gửi khách');
  setStatus(q, 'Đã hủy', a.id);
  closeApprovalsOf(s, q.id);
}
/** Sao chép báo giá hết hiệu lực thành báo giá mới với giá kỳ hiện hành */
export function copyQuote(s: ErpState, a: Actor, quoteId: string): Quote {
  const q = byId(s.quotes, quoteId)!;
  const region = locationOf(s, q.customerId, q.locationId)?.region ?? 'V1';
  const p = activePeriod(s);
  return newQuote(s, a, {
    customerId: q.customerId, salesRepId: q.salesRepId, validUntil: addDays(nowISO(), 2), receiveMode: q.receiveMode, locationId: q.locationId,
    warehouseId: q.warehouseId, paymentTerm: q.paymentTerm, note: q.note,
    lines: q.lines.map((l, i) => ({ ...l, id: `${newId('ql')}-${i}`, periodCode: p.code, basePrice: p.base[l.productId][region], price: p.base[l.productId][region] - l.discount })),
  });
}

// =============== Đơn hàng ===============
export function newOrder(s: ErpState, a: Actor, data: Omit<Order, 'id' | 'no' | 'status' | 'history' | 'createdBy' | 'date'>): Order {
  const o: Order = { ...data, id: newId('o'), no: nextNo(s, 'DH'), createdBy: a.id, date: nowISO(), status: 'Nháp', history: [] };
  log(o, 'Nháp', a.id);
  s.orders.unshift(o);
  return o;
}
/** DH-R1, DH-R2, DH-R9 */
export function submitOrder(s: ErpState, a: Actor, orderId: string) {
  const o = byId(s.orders, orderId)!;
  if (!['Nháp', 'Bị trả lại'].includes(o.status)) throw new ActionError('Chỉ gửi được đơn Nháp hoặc Bị trả lại');
  const c = customer(s, o.customerId);
  if (c.isProspect) throw new ActionError('Khách tiềm năng chưa hoàn thiện hồ sơ – chưa tạo đơn được');
  const r = checkOrder(s, o, a.role);
  if (r.auto) {
    setStatus(o, 'Đã duyệt', a.id, c.prepaid ? 'Khách trả trước – không xét hạn mức. Đã gửi đề nghị thanh toán' : 'Trong hạn mức, duyệt tự động');
    notify(s, ['DIEUDO'], 'Đơn đã duyệt – cần lên lệnh', `${o.no} · ${c.short} · giao ${o.deliveryWindow}`, `/dispatch`, 'info');
  } else {
    setStatus(o, 'Chờ duyệt', a.id, r.violations.map(v => v.label).join('; '));
    o.approvalId = createApproval(s, a, 'Đơn hàng', o.id, o.no, o.customerId, r.violations, r.finalLevel!, r.escalatedSelf).id;
  }
  return r;
}
export function shortCloseOrder(s: ErpState, a: Actor, orderId: string, reason: string) {
  const o = byId(s.orders, orderId)!;
  if (!reason) throw new ActionError('Bắt buộc ghi lý do đóng thiếu (DH-R5)');
  const running = s.releases.some(r => r.orderId === o.id && ['Mới', 'Tạm giữ – công nợ', 'Đã gán xe', 'Tài xế đã nhận', 'Đang xuất', 'Đã xuất kho', 'Đang giao'].includes(r.status));
  if (running) throw new ActionError('Đơn còn lệnh xuất kho đang chạy, chưa đóng thiếu được');
  o.shortCloseReason = reason;
  setStatus(o, 'Đóng thiếu', a.id, reason);
}
/** DH-R6 */
export function cancelOrder(s: ErpState, a: Actor, orderId: string, reason: string) {
  const o = byId(s.orders, orderId)!;
  const rels = s.releases.filter(r => r.orderId === o.id);
  if (rels.some(r => ['Đang xuất', 'Đã xuất kho', 'Đang giao', 'Đã giao'].includes(r.status))) throw new ActionError('Đơn đã có lệnh từ Đang xuất trở đi, không hủy được (DH-R6)');
  for (const r of rels) if (r.status !== 'Đã hủy') cancelRelease(s, a, r.id, `Hủy theo đơn ${o.no}`);
  setStatus(o, 'Đã hủy', a.id, reason);
  closeApprovalsOf(s, o.id);
}

// =============== Duyệt ===============
function createApproval(s: ErpState, a: Actor, docType: ApprovalRequest['docType'], docId: string, docNo: string, customerId: string,
  violations: ApprovalRequest['violations'], finalLevel: ApprovalRequest['finalLevel'], escalatedSelf?: boolean) {
  closeApprovalsOf(s, docId);
  const ap: ApprovalRequest = {
    id: newId('ap'), docType, docId, docNo, customerId, requestedBy: a.id, requestedAt: nowISO(), violations, finalLevel,
    currentLevel: escalatedSelf || a.role === 'TPKD' ? 'GD' : 'TPKD', status: 'Chờ duyệt', decisions: [],
  };
  s.approvals.unshift(ap);
  const to = ap.currentLevel === 'GD' ? ['GD'] : ['TPKD', ...(finalLevel === 'GD' ? ['GD'] : [])];
  notify(s, to, `${docType} chờ duyệt`, `${docNo} · ${customer(s, customerId).short} · ${violations.map(v => v.label).join(', ')}`, '/approvals', 'warn');
  return ap;
}
function closeApprovalsOf(s: ErpState, docId: string) {
  for (const ap of s.approvals) if (ap.docId === docId && ap.status === 'Chờ duyệt') ap.status = 'Trả lại';
}
/** DUY-R1..R4: TP KD duyệt trước, chuyển GĐ nếu cấp cuối là GĐ; GĐ duyệt thẳng được */
export function approve(s: ErpState, a: Actor, approvalId: string, opts: { note?: string; condition?: string } = {}) {
  const ap = byId(s.approvals, approvalId)!;
  if (ap.requestedBy === a.id) throw new ActionError('Người lập không tự duyệt chứng từ của mình (DUY-R3)');
  if (a.role !== 'GD' && !(a.role === 'TPKD' && ap.currentLevel === 'TPKD')) throw new ActionError('Không đúng cấp duyệt');
  if (a.role === 'TPKD' && ap.finalLevel === 'GD') {
    ap.decisions.push({ by: a.id, at: nowISO(), action: 'Chuyển cấp', note: opts.note, condition: opts.condition });
    ap.currentLevel = 'GD';
    notify(s, ['GD'], `${ap.docType} chờ GĐ duyệt`, `${ap.docNo} · TP KD đã đồng ý, cần GĐ duyệt cấp cuối`, '/approvals', 'warn');
    return 'escalated' as const;
  }
  ap.decisions.push({ by: a.id, at: nowISO(), action: 'Duyệt', note: opts.note, condition: opts.condition });
  ap.status = 'Đã duyệt';
  const note = [opts.note, opts.condition && `Điều kiện: ${opts.condition}`].filter(Boolean).join(' · ') || undefined;
  if (ap.docType === 'Đơn hàng') {
    const o = byId(s.orders, ap.docId)!;
    if (opts.condition) o.approvalCondition = opts.condition;
    setStatus(o, 'Đã duyệt', a.id, note);
    notify(s, [o.salesRepId], 'Đơn đã được duyệt', `${o.no} · ${customer(s, o.customerId).short}`, `/orders/${o.id}`, 'success');
    notify(s, ['DIEUDO'], 'Đơn đã duyệt – cần lên lệnh', `${o.no} · ${customer(s, o.customerId).short} · giao ${o.deliveryWindow}`, '/dispatch', 'info');
  } else if (ap.docType === 'Báo giá') {
    const q = byId(s.quotes, ap.docId)!;
    setStatus(q, 'Đã duyệt', a.id, note);
    notify(s, [q.salesRepId], 'Báo giá đã được duyệt', q.no, `/quotes/${q.id}`, 'success');
  } else {
    const r = byId(s.releases, ap.docId)!;
    releaseHold(s, r, a.id, `Duyệt ngoại lệ${note ? ': ' + note : ''}`);
  }
  return 'approved' as const;
}
export function returnApproval(s: ErpState, a: Actor, approvalId: string, reason: string) {
  if (!reason.trim()) throw new ActionError('Từ chối hoặc trả lại bắt buộc ghi lý do (DUY-R4)');
  const ap = byId(s.approvals, approvalId)!;
  if (ap.requestedBy === a.id) throw new ActionError('Người lập không tự xử lý yêu cầu của mình');
  ap.decisions.push({ by: a.id, at: nowISO(), action: 'Trả lại', note: reason });
  ap.status = 'Trả lại';
  if (ap.docType === 'Đơn hàng') {
    const o = byId(s.orders, ap.docId)!;
    setStatus(o, 'Bị trả lại', a.id, reason);
    notify(s, [o.salesRepId], 'Đơn bị trả lại', `${o.no}: ${reason}`, `/orders/${o.id}`, 'danger');
  } else if (ap.docType === 'Báo giá') {
    const q = byId(s.quotes, ap.docId)!;
    setStatus(q, 'Nháp', a.id, `Trả lại: ${reason}`);
    notify(s, [q.salesRepId], 'Báo giá bị trả lại', `${q.no}: ${reason}`, `/quotes/${q.id}`, 'danger');
  } else {
    const r = byId(s.releases, ap.docId)!;
    log(r, r.status, a.id, `Không duyệt ngoại lệ: ${reason}`);
  }
}

// =============== Lệnh xuất kho, chuyến ===============
const releaseValue = (s: ErpState, r: ReleaseOrder) => {
  const o = byId(s.orders, r.orderId)!;
  return r.lines.reduce((acc, l) => acc + l.qty * (o.lines.find(x => x.id === l.orderLineId)?.price ?? 0), 0);
};

/** Lý do tạm giữ khi phát lệnh (HM-R2, HM-R3, LX-R2) – trả về undefined nếu được phát */
export function holdReasonFor(s: ErpState, r: Pick<ReleaseOrder, 'orderId' | 'customerId' | 'lines'> & { id?: string }): string | undefined {
  const c = customer(s, r.customerId);
  const o = byId(s.orders, r.orderId)!;
  if (c.salesLock) return `Khách bị khóa bán: ${c.salesLock.reason}`;
  if (c.prepaid) {
    const need = r.lines.reduce((acc, l) => acc + l.qty * (o.lines.find(x => x.id === l.orderLineId)?.price ?? 0), 0);
    const others = s.releases.filter(x => x.customerId === c.id && x.id !== r.id && ['Mới', 'Đã gán xe', 'Tài xế đã nhận', 'Đang xuất'].includes(x.status))
      .reduce((acc, x) => acc + releaseValue(s, x), 0);
    if (c.prepaidBalance - others < need) return `Khách trả trước: chưa nhận đủ tiền (${Math.max(0, c.prepaidBalance - others).toLocaleString('vi-VN')} / ${Math.round(need).toLocaleString('vi-VN')} ₫)`;
    return undefined;
  }
  const approvedAt = [...o.history].reverse().find(h => h.to === 'Đã duyệt')?.at ?? o.date;
  const newOverdue = overdueInvoices(s, c.id).filter(i => new Date(addDays(i.dueDate, PARAMS.graceDays)).getTime() > new Date(approvedAt).getTime());
  if (newOverdue.length) return `Phát sinh nợ quá hạn mới sau lúc duyệt (${newOverdue.map(i => i.number).join(', ')})`;
  const ex = exposure(s, c.id);
  const approvedOver = o.history.some(h => h.to === 'Đã duyệt' && h.by !== o.createdBy && h.by !== 'system');
  if (ex.over > 0 && !approvedOver) return `Dư nợ dự kiến vượt hạn mức ${Math.round(ex.over).toLocaleString('vi-VN')} ₫`;
  return undefined;
}

/** Tạo LXK (LX-R1, LX-R2, DH-R4) */
export function createRelease(s: ErpState, a: Actor, orderId: string, data: { warehouseId: string; plannedOut: string; lines: { orderLineId: string; qty: number }[] }) {
  const o = byId(s.orders, orderId)!;
  if (!['Đã duyệt', 'Đang thực hiện'].includes(o.status)) throw new ActionError(`Đơn đang ${o.status}, chưa lên lệnh được`);
  const w = byId(s.warehouses, data.warehouseId)!;
  const errs: string[] = [];
  const tol = 1 + PARAMS.qtyTolerancePct / 100;
  const lines = data.lines.filter(l => l.qty > 0).map(l => {
    const ol = o.lines.find(x => x.id === l.orderLineId)!;
    const avail = availableStock(s, w.id, ol.productId);
    if (l.qty > avail) errs.push(`${product(s, ol.productId).short}: kho ${w.code} chỉ còn khả dụng ${avail.toLocaleString('vi-VN')} L15, không đủ ${l.qty.toLocaleString('vi-VN')} (LX-R1)`);
    const already = releasedQty(s, o.id, ol.productId);
    if (already + l.qty > ol.qty * tol) errs.push(`${product(s, ol.productId).short}: tổng lệnh ${(already + l.qty).toLocaleString('vi-VN')} vượt số lượng đặt × (1 + dung sai) (DH-R4)`);
    const tank = w.tanks.find(t => t.productId === ol.productId);
    return { id: newId('rl'), orderLineId: ol.id, productId: ol.productId, qty: l.qty, tankId: tank?.id, compartments: [] };
  });
  if (!lines.length) errs.push('Chưa nhập số lượng lệnh');
  if (errs.length) throw new ActionError('Không lập được lệnh xuất kho', errs);
  const r: ReleaseOrder = {
    id: newId('r'), no: nextNo(s, 'LXK', w.code), orderId: o.id, customerId: o.customerId, locationId: o.locationId, warehouseId: w.id,
    plannedOut: data.plannedOut, lines, status: 'Mới', history: [],
  };
  if (o.receiveMode === 'Nhận tại kho') r.customerVehicle = { plate: '', driver: '', idNo: '', permit: '', letter: '' };
  log(r, 'Mới', a.id);
  s.releases.unshift(r);
  const hold = holdReasonFor(s, r);
  if (hold) {
    r.holdReason = hold;
    setStatus(r, 'Tạm giữ – công nợ', 'system', `Kiểm tra lần 2 không đạt: ${hold}`);
    notify(s, [o.salesRepId, 'DIEUDO', 'TPKD'], 'Lệnh xuất kho bị tạm giữ', `${r.no} · ${customer(s, o.customerId).short}: ${hold}`, `/orders/${o.id}`, 'warn');
  }
  if (o.status === 'Đã duyệt') setStatus(o, 'Đang thực hiện', a.id, `Tạo ${r.no}`);
  return r;
}

export interface TripAssignment {
  releaseIds: string[];
  vehicleId: string;
  driverId: string;
  assistant?: string;
  /** releaseLineId → ngăn */
  compartments: Record<string, { no: number; qty: number }[]>;
  tripId?: string; // gắn thêm vào chuyến kế hoạch sẵn có
}
/** Kiểm tra gán chuyến – trả về danh sách lỗi chặn và cảnh báo (LX-R3, LX-R4) */
export function validateAssignment(s: ErpState, asg: TripAssignment) {
  const v = byId(s.vehicles, asg.vehicleId)!;
  const d = byId(s.drivers, asg.driverId)!;
  const vi = vehicleIssues(s, v, nowISO(), asg.tripId);
  const di = driverIssues(s, d, nowISO(), asg.tripId);
  const per: Record<number, { productId: string; qty: number }[]> = {};
  const existing = asg.tripId ? byId(s.trips, asg.tripId)?.releaseIds ?? [] : [];
  const relIds = [...new Set([...existing, ...asg.releaseIds])];
  for (const rid of relIds) {
    const r = byId(s.releases, rid)!;
    for (const l of r.lines) {
      const cs = asg.compartments[l.id] ?? l.compartments;
      for (const c of cs) (per[c.no] ??= []).push({ productId: l.productId, qty: c.qty });
    }
  }
  const ci = compartmentIssues(v, per);
  const unassigned: string[] = [];
  for (const rid of asg.releaseIds) {
    const r = byId(s.releases, rid)!;
    if (r.warehouseId !== byId(s.releases, relIds[0])!.warehouseId) unassigned.push(`${r.no}: khác kho xuất với chuyến`);
    for (const l of r.lines) {
      const sum = (asg.compartments[l.id] ?? []).reduce((acc, c) => acc + c.qty, 0);
      if (sum !== l.qty) unassigned.push(`${r.no} · ${product(s, l.productId).short}: đã xếp ${sum.toLocaleString('vi-VN')}/${l.qty.toLocaleString('vi-VN')} L vào ngăn`);
    }
  }
  const blocks = [...vi, ...di, ...ci].filter(i => i.level === 'block').map(i => i.text).concat(unassigned);
  const warns = [...vi, ...di].filter(i => i.level === 'warn').map(i => i.text);
  return { blocks, warns, vehicleIssues: vi, driverIssues: di, compartmentIssues: ci };
}
export function assignTrip(s: ErpState, a: Actor, asg: TripAssignment): Trip {
  const val = validateAssignment(s, asg);
  if (val.blocks.length) throw new ActionError('Không gán được chuyến', val.blocks);
  for (const rid of asg.releaseIds) {
    const r = byId(s.releases, rid)!;
    if (r.status !== 'Mới') throw new ActionError(`${r.no} đang ${r.status}, chỉ gán được lệnh Mới`);
    const hold = holdReasonFor(s, r);
    if (hold) { r.holdReason = hold; setStatus(r, 'Tạm giữ – công nợ', 'system', hold); throw new ActionError('Lệnh bị tạm giữ khi kiểm tra lần 2 (HM-R2)', [hold]); }
  }
  let t = asg.tripId ? byId(s.trips, asg.tripId) : undefined;
  const first = byId(s.releases, asg.releaseIds[0])!;
  if (!t) {
    t = {
      id: newId('t'), no: nextNo(s, 'CX'), vehicleId: asg.vehicleId, driverId: asg.driverId, assistant: asg.assistant, warehouseId: first.warehouseId,
      plannedOut: first.plannedOut, releaseIds: [], status: 'Kế hoạch', assignedAt: nowISO(), history: [],
    };
    log(t, 'Kế hoạch', a.id);
    s.trips.unshift(t);
  }
  for (const rid of asg.releaseIds) {
    const r = byId(s.releases, rid)!;
    for (const l of r.lines) l.compartments = asg.compartments[l.id] ?? [];
    r.tripId = t.id;
    t.releaseIds.push(r.id);
    setStatus(r, 'Đã gán xe', a.id, `${t.no} · ${byId(s.vehicles, asg.vehicleId)!.plate} · ${byId(s.drivers, asg.driverId)!.name}`);
  }
  t.assignedAt = nowISO();
  const d = byId(s.drivers, asg.driverId)!;
  notify(s, [d.userId], 'Có lệnh mới', `${t.no} · ${byId(s.warehouses, t.warehouseId)!.name} ${fmtTime(t.plannedOut)} → ${t.releaseIds.length} điểm giao`, `/trips/${t.id}`, 'info');
  return t;
}
export function cancelRelease(s: ErpState, a: Actor, releaseId: string, reason: string) {
  const r = byId(s.releases, releaseId)!;
  if (!['Mới', 'Tạm giữ – công nợ', 'Đã gán xe', 'Tài xế đã nhận'].includes(r.status)) throw new ActionError('Chỉ hủy được lệnh trước khi Đang xuất (LX-R9)');
  if (!reason) throw new ActionError('Bắt buộc ghi lý do hủy');
  const t = r.tripId ? byId(s.trips, r.tripId) : undefined;
  setStatus(r, 'Đã hủy', a.id, reason);
  if (t) {
    const d = byId(s.drivers, t.driverId)!;
    notify(s, [d.userId], 'Lệnh bị hủy', `${r.no} trong ${t.no}: ${reason}`, `/trips/${t.id}`, 'danger');
    if (t.releaseIds.every(id => byId(s.releases, id)!.status === 'Đã hủy')) setStatus(t, 'Đã hủy', a.id, reason);
  }
  closeApprovalsOf(s, r.id);
}
function releaseHold(s: ErpState, r: ReleaseOrder, by: string, note: string) {
  if (r.status !== 'Tạm giữ – công nợ') return;
  r.holdReason = undefined;
  setStatus(r, 'Mới', by, note);
  const o = byId(s.orders, r.orderId)!;
  if (o.status === 'Tạm giữ') setStatus(o, o.prevStatus ?? 'Đang thực hiện', by, note);
  notify(s, ['DIEUDO', o.salesRepId], 'Lệnh được giải phóng', `${r.no} · ${customer(s, r.customerId).short}: ${note}`, '/dispatch', 'success');
  closeApprovalsOf(s, r.id);
}
/** HM-R5: tự kiểm tra lại các LXK đang tạm giữ của khách */
export function recheckHolds(s: ErpState, customerId: string) {
  const released: string[] = [];
  for (const r of s.releases.filter(x => x.customerId === customerId && x.status === 'Tạm giữ – công nợ')) {
    const hold = holdReasonFor(s, r);
    if (!hold) { releaseHold(s, r, 'system', 'Tự kiểm tra lại khi có tiền về (HM-R5)'); released.push(r.no); }
    else r.holdReason = hold;
  }
  return released;
}

// ---- Tài xế ----
export function acceptTrip(s: ErpState, a: Actor, tripId: string) {
  const t = byId(s.trips, tripId)!;
  for (const rid of t.releaseIds) {
    const r = byId(s.releases, rid)!;
    if (r.status === 'Đã gán xe') setStatus(r, 'Tài xế đã nhận', a.id);
  }
  t.acceptedAt = nowISO();
  log(t, t.status, a.id, 'Tài xế nhận lệnh');
}
/** LX-R6: từ chối phải có lý do, LXK quay về điều độ */
export function rejectTrip(s: ErpState, a: Actor, tripId: string, reason: string) {
  if (!reason) throw new ActionError('Bắt buộc chọn lý do từ chối');
  const t = byId(s.trips, tripId)!;
  for (const rid of t.releaseIds) {
    const r = byId(s.releases, rid)!;
    if (['Đã gán xe', 'Tài xế đã nhận'].includes(r.status)) {
      r.tripId = undefined; r.lines.forEach(l => (l.compartments = []));
      setStatus(r, 'Mới', a.id, `Tài xế từ chối: ${reason}`);
    }
  }
  setStatus(t, 'Đã hủy', a.id, `Tài xế từ chối: ${reason}`);
  notify(s, ['DIEUDO'], 'Tài xế từ chối lệnh', `${t.no} · ${byId(s.drivers, t.driverId)!.name}: ${reason}`, '/dispatch', 'danger');
}
export function depart(s: ErpState, a: Actor, tripId: string) {
  const t = byId(s.trips, tripId)!;
  for (const rid of t.releaseIds) {
    const r = byId(s.releases, rid)!;
    if (r.status === 'Đã xuất kho') setStatus(r, 'Đang giao', a.id, 'Tài xế bấm Khởi hành');
  }
  t.departedAt = nowISO();
  log(t, t.status, a.id, 'Khởi hành');
  for (const rid of t.releaseIds) {
    const r = byId(s.releases, rid)!; const loc = locationOf(s, r.customerId, r.locationId);
    if (loc) notify(s, [byId(s.orders, r.orderId)!.salesRepId], 'Xe đã xuất kho', `${r.no} → ${loc.name}. Đã gửi Zalo cho ${loc.receiver}`, `/orders/${r.orderId}`, 'info');
  }
}

// ---- Thủ kho ----
export function startExport(s: ErpState, a: Actor, releaseId: string) {
  const r = byId(s.releases, releaseId)!;
  const pickup = !r.tripId;
  if (pickup ? r.status !== 'Mới' : r.status !== 'Tài xế đã nhận') throw new ActionError(pickup ? 'Lệnh nhận tại kho phải ở trạng thái Mới' : 'Tài xế chưa nhận lệnh, chưa bắt đầu xuất được');
  if (pickup) {
    const cv = r.customerVehicle;
    if (!cv?.plate || !cv.driver || !cv.idNo || !cv.permit) throw new ActionError('Thiếu thông tin phương tiện / giấy tờ người nhận của khách (LX-R10)');
  }
  setStatus(r, 'Đang xuất', a.id, pickup ? 'Đã kiểm tra phương tiện, giấy tờ khách' : 'Đã quét QR lệnh: đúng xe, đúng tài xế');
  if (r.tripId) { const t = byId(s.trips, r.tripId)!; if (t.status === 'Kế hoạch') setStatus(t, 'Đang chạy', 'system', `${r.no} đang xuất`); }
}
/** LX-R7, LX-R8 */
export function finishExport(s: ErpState, a: Actor, releaseId: string, readings: CompartmentReading[], valveSeal: string, reasonIfOff?: string) {
  const r = byId(s.releases, releaseId)!;
  if (r.status !== 'Đang xuất') throw new ActionError('Lệnh chưa ở trạng thái Đang xuất');
  if (readings.some(x => !x.seal) || (!r.tripId ? false : !valveSeal)) throw new ActionError('Chưa đủ số niêm chì các ngăn và van xả');
  const tol = PARAMS.qtyTolerancePct / 100;
  const off: string[] = [];
  for (const l of r.lines) {
    const got = readings.filter(x => x.productId === l.productId).reduce((acc, x) => acc + x.liters, 0);
    if (Math.abs(got - l.qty) > l.qty * tol) off.push(`${product(s, l.productId).short}: thực xuất ${got.toLocaleString('vi-VN')} L lệch lệnh ${l.qty.toLocaleString('vi-VN')} L quá ±${PARAMS.qtyTolerancePct}%`);
  }
  if (off.length && !reasonIfOff) throw new ActionError('Thực xuất lệch quá dung sai – bắt buộc ghi lý do (LX-R7)', off);
  r.readings = readings; r.valveSeal = valveSeal; r.exportedAt = nowISO();
  // GIA-R4: chốt giá theo kỳ đang hiệu lực lúc xuất kho
  const o = byId(s.orders, r.orderId)!;
  const p = activePeriod(s);
  r.exportPeriodCode = p.code;
  if (o.pricingBasis === 'Xuất kho') {
    const region = locationOf(s, o.customerId, o.locationId)?.region ?? byId(s.warehouses, r.warehouseId)!.region;
    for (const l of o.lines) if (r.lines.some(x => x.orderLineId === l.id) && l.periodCode !== p.code) {
      l.periodCode = p.code; l.basePrice = p.base[l.productId][region]; l.price = l.basePrice - l.discount;
    }
  }
  const w = byId(s.warehouses, r.warehouseId)!;
  let cost = 0;
  for (const x of readings) { w.stockL15[x.productId] -= x.l15; cost += x.l15 * w.avgCost[x.productId]; }
  setStatus(r, 'Đã xuất kho', a.id, [`Chốt giá ${p.code}`, reasonIfOff].filter(Boolean).join(' · '));
  journal(s, r.tripId ? 'LXK Đã xuất kho' : 'Xuất kho (khách nhận tại kho)', r.no, r.tripId ? '157' : '632', `156 (${w.code})`, cost);
  // tạo PGN
  const g: DeliveryNote = { id: newId('g'), no: r.no.replace(/LXK-\w+-/, 'PGN-'), releaseId: r.id, customerId: r.customerId, locationId: r.locationId, status: 'Chờ giao', history: [] };
  log(g, 'Chờ giao', 'system', 'Tự sinh khi LXK Đã xuất kho');
  s.deliveries.unshift(g);
  return g;
}

// ---- Giao nhận ----
export interface DeliveryInput {
  arrivedAt: string;
  gps: { distanceM: number; flagged: boolean };
  seals: NonNullable<DeliveryNote['seals']>;
  readings: DeliveryReading[];
  receiver: NonNullable<DeliveryNote['receiver']>;
  opinion: 'Đồng ý' | 'Có khiếu nại';
  complaint?: DeliveryNote['complaint'];
  photos: string[];
}
/** GN-R1: lưu trên máy khi mất mạng; khi online thì xác nhận ngay */
export function submitDelivery(s: ErpState, a: Actor, deliveryId: string, input: DeliveryInput, offline: boolean) {
  const g = byId(s.deliveries, deliveryId)!;
  Object.assign(g, input, { finishedAt: nowISO(), deviceSignedAt: nowISO() });
  if (offline) { setStatus(g, 'Đã ký – chờ đồng bộ', a.id, 'Mất mạng – lưu trên máy'); return g; }
  g.serverReceivedAt = nowISO();
  finalizeDelivery(s, a, g);
  return g;
}
export function syncDelivery(s: ErpState, a: Actor, deliveryId: string, deviceMinutesSkew = 0) {
  const g = byId(s.deliveries, deliveryId)!;
  if (g.status !== 'Đã ký – chờ đồng bộ') return g;
  g.serverReceivedAt = nowISO();
  g.clockSkewFlag = Math.abs(deviceMinutesSkew) > PARAMS.clockSkewMin;
  finalizeDelivery(s, a, g, 'Đồng bộ thành công');
  return g;
}
function finalizeDelivery(s: ErpState, a: Actor, g: DeliveryNote, note?: string) {
  const r = byId(s.releases, g.releaseId)!;
  const o = byId(s.orders, r.orderId)!;
  const c = customer(s, g.customerId);
  if (g.opinion === 'Có khiếu nại' && g.complaint?.type === 'Số lượng') {
    setStatus(g, 'Khách khiếu nại', a.id, g.complaint.note);
    const lr: LossReport = {
      id: newId('lr'), no: nextNo(s, 'BBKN'), kind: 'Khiếu nại số lượng', deliveryId: g.id, releaseId: r.id, openedAt: nowISO(),
      reason: g.complaint.note, exportL15: (r.readings ?? []).reduce((acc, x) => acc + x.l15, 0), deliverL15: (g.readings ?? []).reduce((acc, x) => acc + x.l15, 0),
      normPct: product(s, r.lines[0].productId).lossNormPct, status: 'Mở', history: [],
    };
    log(lr, 'Mở', 'system', 'Khách chọn "Có khiếu nại số lượng"');
    s.lossReports.unshift(lr);
    notify(s, [o.salesRepId, 'DIEUDO', 'TPKD'], 'Khách khiếu nại số lượng', `${g.no} · ${c.short}: ${g.complaint.note}`, '/claims', 'danger');
    return;
  }
  confirmDelivery(s, a, g, note);
}
/** GN-R2..R6 */
function confirmDelivery(s: ErpState, a: Actor, g: DeliveryNote, note?: string) {
  const r = byId(s.releases, g.releaseId)!;
  const o = byId(s.orders, r.orderId)!;
  const c = customer(s, g.customerId);
  const w = byId(s.warehouses, r.warehouseId)!;
  setStatus(g, 'Đã xác nhận', a.id, note);
  setStatus(r, 'Đã giao', 'system', `${g.no} đã xác nhận`);
  const expL15 = (r.readings ?? []).reduce((acc, x) => acc + x.l15, 0);
  const delL15 = (g.readings ?? []).reduce((acc, x) => acc + x.l15, 0);
  const avg = w.avgCost[r.lines[0].productId];
  if (r.tripId) {
    journal(s, 'PGN Đã xác nhận', g.no, '632', '157', delL15 * avg);
    const norm = product(s, r.lines[0].productId).lossNormPct;
    const lc = lossCalc(expL15, delL15, norm);
    const sealBad = (g.seals ?? []).some(x => !x.intact || x.actual !== x.expected);
    if (lc.loss > 0) journal(s, 'Hao hụt trong định mức', g.no, '632', '157', Math.min(lc.loss, lc.normL15) * avg);
    if (lc.over || sealBad) {
      const lr: LossReport = {
        id: newId('lr'), no: nextNo(s, 'BBHH'), kind: 'Hao hụt', deliveryId: g.id, releaseId: r.id, openedAt: nowISO(),
        reason: sealBad ? 'Niêm chì không nguyên vẹn hoặc sai số (GN-R3)' : `Hao hụt vận chuyển ${lc.lossPct.toFixed(2).replace('.', ',')}% vượt định mức ${String(norm).replace('.', ',')}%`,
        exportL15: expL15, deliverL15: delL15, normPct: norm, status: 'Mở', history: [],
      };
      log(lr, 'Mở', 'system', 'Tự mở khi PGN xác nhận (GN-R2)');
      s.lossReports.unshift(lr);
      notify(s, ['THUKHO', 'DIEUDO', 'GD'], sealBad ? 'Niêm chì bất thường' : 'Hao hụt vượt định mức', `${g.no} · ${c.short} · ${lr.reason}`, '/claims', 'danger');
    }
  }
  notify(s, [o.salesRepId], 'Giao xong, PGN đã xác nhận', `${g.no} · ${c.short} · ${delL15.toLocaleString('vi-VN')} L15. Đã gửi PDF cho khách qua Zalo`, `/orders/${o.id}`, 'success');
  // HD-R1: tạo HĐ nháp
  const inv = draftInvoice(s, g);
  if (c.autoInvoice) issueInvoice(s, { id: 'system', role: 'KTBH' }, inv.id);
  else notify(s, ['KTBH'], 'HĐ nháp chờ phát hành', `Từ ${g.no} · ${c.short}`, '/invoices', 'info');
  // DH-R5: đóng đơn khi giao đủ
  const prog = orderProgress(s, o);
  if (prog.delivery === 'Đã giao đủ' && ['Đang thực hiện', 'Đã duyệt'].includes(o.status)) setStatus(o, 'Đã giao đủ', 'system', 'Mọi dòng giao trong dung sai');
  // chuyến kết thúc khi mọi LXK đã giao / hủy
  if (r.tripId) {
    const t = byId(s.trips, r.tripId)!;
    if (t.releaseIds.every(id => ['Đã giao', 'Đã hủy'].includes(byId(s.releases, id)!.status))) setStatus(t, 'Kết thúc', 'system', 'Mọi lệnh đã giao');
  }
  // cập nhật % thực hiện hợp đồng (DH-R7)
  const ct = c.contractId ? byId(s.contracts, c.contractId) : undefined;
  if (ct) ct.deliveredLiters += delL15;
}
/** E05: chốt số với khách → PGN Đã xác nhận với số đã chốt */
export function resolveComplaint(s: ErpState, a: Actor, lossReportId: string, agreedL15: number, conclusion: string) {
  const lr = byId(s.lossReports, lossReportId)!;
  const g = byId(s.deliveries, lr.deliveryId)!;
  if (!conclusion) throw new ActionError('Ghi kết luận đối chiếu với khách');
  const total = (g.readings ?? []).reduce((acc, x) => acc + x.l15, 0);
  if (g.readings?.length) {
    const diff = agreedL15 - total;
    const r0 = g.readings[0];
    r0.l15 += diff; r0.liters = Math.round(r0.l15 / r0.vcf);
  }
  lr.agreedL15 = agreedL15; lr.conclusion = conclusion; lr.deliverL15 = agreedL15;
  setStatus(lr, 'Đóng', a.id, `Chốt ${agreedL15.toLocaleString('vi-VN')} L15 với khách: ${conclusion}`);
  confirmDelivery(s, a, g, `Chốt số sau khiếu nại: ${agreedL15.toLocaleString('vi-VN')} L15`);
}
/** GN-R2: biên bản hao hụt xác định nguyên nhân */
export function concludeLoss(s: ErpState, a: Actor, lossReportId: string, data: { cause: 'Khách quan' | 'Lỗi cá nhân'; faultUserId?: string; conclusion: string }) {
  const lr = byId(s.lossReports, lossReportId)!;
  if (!data.conclusion) throw new ActionError('Ghi kết luận biên bản');
  if (data.cause === 'Lỗi cá nhân' && !data.faultUserId) throw new ActionError('Chọn người chịu lỗi');
  Object.assign(lr, data);
  setStatus(lr, 'Đã xác định lỗi', a.id, `${data.cause}${data.faultUserId ? ' – ' + byId(s.users, data.faultUserId)?.name : ''}`);
}
export function closeLoss(s: ErpState, a: Actor, lossReportId: string) {
  const lr = byId(s.lossReports, lossReportId)!;
  const r = byId(s.releases, lr.releaseId)!;
  const w = byId(s.warehouses, r.warehouseId)!;
  const lc = lossCalc(lr.exportL15, lr.deliverL15, lr.normPct);
  const overL15 = Math.max(0, lc.loss - lc.normL15);
  const amt = overL15 * w.avgCost[r.lines[0].productId];
  if (lr.cause === 'Lỗi cá nhân') journal(s, 'Hao hụt vượt định mức – lỗi cá nhân', lr.no, `1388 (${byId(s.users, lr.faultUserId)?.name})`, '157', amt);
  else journal(s, 'Hao hụt vượt định mức – không xác định lỗi', lr.no, '632', '157', amt);
  setStatus(lr, 'Đóng', a.id, 'Đã duyệt biên bản, ghi bút toán');
}

// =============== Hóa đơn ===============
function draftInvoice(s: ErpState, g: DeliveryNote): Invoice {
  const r = byId(s.releases, g.releaseId)!;
  const o = byId(s.orders, r.orderId)!;
  const c = customer(s, o.customerId);
  const byProduct = new Map<string, number>();
  for (const x of g.readings ?? []) byProduct.set(x.productId, (byProduct.get(x.productId) ?? 0) + (o.billingBasis === 'L15' ? x.l15 : x.liters));
  const lines = [...byProduct].map(([pid, q]) => invoiceLine(product(s, pid), q, o.lines.find(l => l.productId === pid)!.price));
  const inv: Invoice = {
    id: newId('i'), template: '1', symbol: 'C26TXD', customerId: c.id, orderId: o.id, deliveryIds: [g.id], date: g.finishedAt ?? nowISO(),
    dueDate: addDays(g.finishedAt ?? nowISO(), c.paymentTermDays), lines, total: invoiceTotal(lines), paid: 0, status: 'Nháp', createdAt: nowISO(), history: [],
  };
  log(inv, 'Nháp', 'system', `Tự sinh từ ${g.no}`);
  s.invoices.unshift(inv);
  return inv;
}
/** HD-R4..R6 */
export function issueInvoice(s: ErpState, a: Actor, invoiceId: string) {
  const inv = byId(s.invoices, invoiceId)!;
  if (!['Nháp', 'Lỗi phát hành'].includes(inv.status)) throw new ActionError('Chỉ phát hành được HĐ nháp hoặc lỗi');
  if (inv.deliveryIds.some(id => byId(s.deliveries, id)?.status === 'Khách khiếu nại')) throw new ActionError('Không lập HĐ cho PGN đang khách khiếu nại (HD-R8)');
  if (inv.status === 'Lỗi phát hành' && inv.error) throw new ActionError('Hóa đơn đang lỗi: sửa nguyên nhân rồi gửi lại', [inv.error]);
  setStatus(inv, 'Đã gửi CQT', a.id);
  const n = (s.seq.HD = (s.seq.HD ?? 1240) + 1);
  inv.number = String(n).padStart(7, '0');
  inv.cqtCode = `M1-26-${inv.number}-${Math.random().toString(16).slice(2, 6).toUpperCase()}`;
  setStatus(inv, 'Đã cấp mã', 'system', `Mã CQT ${inv.cqtCode}`);
  if (inv.adjustsId) journal(s, 'Hóa đơn điều chỉnh giảm', inv.number, '511; 33311', '131', -inv.total);
  else journal(s, 'Hóa đơn Đã cấp mã', inv.number, '131', '511; 33311', inv.total);
  setStatus(inv, 'Đã gửi khách', 'system', 'Gửi PDF + XML qua email/Zalo');
  maybeComplete(s, inv.orderId);
}
export function fixInvoiceError(s: ErpState, a: Actor, invoiceId: string, note: string) {
  const inv = byId(s.invoices, invoiceId)!;
  inv.error = undefined;
  log(inv, inv.status, a.id, `Đã sửa: ${note}`);
}
/** HD-R7, E06: HĐ điều chỉnh giảm, luôn liên kết HĐ gốc */
export function adjustInvoice(s: ErpState, a: Actor, invoiceId: string, qtyDelta: number, reason: string) {
  const inv = byId(s.invoices, invoiceId)!;
  if (!reason) throw new ActionError('Ghi lý do điều chỉnh');
  const l0 = inv.lines[0];
  const line = invoiceLine(product(s, l0.productId), qtyDelta, l0.priceInclVat);
  const adj: Invoice = {
    id: newId('i'), template: inv.template, symbol: inv.symbol, customerId: inv.customerId, orderId: inv.orderId, deliveryIds: inv.deliveryIds,
    date: nowISO(), dueDate: inv.dueDate, lines: [line], total: invoiceTotal([line]), paid: 0, status: 'Nháp', adjustsId: inv.id, createdAt: nowISO(), history: [],
  };
  log(adj, 'Nháp', a.id, `Điều chỉnh ${qtyDelta < 0 ? 'giảm' : 'tăng'} cho HĐ ${inv.number}: ${reason}`);
  s.invoices.unshift(adj);
  issueInvoice(s, a, adj.id);
  inv.total += adj.total; // công nợ giảm theo
  setStatus(inv, 'Đã điều chỉnh', a.id, `HĐ điều chỉnh ${adj.number}`);
  adj.total = 0; // số tiền điều chỉnh đã trừ thẳng vào công nợ HĐ gốc
  return adj;
}
function maybeComplete(s: ErpState, orderId: string) {
  const o = byId(s.orders, orderId);
  if (!o || !['Đã giao đủ', 'Đóng thiếu'].includes(o.status)) return;
  const p = orderProgress(s, o);
  if (p.invoice === 'Đã xuất đủ' && p.payment === 'Đã thu đủ') setStatus(o, 'Hoàn tất', 'system', 'Đã giao, xuất HĐ và thu đủ');
}

// =============== Thu tiền ===============
function postAllocations(s: ErpState, allocations: Allocation[], docNo: string, account: '111' | '112') {
  const customers = new Set<string>();
  for (const al of allocations) {
    const inv = byId(s.invoices, al.invoiceId)!;
    inv.paid += al.amount;
    customers.add(inv.customerId);
    journal(s, account === '112' ? 'Thu chuyển khoản' : 'Thu tiền mặt', `${docNo} → HĐ ${inv.number}`, account, '131', al.amount);
    maybeComplete(s, inv.orderId);
  }
  return customers;
}
function postTxn(s: ErpState, t: BankTxn, by: string) {
  const custs = postAllocations(s, t.allocations, t.bankRef, '112');
  if (t.customerId && (t.overpay ?? 0) > 0) {
    customer(s, t.customerId).prepaidBalance += t.overpay!;
    journal(s, 'Khách trả trước / tiền thừa', t.bankRef, '112', `131 (dư Có ${customer(s, t.customerId).short})`, t.overpay!);
  }
  t.status = 'Đã hạch toán'; t.confirmedBy = by;
  if (t.customerId) custs.add(t.customerId);
  const released = [...custs].flatMap(cid => recheckHolds(s, cid));
  if (t.customerId) {
    const c = customer(s, t.customerId);
    notify(s, [c.salesRepId], 'Tiền về đã khớp', `${c.short} · ${t.amount.toLocaleString('vi-VN')} ₫${released.length ? ' · giải phóng ' + released.join(', ') : ''}`, `/debts/${c.id}`, 'success');
  }
  return released;
}
/** Đồng bộ sao kê + tự khớp (10.2) */
export function runBankSync(s: ErpState) {
  const out: { txn: BankTxn; released: string[] }[] = [];
  for (const t of s.bankTxns.filter(x => x.status === 'Mới')) {
    const m = matchTxn(s, t);
    Object.assign(t, { status: m.status, matchRule: m.rule, customerId: m.customerId, allocations: m.allocations, overpay: m.overpay, note: m.reason });
    const released = m.status === 'Tự khớp' ? postTxn(s, t, 'system') : [];
    out.push({ txn: t, released });
  }
  return out;
}
/** TT-R2: KT công nợ xác nhận một chạm hoặc sửa phân bổ */
export function confirmTxn(s: ErpState, a: Actor, txnId: string, customerId: string, allocations: Allocation[], saveAccount = false) {
  const t = byId(s.bankTxns, txnId)!;
  const sum = allocations.reduce((acc, x) => acc + x.amount, 0);
  if (sum > t.amount) throw new ActionError('Tổng phân bổ vượt số tiền giao dịch');
  for (const al of allocations) {
    const inv = byId(s.invoices, al.invoiceId)!;
    if (al.amount > invBalance(inv)) throw new ActionError(`Phân bổ vào HĐ ${inv.number} vượt số dư còn lại`);
  }
  t.customerId = customerId; t.allocations = allocations.filter(x => x.amount > 0); t.overpay = t.amount - sum;
  if (saveAccount) { const c = customer(s, customerId); if (!c.bankAccounts.includes(t.fromAccount)) c.bankAccounts.push(t.fromAccount); }
  return postTxn(s, t, a.id);
}
export function suggestAllocation(s: ErpState, customerId: string, amount: number) { return allocate(s, customerId, amount); }
export function markNonSales(s: ErpState, a: Actor, txnId: string, note: string) {
  const t = byId(s.bankTxns, txnId)!;
  t.status = 'Không thuộc bán hàng'; t.note = note || 'Chuyển KT ngân hàng xử lý'; t.confirmedBy = a.id;
}
/** TT-R7 */
export function unallocateTxn(s: ErpState, a: Actor, txnId: string, reason: string) {
  if (!reason) throw new ActionError('Bắt buộc ghi lý do hủy phân bổ (TT-R7)');
  const t = byId(s.bankTxns, txnId)!;
  for (const al of t.allocations) {
    const inv = byId(s.invoices, al.invoiceId)!; inv.paid -= al.amount;
    journal(s, 'Hủy phân bổ', `${t.bankRef} → HĐ ${inv.number}`, '131', '112', al.amount);
  }
  if (t.customerId && (t.overpay ?? 0) > 0) customer(s, t.customerId).prepaidBalance -= t.overpay!;
  Object.assign(t, { status: 'Chưa xác định', allocations: [], overpay: 0, customerId: undefined, matchRule: undefined, note: `Hủy phân bổ bởi ${byId(s.users, a.id)?.name}: ${reason}` });
}
/** TT-R5 */
export function createCashReceipt(s: ErpState, a: Actor, customerId: string, amount: number, allocations: Allocation[]) {
  const no = nextNo(s, 'PT');
  const rc = { id: newId('pt'), no, customerId, amount, at: nowISO(), status: 'Đã hạch toán' as const, allocations, by: a.id };
  s.receipts.unshift(rc);
  postAllocations(s, allocations, no, '111');
  const left = amount - allocations.reduce((acc, x) => acc + x.amount, 0);
  if (left > 0) customer(s, customerId).prepaidBalance += left;
  recheckHolds(s, customerId);
  return rc;
}
export function logDunning(s: ErpState, a: Actor, customerId: string, data: { invoiceId?: string; channel: 'Gọi điện' | 'Zalo' | 'Gặp trực tiếp'; result: string; promiseDate?: string }) {
  if (!data.result) throw new ActionError('Ghi kết quả nhắc nợ');
  s.dunning.unshift({ id: newId('dn'), customerId, at: nowISO(), by: a.id, ...data });
}
export function setSalesLock(s: ErpState, a: Actor, customerId: string, lock: boolean, reason: string) {
  if (!['GD', 'KTT'].includes(a.role)) throw new ActionError('Chỉ Giám đốc hoặc Kế toán trưởng được khóa / mở khóa bán');
  const c = customer(s, customerId);
  if (lock) {
    if (!reason) throw new ActionError('Ghi lý do khóa bán');
    c.salesLock = { by: a.id, at: nowISO(), reason };
    for (const r of s.releases.filter(x => x.customerId === c.id && ['Mới', 'Đã gán xe', 'Tài xế đã nhận'].includes(x.status))) {
      r.holdReason = `Khách bị khóa bán: ${reason}`; setStatus(r, 'Tạm giữ – công nợ', 'system', r.holdReason);
      const o = byId(s.orders, r.orderId)!; if (o.status !== 'Tạm giữ') { o.prevStatus = o.status; setStatus(o, 'Tạm giữ', 'system', r.holdReason); }
    }
  } else {
    c.salesLock = undefined;
    recheckHolds(s, c.id);
  }
}

// =============== Đổi kỳ giá (GIA-R5, E01) ===============
export function applyPricePeriod(s: ErpState) {
  const p = activePeriod(s);
  const expired: string[] = [], repriced: string[] = [], held: string[] = [];
  for (const q of s.quotes) {
    if (['Nháp', 'Chờ duyệt', 'Đã duyệt', 'Đã gửi', 'Đã chốt'].includes(q.status) && q.lines.some(l => l.periodCode !== p.code)) {
      setStatus(q, 'Hết hiệu lực', 'system', `Kỳ giá ${p.code} có hiệu lực (BG-R3)`);
      closeApprovalsOf(s, q.id);
      expired.push(q.no);
    }
  }
  for (const o of s.orders) {
    if (!['Đã duyệt', 'Đang thực hiện', 'Tạm giữ', 'Chờ duyệt', 'Nháp'].includes(o.status) || o.pricingBasis !== 'Xuất kho') continue;
    const region = locationOf(s, o.customerId, o.locationId)?.region ?? 'V1';
    let changed = false;
    for (const l of o.lines) {
      const exportedAll = s.releases.filter(r => r.orderId === o.id && r.exportedAt && r.lines.some(x => x.orderLineId === l.id))
        .reduce((acc, r) => acc + r.lines.filter(x => x.orderLineId === l.id).reduce((b, x) => b + x.qty, 0), 0) >= l.qty;
      if (exportedAll || l.periodCode === p.code) continue;
      l.periodCode = p.code; l.basePrice = p.base[l.productId][region]; l.price = l.basePrice - l.discount; changed = true;
    }
    if (!changed) continue;
    repriced.push(o.no);
    log(o, o.status, 'system', `Tính lại giá tạm tính theo ${p.code} (GIA-R5)`);
    notify(s, [o.salesRepId], 'Đơn được tính lại giá', `${o.no} · theo kỳ ${p.code}`, `/orders/${o.id}`, 'info');
  }
  for (const r of s.releases.filter(x => ['Mới', 'Đã gán xe', 'Tài xế đã nhận'].includes(x.status))) {
    const hold = holdReasonFor(s, r);
    if (hold) {
      r.holdReason = hold; setStatus(r, 'Tạm giữ – công nợ', 'system', `Đổi kỳ giá làm vượt hạn mức: ${hold}`); held.push(r.no);
      notify(s, ['DIEUDO', byId(s.orders, r.orderId)!.salesRepId], 'Lệnh bị tạm giữ do đổi giá', `${r.no}: ${hold}`, '/dispatch', 'warn');
    }
  }
  return { period: p.code, expired, repriced, held };
}

/** Chạy định kỳ: đổi kỳ giá (GIA-R5), báo giá quá hạn hiệu lực (BG-R3). Trả về mô tả thay đổi hoặc null. */
export function systemTick(s: ErpState): string | null {
  const msgs: string[] = [];
  const p = activePeriod(s);
  if (p.code !== s.appliedPeriod) {
    const r = applyPricePeriod(s);
    s.appliedPeriod = p.code;
    msgs.push(`Kỳ giá ${p.code} có hiệu lực: ${r.expired.length} báo giá hết hiệu lực, ${r.repriced.length} đơn tính lại giá${r.held.length ? `, ${r.held.length} lệnh tạm giữ` : ''}`);
  }
  const t = Date.parse(nowISO());
  for (const q of s.quotes) {
    if (['Nháp', 'Chờ duyệt', 'Đã duyệt', 'Đã gửi', 'Đã chốt'].includes(q.status) && Date.parse(q.validUntil) < t) {
      setStatus(q, 'Hết hiệu lực', 'system', 'Quá hạn hiệu lực (BG-R3)');
      closeApprovalsOf(s, q.id);
      msgs.push(`${q.no} hết hiệu lực`);
    }
  }
  return msgs.length ? msgs.join(' · ') : null;
}

// tiện ích cho UI
export const deliveredFor = deliveredQty;
export function readingFor(s: ErpState, productId: string, no: number, liters: number, tempC: number, density15: number, seal: string, meterStart = 0): CompartmentReading {
  const v = vcf(product(s, productId), tempC, density15);
  return { no, productId, meterStart, meterEnd: meterStart + liters, liters, tempC, density15, vcf: v, l15: toL15(liters, v), seal };
}
export { docAmount };
