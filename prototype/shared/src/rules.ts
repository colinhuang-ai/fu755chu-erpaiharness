// Quy tắc nghiệp vụ thuần (không có giao diện). Mã quy tắc tham chiếu SPEC-BH-10.
import type {
  ApproverLevel, BankTxn, Customer, Driver, ErpState, Invoice, InvoiceLine, Order, PricedLine,
  Product, Quote, Region, ReleaseOrder, Vehicle, Violation, Allocation, DeliveryNote, Role,
} from './types';
import { addDays, calendarDays, daysBetween, minutesBetween, nowISO } from './format';

// ---------------- Tham số (đề xuất, xem mục 17) ----------------
export const PARAMS = {
  discountLimit: { NVKD: 150, TPKD: 300 },       // đ/lít
  creditOverTPKDPct: 10,                           // vượt ≤ 10% → TP KD
  overdueTPKDDays: 15,                             // quá hạn ≤ 15 ngày → TP KD
  graceDays: 0,                                    // Q6
  overdueIgnoreAmount: 100_000,                    // Q6
  qtyTolerancePct: 2,                              // SL-R3/SL-R4
  gpsRadiusM: 300,                                 // GN check-in
  clockSkewMin: 10,                                // GN-R1
  cashLimit: 20_000_000,                           // TT-R5 cảnh báo tiền mặt
};

// ---------------- Màu trạng thái (theo chú giải của spec) ----------------
export type Tone = 'gray' | 'amber' | 'blue' | 'green' | 'red' | 'violet';
const TONE: Record<string, Tone> = {
  'Nháp': 'gray', 'Mới': 'gray', 'Kế hoạch': 'gray', 'Chờ giao': 'gray', 'Chưa giao': 'gray', 'Chưa xuất': 'gray', 'Chưa thu': 'gray',
  'Chờ duyệt': 'amber', 'Bị trả lại': 'amber', 'Đã gán xe': 'amber', 'Gợi ý': 'amber', 'Chưa xác định': 'amber',
  'Khách khiếu nại': 'amber', 'Mở': 'amber', 'Đã ký – chờ đồng bộ': 'amber', 'Đã xác định lỗi': 'amber',
  'Đã duyệt': 'blue', 'Đã gửi': 'blue', 'Đang thực hiện': 'blue', 'Tài xế đã nhận': 'blue', 'Đang xuất': 'blue',
  'Đã xuất kho': 'blue', 'Đang giao': 'blue', 'Đang chạy': 'blue', 'Đã gửi CQT': 'blue', 'Đã cấp mã': 'blue',
  'Giao một phần': 'blue', 'Xuất một phần': 'blue', 'Thu một phần': 'blue', 'Tự khớp': 'blue', 'Mới ': 'gray',
  'Đã chốt': 'green', 'Đã giao đủ': 'green', 'Hoàn tất': 'green', 'Đã giao': 'green', 'Kết thúc': 'green',
  'Đã xác nhận': 'green', 'Đã gửi khách': 'green', 'Đã thu đủ': 'green', 'Đã hạch toán': 'green', 'Đã xuất đủ': 'green',
  'Đóng': 'green', 'Đã thu': 'green',
  'Khách từ chối': 'red', 'Hết hiệu lực': 'red', 'Đã hủy': 'red', 'Lỗi phát hành': 'red', 'Có quá hạn': 'red',
  'Đã hủy nháp': 'red', 'Bị thay thế': 'red', 'Trả lại': 'red',
  'Tạm giữ': 'violet', 'Tạm giữ – công nợ': 'violet', 'Đóng thiếu': 'violet', 'Đã điều chỉnh': 'violet',
  'Không thuộc bán hàng': 'gray',
  // SPEC-BH-50 – kênh Sales thị trường
  'Đã đăng ký': 'gray', 'Chờ xét duyệt': 'amber', 'Bổ sung hồ sơ': 'amber', 'Chờ ký hợp đồng': 'amber',
  'Hoạt động': 'green', 'Tạm ngưng': 'violet', 'Chấm dứt': 'red', 'Từ chối': 'red',
  'Bảo vệ – chờ đơn đầu': 'blue', 'Bảo vệ – đã có đơn': 'green', 'Hết bảo vệ': 'gray', 'Bị chặn trùng': 'red',
  'Tranh chấp': 'violet', 'Chờ xác minh': 'amber',
  'Chờ khách trả': 'gray', 'Đủ điều kiện': 'blue', 'Trong bảng kỳ': 'blue', 'Đã chi': 'green',
  'Không đủ điều kiện': 'red', 'Chờ Sales xác nhận': 'amber', 'Có khiếu nại': 'violet', 'Chuyển kỳ sau': 'gray',
  'Hiệu lực': 'green', 'Hết hạn': 'gray',
};
export const toneOf = (status: string): Tone => TONE[status] ?? 'gray';

