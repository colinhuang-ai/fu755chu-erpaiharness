// Gọi backend Flask (/api, proxy qua Vite). Xác thực demo: header X-User-Id.
// Lỗi trả về dạng {error:{code,message,details}} → ApiError (409 = quy tắc nghiệp vụ chặn).

export const USER_KEY = 'vibeerp-dropship-user';

export function getUserId(): string | null {
  try { return localStorage.getItem(USER_KEY); } catch { return null; }
}
export function setUserId(id: string | null) {
  try { if (id) localStorage.setItem(USER_KEY, id); else localStorage.removeItem(USER_KEY); } catch { /* bỏ qua */ }
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: string[];
  constructor(status: number, code: string, message: string, details: string[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** details có thể là mảng chuỗi, mảng object, hoặc object lỗi validate {json:{field:[...]}} */
function flatten(d: unknown, prefix = ''): string[] {
  if (d == null) return [];
  if (typeof d === 'string') return [prefix ? `${prefix}: ${d}` : d];
  if (Array.isArray(d)) return d.flatMap(x => flatten(x, prefix));
  if (typeof d === 'object') {
    const o = d as Record<string, unknown>;
    if (typeof o.label === 'string') return [String(o.label) + (o.detail ? ` – ${String(o.detail)}` : '')];
    if (typeof o.message === 'string') return [o.message];
    return Object.entries(o).flatMap(([k, v]) => flatten(v, k === 'json' || k === 'query' ? prefix : (prefix ? `${prefix}.${k}` : k)));
  }
  return [String(d)];
}

async function request<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const uid = getUserId();
  if (auth && uid) headers['X-User-Id'] = uid;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'network', 'Không kết nối được máy chủ', ['Kiểm tra mạng hoặc backend (127.0.0.1:5000)']);
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, e?.code ?? String(res.status), e?.message ?? `Lỗi ${res.status}`, flatten(e?.details));
  }
  return data as T;
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b: unknown = {}) => request<T>('POST', p, b),
  patch: <T>(p: string, b: unknown) => request<T>('PATCH', p, b),
  publicGet: <T>(p: string) => request<T>('GET', p, undefined, false),
  publicPost: <T>(p: string, b: unknown) => request<T>('POST', p, b, false),
};

// ---------------- Kiểu dữ liệu (JSON camelCase) ----------------
export interface PolicyRef { id: string; code: string; name: string; method: 'A' | 'B' | string }
export interface HistoryItem { at: string; by: string; from: string | null; to: string; note: string | null }

export interface Me {
  id: string; code: string; userId: string; kind: string; name: string; idNo: string | null; taxCode: string | null;
  phone: string; email: string | null; bankAccount: string | null; bankName: string | null; region: string | null;
  tier: string | null; policyId: string | null; policy: PolicyRef | null; managerId: string | null;
  relatedTaxCodes: string[]; notEmployee: boolean; dataConsent: boolean; kycPhotos: boolean;
  status: string; reviewNote: string | null; contractVersion: string | null; contractSignedAt: string | null;
  referralCode: string; pendingBank: { account: string; name: string; requestedAt: string } | null;
  suspendReason: string | null; terminatedAt: string | null; receivable: number; createdAt: string;
  history: HistoryItem[]; missing: string[];
}

export interface Home {
  tiles: { expected: number; waiting: number; eligible: number; paid: number; held: number };
  monthLiters: number; tierThreshold: number; tierBonus: number;
  todos: { kind: string; text: string; link: string }[];
}

export interface Debt { balance: number; overdue: number; overdueCount: number; maxOverdueDays: number }
export interface MyCustomer {
  id: string; no: string; name: string; taxCode: string; customerType: string; status: string; source: string;
  registeredAt: string; protectUntil: string | null; daysLeft: number | null; customerId: string | null;
  message: string | null; debt: Debt | null; locations: { id: string; name: string; address: string; region: string }[];
  verified: boolean; contact: { name?: string; title?: string; phone?: string }; demand: { productId?: string; litersPerMonth?: number; currentSupplier?: string; fromReferral?: boolean };
}

export interface PricingItem {
  productId: string; name: string; unit: string; vatRate: number; basePrice: number; customerDiscount: number;
  commissionRate: number; availability: string | null; floorPrice: number | null;
}
export interface Pricing { periodCode: string | null; region: string; method: string; sharePct: number; policyCode: string | null; products: PricingItem[] }

export interface DocLine {
  id: string; productId: string; qty: number; periodCode: string; basePrice: number; discount: number; price: number;
  commissionRate: number | null; giveaway: number | null; commissionUnit: number | null; policyCode: string | null;
}
export interface ChannelDoc {
  id: string; no: string; customerId: string; customerName: string | null; date: string; validUntil?: string;
  deliveryDate?: string; deliveryWindow?: string; locationId: string | null; paymentTerm?: string; status: string;
  sentVia?: string | null; note?: string | null; lines: DocLine[]; amount: number; commission: number; history?: HistoryItem[];
}
export interface ActionCheck { auto?: boolean; violations?: { code?: string; label?: string; level?: string }[] }
export interface ActionResult { doc: ChannelDoc; check: ActionCheck | null }

export interface Tracking {
  order: ChannelDoc;
  events: { at: string; label: string; note: string | null }[];
  shipments: { no: string; status: string; planned: string | null; exportedAt: string | null; liters: number; deliveryNo: string | null; deliveryStatus: string | null; deliveredAt: string | null }[];
  invoices: { number: string; date: string; dueDate: string; total: number; paid: number; status: string; overdueDays: number }[];
  progress: { delivery?: string; invoice?: string; payment?: string; ordered?: number; delivered?: number; invoiced?: number; total?: number; paid?: number };
}

export interface Entry {
  id: string; kind: string; customerId: string | null; customerName: string | null; orderId: string | null; orderNo: string | null;
  invoiceId: string | null; invoiceNumber: string | null; invoiceDue: string | null; productId: string | null; qty: number;
  unit: number; baseAmount: number; lateFactor: number | null; lateDays: number | null; amount: number; status: string;
  reason: string | null; statementId: string | null; createdAt: string; eligibleAt: string | null; paidAt: string | null;
}
export interface Statement {
  id: string; no: string; period: string; status: string; commission: number; clawback: number; carryIn: number;
  gross: number; tax: number; net: number; createdAt: string; confirmDue: string | null; confirmedAt: string | null;
  confirmNote: string | null; disputes: { entryId?: string; note?: string; at?: string; answer?: string; result?: string }[];
  paidAt: string | null; payoutRef: string | null; partnerKind?: string;
}
export interface StatementDetail extends Statement { entries: Entry[]; history: HistoryItem[] }

export interface Referral { code: string; path: string; requests: number }
export interface Notif { id: string; at: string; title: string; body: string; link: string | null; kind: string; read: boolean }
export interface ReferralInfo { partnerName: string; partnerPhone: string; products: { id: string; name: string }[] }
export interface Message { ok: boolean; message: string }