export const ROLE_LABEL: Record<Role, string> = {
  NVKD: 'NV kinh doanh', TPKD: 'TP kinh doanh', GD: 'Giám đốc', DIEUDO: 'Điều độ', THUKHO: 'Thủ kho',
  TAIXE: 'Tài xế', KTBH: 'KT bán hàng', KTCN: 'KT công nợ', THUQUY: 'Thủ quỹ', KTT: 'Kế toán trưởng',
  QLK: 'Quản lý kênh', STT: 'Sales thị trường',
};

// ---------------- Tra cứu ----------------
export const byId = <T extends { id: string }>(arr: T[], id?: string) => arr.find(x => x.id === id);
export const product = (s: ErpState, id: string) => byId(s.products, id)!;
export const customer = (s: ErpState, id: string) => byId(s.customers, id)!;
export const userName = (s: ErpState, id?: string) => id === 'system' ? 'Hệ thống' : (byId(s.users, id)?.name ?? '—');
export const locationOf = (s: ErpState, customerId: string, locationId?: string) =>
  customer(s, customerId)?.locations.find(l => l.id === locationId);

export function nextNo(s: ErpState, prefix: string, mid = ''): string {
  const key = prefix + mid;
  const n = (s.seq[key] ?? 0) + 1;
  s.seq[key] = n;
  const pad = prefix === 'PT' || prefix === 'CX' ? 5 : 5;
  return `${prefix}-${mid ? mid + '-' : ''}2611-${String(n).padStart(pad, '0')}`;
}

// ---------------- 4.1 Giá ----------------
export function activePeriod(s: ErpState, atISO = nowISO()) {
  const t = new Date(atISO).getTime();
  return [...s.pricePeriods]
    .filter(p => new Date(p.effectiveFrom).getTime() <= t)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
}
export function upcomingPeriod(s: ErpState, atISO = nowISO()) {
  const t = new Date(atISO).getTime();
  return [...s.pricePeriods]
    .filter(p => new Date(p.effectiveFrom).getTime() > t)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
}
/** GIA-R2: nguồn chiết khấu theo thứ tự ưu tiên */
export function discountFor(c: Customer, productId: string) {
  return { value: c.discountPolicy.perLiter[productId] ?? 0, source: c.discountPolicy.source };
}
/** GIA-R1..R3: dựng dòng giá đầy đủ */
export function priceLine(s: ErpState, productId: string, region: Region, discount: number, qty: number, atISO = nowISO()): Omit<PricedLine, 'id'> {
  const p = activePeriod(s, atISO);
  const base = p.base[productId][region];
  return { productId, qty, periodCode: p.code, basePrice: base, discount, price: base - discount };
}
export const lineAmount = (l: { qty: number; price: number }) => l.qty * l.price;
export const docAmount = (lines: { qty: number; price: number }[]) => lines.reduce((a, l) => a + lineAmount(l), 0);
export const docLiters = (lines: { qty: number }[]) => lines.reduce((a, l) => a + l.qty, 0);

/** GIA-R6: so giá bán (chưa thuế, trừ BVMT) với giá vốn bình quân kho xuất */
export function belowCost(s: ErpState, line: { productId: string; price: number }, warehouseId: string) {
  const w = byId(s.warehouses, warehouseId);
  const p = product(s, line.productId);
  if (!w) return false;
  const net = line.price / (1 + p.vatRate);
  return net < w.avgCost[line.productId];
}

// ---------------- 4.2 VCF / L15 (ASTM D1250 bảng 54B, xấp xỉ) ----------------
export function vcf(p: Pick<Product, 'group'>, tempC: number, density15: number): number {
  const [K0, K1] = p.group === 'gasoline' ? [346.4228, 0.4388] : [186.9696, 0.4862];
  const alpha = K0 / (density15 * density15) + K1 / density15;
  const dt = tempC - 15;
  return Math.round(Math.exp(-alpha * dt * (1 + 0.8 * alpha * dt)) * 10000) / 10000;
}
export const toL15 = (liters: number, v: number) => Math.round(liters * v);

// ---------------- Tiến độ đơn (3.3) ----------------
const LIVE_RELEASE = ['Mới', 'Tạm giữ – công nợ', 'Đã gán xe', 'Tài xế đã nhận', 'Đang xuất', 'Đã xuất kho', 'Đang giao', 'Đã giao'];
const ISSUED_INV = ['Đã cấp mã', 'Đã gửi khách', 'Đã điều chỉnh'];

export const releasesOfOrder = (s: ErpState, orderId: string) => s.releases.filter(r => r.orderId === orderId);
export const deliveryOfRelease = (s: ErpState, releaseId: string) => s.deliveries.find(d => d.releaseId === releaseId);

/** Số lượng giao đã xác nhận theo mặt hàng (theo cơ sở tính tiền) */
export function deliveredQty(s: ErpState, orderId: string, productId: string, basis: 'L15' | 'Lít thực tế' = 'L15') {
  let q = 0;
  for (const r of releasesOfOrder(s, orderId)) {
    const d = deliveryOfRelease(s, r.id);
    if (!d || d.status !== 'Đã xác nhận' || !d.readings) continue;
    for (const rd of d.readings) if (rd.productId === productId) q += basis === 'L15' ? rd.l15 : rd.liters;
  }
  return q;
}
export function releasedQty(s: ErpState, orderId: string, productId: string) {
  return releasesOfOrder(s, orderId).filter(r => LIVE_RELEASE.includes(r.status))
    .flatMap(r => r.lines).filter(l => l.productId === productId).reduce((a, l) => a + l.qty, 0);
}
export function invoicedQty(s: ErpState, orderId: string, productId: string) {
  return s.invoices.filter(i => i.orderId === orderId && ISSUED_INV.includes(i.status))
    .flatMap(i => i.lines).filter(l => l.productId === productId).reduce((a, l) => a + l.qty, 0);
}

export type DeliveryProgress = 'Chưa giao' | 'Giao một phần' | 'Đã giao đủ';
export type InvoiceProgress = 'Chưa xuất' | 'Xuất một phần' | 'Đã xuất đủ';
export type PaymentProgress = 'Chưa thu' | 'Thu một phần' | 'Đã thu đủ' | 'Có quá hạn';

export function orderProgress(s: ErpState, o: Order) {
  const tol = PARAMS.qtyTolerancePct / 100;
  let ordered = 0, delivered = 0, invoiced = 0, allFull = true;
  for (const l of o.lines) {
    const dq = deliveredQty(s, o.id, l.productId, o.billingBasis);
    ordered += l.qty; delivered += dq; invoiced += invoicedQty(s, o.id, l.productId);
    if (dq < l.qty * (1 - tol)) allFull = false;
  }
  const delivery: DeliveryProgress = delivered === 0 ? 'Chưa giao' : allFull || o.status === 'Đóng thiếu' ? 'Đã giao đủ' : 'Giao một phần';
  const invoice: InvoiceProgress = invoiced === 0 ? 'Chưa xuất' : invoiced >= delivered && delivered > 0 ? 'Đã xuất đủ' : 'Xuất một phần';
  const invs = s.invoices.filter(i => i.orderId === o.id && ISSUED_INV.includes(i.status));
  const total = invs.reduce((a, i) => a + i.total, 0), paid = invs.reduce((a, i) => a + i.paid, 0);
  const overdue = invs.some(i => isOverdue(i));
  const payment: PaymentProgress = overdue ? 'Có quá hạn' : paid === 0 ? 'Chưa thu' : paid >= total && invoice === 'Đã xuất đủ' ? 'Đã thu đủ' : 'Thu một phần';
  return { delivery, invoice, payment, ordered, delivered, invoiced, total, paid };
}

// ---------------- 4.3 Hạn mức, nợ quá hạn ----------------
export const invBalance = (i: Invoice) => i.total - i.paid;
export function isOverdue(i: Invoice, atISO = nowISO()) {
  if (!ISSUED_INV.includes(i.status)) return false;
  return new Date(addDays(i.dueDate, PARAMS.graceDays)).getTime() < new Date(atISO).getTime()
    && invBalance(i) > PARAMS.overdueIgnoreAmount;
}
export const overdueDays = (i: Invoice, atISO = nowISO()) => Math.max(0, calendarDays(i.dueDate, atISO));
export function openInvoices(s: ErpState, customerId: string) {
  return s.invoices.filter(i => i.customerId === customerId && ISSUED_INV.includes(i.status) && invBalance(i) > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
export function overdueInvoices(s: ErpState, customerId: string, atISO = nowISO()) {
  return openInvoices(s, customerId).filter(i => isOverdue(i, atISO));
}

/** Giá trị phần còn lại chưa giao của đơn đã duyệt */
function undeliveredValue(s: ErpState, o: Order) {
  return o.lines.reduce((a, l) => a + Math.max(0, l.qty - deliveredQty(s, o.id, l.productId, o.billingBasis)) * l.price, 0);
}
/** Giá trị đã giao (PGN xác nhận) nhưng chưa có HĐ cấp mã */
function deliveredNotInvoicedValue(s: ErpState, o: Order) {
  return o.lines.reduce((a, l) => {
    const d = deliveredQty(s, o.id, l.productId, o.billingBasis) - invoicedQty(s, o.id, l.productId);
    return a + Math.max(0, d) * l.price;
  }, 0);
}

export interface Exposure {
  limit: number; receivable: number; deliveredNotInvoiced: number; approvedUndelivered: number;
  pending: number; prepaid: number; projected: number; available: number; over: number; overPct: number;
}
/** Dư nợ dự kiến (4.3). `extra` = giá trị đơn đang xét chưa có trong dữ liệu. */
export function exposure(s: ErpState, customerId: string, opts: { excludeOrderId?: string; extra?: number } = {}): Exposure {
  const c = customer(s, customerId);
  const receivable = openInvoices(s, customerId).reduce((a, i) => a + invBalance(i), 0);
  let dni = 0, au = 0, pending = 0;
  for (const o of s.orders) {
    if (o.customerId !== customerId || o.id === opts.excludeOrderId) continue;
    if (['Đã duyệt', 'Đang thực hiện', 'Tạm giữ', 'Đã giao đủ', 'Đóng thiếu'].includes(o.status)) {
      dni += deliveredNotInvoicedValue(s, o);
      if (['Đã duyệt', 'Đang thực hiện', 'Tạm giữ'].includes(o.status)) au += undeliveredValue(s, o);
    } else if (o.status === 'Chờ duyệt') pending += docAmount(o.lines);
  }
  pending += opts.extra ?? 0;
  const projected = receivable + dni + au + pending - c.prepaidBalance;
  const over = Math.max(0, projected - c.creditLimit);
  return {
    limit: c.creditLimit, receivable, deliveredNotInvoiced: dni, approvedUndelivered: au, pending,
    prepaid: c.prepaidBalance, projected, available: c.creditLimit - projected, over,
    overPct: c.creditLimit ? (over / c.creditLimit) * 100 : 0,
  };
}

// ---------------- 4.4 Ma trận duyệt ----------------
const LV: Record<ApproverLevel, number> = { TPKD: 1, GD: 2 };
export const maxLevel = (vs: Violation[]): ApproverLevel | undefined =>
  vs.reduce<ApproverLevel | undefined>((m, v) => (!m || LV[v.level] > LV[m] ? v.level : m), undefined);

export interface CheckResult {
  violations: Violation[];
  finalLevel?: ApproverLevel;
  auto: boolean;
  exposure?: Exposure;
  overdue: Invoice[];
  escalatedSelf?: boolean;
}

function discountViolations(s: ErpState, lines: PricedLine[], warehouseId: string | undefined): Violation[] {
  const vs: Violation[] = [];
  const maxCk = Math.max(0, ...lines.map(l => l.discount));
  if (maxCk > PARAMS.discountLimit.NVKD) {
    vs.push({
      code: 'DISCOUNT', label: 'Chiết khấu vượt mức NV',
      detail: `CK ${maxCk} đ/lít > mức NV ${PARAMS.discountLimit.NVKD} đ/lít`,
      level: maxCk <= PARAMS.discountLimit.TPKD ? 'TPKD' : 'GD',
    });
  }
  if (warehouseId) {
    const bad = lines.filter(l => belowCost(s, l, warehouseId));
    if (bad.length) vs.push({
      code: 'BELOW_COST', label: 'Giá dưới giá vốn',
      detail: bad.map(l => product(s, l.productId).short).join(', ') + ' thấp hơn giá vốn bình quân kho xuất',
      level: 'GD',
    });
  }
  return vs;
}

/** BG-R2 */
export function checkQuote(s: ErpState, q: Quote, actorRole?: Role): CheckResult {
  const vs = discountViolations(s, q.lines, q.warehouseId);
  return finalize(vs, actorRole, { overdue: [] });
}

/** DH-R1: kiểm tra khi gửi đơn */
export function checkOrder(s: ErpState, o: Order, actorRole?: Role): CheckResult {
  const c = customer(s, o.customerId);
  const vs: Violation[] = [];
  const value = docAmount(o.lines);
  const ex = exposure(s, o.customerId, { excludeOrderId: o.id, extra: value });
  const od = overdueInvoices(s, o.customerId);
  if (c.salesLock) vs.push({ code: 'LOCKED', label: 'Khách đang khóa bán', detail: c.salesLock.reason, level: 'GD' });
  if (!c.prepaid && ex.over > 0) {
    vs.push({
      code: 'CREDIT', label: 'Vượt hạn mức công nợ',
      detail: `Vượt ${Math.round(ex.over).toLocaleString('vi-VN')} ₫ (${ex.overPct.toFixed(1).replace('.', ',')}%)`,
      level: ex.overPct <= PARAMS.creditOverTPKDPct ? 'TPKD' : 'GD',
    });
  }
  if (od.length) {
    const maxD = Math.max(...od.map(i => overdueDays(i)));
    vs.push({
      code: 'OVERDUE', label: 'Có nợ quá hạn',
      detail: `${od.length} HĐ quá hạn, lâu nhất ${maxD} ngày`,
      level: maxD <= PARAMS.overdueTPKDDays ? 'TPKD' : 'GD',
    });
  }
  vs.push(...discountViolations(s, o.lines, o.suggestedWarehouseId));
  return finalize(vs, actorRole, { exposure: ex, overdue: od });
}

/** DUY-R1, DUY-R3 */
function finalize(vs: Violation[], actorRole: Role | undefined, extra: Pick<CheckResult, 'overdue' | 'exposure'>): CheckResult {
  let finalLevel = maxLevel(vs);
  let escalatedSelf = false;
  if (finalLevel === 'TPKD' && actorRole === 'TPKD') { finalLevel = 'GD'; escalatedSelf = true; }
  return { violations: vs, finalLevel, auto: vs.length === 0, escalatedSelf, ...extra };
}

/** Người dùng có quyền duyệt yêu cầu này ở cấp hiện tại không (DUY-R2, R3) */
export function canApprove(role: Role, userId: string, req: { currentLevel: ApproverLevel; requestedBy: string; status: string }) {
  if (req.status !== 'Chờ duyệt' || req.requestedBy === userId) return false;
  if (role === 'GD') return true;                        // GĐ duyệt thẳng được
  return role === 'TPKD' && req.currentLevel === 'TPKD';
}

// ---------------- 7. Lệnh xuất kho, gán chuyến ----------------
const RESERVING = ['Mới', 'Tạm giữ – công nợ', 'Đã gán xe', 'Tài xế đã nhận', 'Đang xuất'];
/** LX-R1 */
export function availableStock(s: ErpState, warehouseId: string, productId: string, excludeReleaseId?: string) {
  const w = byId(s.warehouses, warehouseId)!;
  const reserved = s.releases
    .filter(r => r.warehouseId === warehouseId && RESERVING.includes(r.status) && r.id !== excludeReleaseId)
    .flatMap(r => r.lines).filter(l => l.productId === productId).reduce((a, l) => a + l.qty, 0);
  return (w.stockL15[productId] ?? 0) - reserved;
}

export interface Issue { level: 'block' | 'warn'; text: string }

const expiredAt = (iso: string, atISO: string) => new Date(iso).getTime() < new Date(atISO).getTime();
const expiringIn = (iso: string, atISO: string, days: number) => daysBetween(atISO, iso) <= days;

/** LX-R3: giấy tờ xe, xe bận */
export function vehicleIssues(s: ErpState, v: Vehicle, atISO = nowISO(), excludeTripId?: string): Issue[] {
  const out: Issue[] = [];
  for (const d of v.docs) {
    if (expiredAt(d.expires, atISO)) out.push({ level: 'block', text: `${d.name} hết hạn ${fmtD(d.expires)}` });
    else if (expiringIn(d.expires, atISO, 15)) out.push({ level: 'warn', text: `${d.name} hết hạn ${fmtD(d.expires)}` });
  }
  const busy = s.trips.find(t => t.vehicleId === v.id && t.id !== excludeTripId && t.status === 'Đang chạy');
  if (busy) out.push({ level: 'block', text: `Xe đang ở chuyến ${busy.no} chưa kết thúc` });
  return out;
}
/** LX-R4: chứng chỉ tài xế, ca, trùng chuyến — chặn cứng */
export function driverIssues(s: ErpState, d: Driver, atISO = nowISO(), excludeTripId?: string): Issue[] {
  const out: Issue[] = [];
  for (const c of d.certs) {
    if (expiredAt(c.expires, atISO)) out.push({ level: 'block', text: `${c.name} hết hạn ${fmtD(c.expires)}` });
    else if (expiringIn(c.expires, atISO, 30)) out.push({ level: 'warn', text: `${c.name} hết hạn ${fmtD(c.expires)}` });
  }
  if (!d.onShift) out.push({ level: 'block', text: 'Không trong ca làm việc' });
  const busy = s.trips.find(t => t.driverId === d.id && t.id !== excludeTripId && t.status === 'Đang chạy');
  if (busy) out.push({ level: 'warn', text: `Đang chạy chuyến ${busy.no}` });
  return out;
}
function fmtD(iso: string) { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; }

/** LX-R3: dung tích ngăn, không trộn mặt hàng. assignments: ngăn → [{productId, qty}] */
export function compartmentIssues(v: Vehicle, assignments: Record<number, { productId: string; qty: number }[]>): Issue[] {
  const out: Issue[] = [];
  for (const c of v.compartments) {
    const items = assignments[c.no] ?? [];
    const total = items.reduce((a, x) => a + x.qty, 0);
    if (total > c.capacity) out.push({ level: 'block', text: `Ngăn ${c.no}: ${total.toLocaleString('vi-VN')} L vượt dung tích ${c.capacity.toLocaleString('vi-VN')} L` });
    if (new Set(items.map(x => x.productId)).size > 1) out.push({ level: 'block', text: `Ngăn ${c.no}: không được trộn hai mặt hàng` });
  }
  return out;
}

/** LX-R5: gợi ý xếp dòng vào ngăn (tham lam: dòng lớn trước, ngăn lớn trước) */
export function suggestCompartments(v: Vehicle, lines: { key: string; productId: string; qty: number }[], used: Set<number> = new Set()) {
  const free = v.compartments.filter(c => !used.has(c.no)).sort((a, b) => b.capacity - a.capacity);
  const result: Record<string, { no: number; qty: number }[]> = {};
  const sorted = [...lines].sort((a, b) => b.qty - a.qty);
  for (const l of sorted) {
    let left = l.qty;
    result[l.key] = [];
    while (left > 0 && free.length) {
      // ưu tiên ngăn vừa khít nhất
      let idx = free.findIndex(c => c.capacity >= left);
      if (idx === -1) idx = 0;
      const c = free.splice(idx, 1)[0];
      const q = Math.min(left, c.capacity);
      result[l.key].push({ no: c.no, qty: q });
      left -= q;
    }
  }
  return result;
}

// ---------------- 8. Hao hụt vận chuyển ----------------
export function lossCalc(exportL15: number, deliverL15: number, normPct: number) {
  const loss = exportL15 - deliverL15;
  const lossPct = exportL15 ? (loss / exportL15) * 100 : 0;
  return { loss, lossPct, normL15: Math.round(exportL15 * normPct / 100), over: lossPct > normPct };
}

// ---------------- 9. Hóa đơn ----------------
/** HD-R2: đơn giá chưa GTGT; chênh lệch làm tròn dồn vào tiền thuế */
export function invoiceLine(p: Product, qty: number, priceInclVat: number): InvoiceLine {
  const gross = Math.round(qty * priceInclVat);
  const unitPrice = Math.round((priceInclVat / (1 + p.vatRate)) * 100) / 100;
  const amount = Math.round(qty * unitPrice);
  return { productId: p.id, qty, priceInclVat, unitPrice, amount, vatRate: p.vatRate, vat: gross - amount };
}
export const invoiceTotal = (lines: InvoiceLine[]) => lines.reduce((a, l) => a + l.amount + l.vat, 0);

// ---------------- 10. Tự khớp sao kê ----------------
export interface MatchResult { rule?: 1 | 2 | 3 | 4; customerId?: string; status: BankTxn['status']; allocations: Allocation[]; overpay: number; reason: string }

const norm = (t: string) => t.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/Đ/g, 'D');

/** TT-R1: phân bổ theo HĐ chỉ định → HĐ có số dư bằng đúng số tiền → FIFO theo hạn */
export function allocate(s: ErpState, customerId: string, amount: number, preferInvoiceIds: string[] = []) {
  const open = openInvoices(s, customerId);
  const allocations: Allocation[] = [];
  let left = amount;
  const take = (i: Invoice) => {
    if (left <= 0) return;
    const already = allocations.find(a => a.invoiceId === i.id)?.amount ?? 0;
    const q = Math.min(left, invBalance(i) - already);
    if (q <= 0) return;
    allocations.push({ invoiceId: i.id, amount: q });
    left -= q;
  };
  preferInvoiceIds.map(id => open.find(i => i.id === id)).forEach(i => i && take(i));
  if (!preferInvoiceIds.length) {
    const exact = open.find(i => invBalance(i) === amount);
    if (exact) take(exact);
  }
  open.forEach(take);
  return { allocations, overpay: Math.max(0, left) };
}

export function matchTxn(s: ErpState, t: BankTxn): MatchResult {
  const content = norm(t.content);
  // Quy tắc 1: số HĐ hoặc số đơn trong nội dung
  const invHit = s.invoices.find(i => i.number && ISSUED_INV.includes(i.status) && content.includes(i.number));
  if (invHit) {
    const r = allocate(s, invHit.customerId, t.amount, [invHit.id]);
    return { rule: 1, customerId: invHit.customerId, status: 'Tự khớp', ...r, reason: `Nội dung chứa số HĐ ${invHit.number}` };
  }
  const ordHit = s.orders.find(o => content.includes(o.no));
  if (ordHit) {
    const invIds = s.invoices.filter(i => i.orderId === ordHit.id).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map(i => i.id);
    const r = allocate(s, ordHit.customerId, t.amount, invIds);
    return { rule: 1, customerId: ordHit.customerId, status: 'Tự khớp', allocations: invIds.length ? r.allocations : [], overpay: invIds.length ? r.overpay : t.amount, reason: `Nội dung chứa số đơn ${ordHit.no}` };
  }
  // Quy tắc 2: tài khoản định danh
  const va = s.customers.find(c => c.virtualAccount && c.virtualAccount === t.toAccount);
  if (va) return { rule: 2, customerId: va.id, status: 'Tự khớp', ...allocate(s, va.id, t.amount), reason: 'Tiền về tài khoản định danh của khách' };
  // Quy tắc 3: STK người chuyển đã lưu
  const acc = s.customers.find(c => c.bankAccounts.includes(t.fromAccount));
  if (acc) return { rule: 3, customerId: acc.id, status: 'Gợi ý', ...allocate(s, acc.id, t.amount), reason: 'STK người chuyển đã ghi nhận cho khách' };
  // Quy tắc 4: MST hoặc mã khách
  const tax = s.customers.find(c => content.includes(c.taxCode) || content.includes(c.code));
  if (tax) return { rule: 4, customerId: tax.id, status: 'Gợi ý', ...allocate(s, tax.id, t.amount), reason: 'Nội dung chứa MST / mã khách' };
  return { status: 'Chưa xác định', allocations: [], overpay: 0, reason: 'Không quy tắc nào khớp' };
}

// ---------------- 4.5 Thời hạn xử lý ----------------
export interface Sla { label: string; holder: string; dueAt: string; overdue: boolean; escalated: boolean; minutesLeft: number }
function sla(label: string, holder: string, startISO: string, minutes: number): Sla {
  const due = new Date(new Date(startISO).getTime() + minutes * 60_000).toISOString();
  const left = minutesBetween(nowISO(), due);
  return { label, holder, dueAt: due, overdue: left < 0, escalated: left < -minutes, minutesLeft: left };
}
export function lastChange(h: { at: string; to: string }[], to?: string) {
  const arr = to ? h.filter(x => x.to === to) : h;
  return arr[arr.length - 1]?.at;
}
export function orderSla(o: Order): Sla | undefined {
  if (o.status === 'Chờ duyệt') return sla('Đơn chờ duyệt', 'TP KD / GĐ', lastChange(o.history, 'Chờ duyệt') ?? o.date, 30);
  return undefined;
}
export function releaseSla(s: ErpState, r: ReleaseOrder): Sla | undefined {
  const t = r.tripId ? byId(s.trips, r.tripId) : undefined;
  if (r.status === 'Đã gán xe' && t?.assignedAt) return sla('Tài xế chưa nhận lệnh', 'Tài xế', t.assignedAt, 30);
  if (r.status === 'Mới') return sla('LXK chưa gán xe', 'Điều độ', new Date(new Date(r.plannedOut).getTime() - 4 * 3600_000).toISOString(), 120);
  return undefined;
}
export function deliveryOfNote(s: ErpState, d: DeliveryNote) { return byId(s.releases, d.releaseId); }
