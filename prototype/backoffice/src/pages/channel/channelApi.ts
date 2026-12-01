// Kênh Sales thị trường (SPEC-BH-50) – kiểu dữ liệu và hook đọc /api/backoffice/channel/*.
// Dữ liệu kênh không nằm trong snapshot: mỗi màn tự tải, và tải lại mỗi lần store refresh (sau act(), định kỳ).
import { useCallback, useEffect, useState } from 'react';
import type { HistoryEntry } from '@shared';
import { bo } from '../../api';
import { useStore } from '../../store';

export interface PolicyRef { id: string; code: string; name: string; method: 'A' | 'B' }
export interface Partner {
  id: string; code: string; userId: string; kind: 'Cá nhân' | 'Tổ chức'; name: string; idNo?: string; taxCode?: string;
  phone: string; email?: string; bankAccount?: string; bankName?: string; region?: string; tier: string;
  policyId?: string; policy?: PolicyRef | null; managerId?: string; relatedTaxCodes: string[];
  notEmployee: boolean; dataConsent: boolean; kycPhotos: boolean; status: string; reviewNote?: string | null;
  contractVersion?: string | null; contractSignedAt?: string | null; referralCode?: string;
  pendingBank?: { account: string; name: string; requestedAt: string } | null;
  suspendReason?: string | null; terminatedAt?: string | null; receivable: number; createdAt: string;
}
export interface PartnerDetail extends Partner {
  flags: { level: 'block' | 'warn'; text: string }[]; history: HistoryEntry[]; missing: string[];
}
export interface Registration {
  id: string; no: string; partnerId: string; partnerCode: string; partnerName: string; customerId?: string | null;
  taxCode: string; name: string; customerType: string;
  contact?: { name: string; phone: string; title?: string }; location?: { region?: string; address?: string };
  demand?: { productId?: string; litersPerMonth?: number; currentSupplier?: string };
  evidence: string[]; source: string; status: string; blockReason?: string | null; warnings: string[];
  rejectReason?: string | null; registeredAt: string; approvedAt?: string | null; firstDeliveryAt?: string | null;
  protectUntil?: string | null; extended: boolean; endedAt?: string | null; endReason?: string | null;
  verifiedAt?: string | null; verification?: Record<string, unknown> | null;
  dispute?: { by: string; at: string; claim: string; decision?: string; note?: string; decidedBy?: string } | null;
  history?: HistoryEntry[];
}
export interface Verification {
  orderId: string; orderNo: string; date: string; customerId: string; customerName: string; customerType: string;
  taxCode: string; liters: number; amount: number; partner?: string; registrationNo?: string;
  contact?: { name: string; phone: string; title?: string }; location?: { region?: string; address?: string };
}
export interface Policy {
  id: string; code: string; name: string; method: 'A' | 'B'; rates: Record<string, number>; sharePct: number;
  tierThreshold: number; tierBonus: number; newCustomerBonus: number; newCustomerMinLiters: number;
  effectiveFrom?: string | null; status: string; versionNo: number; createdBy?: string; approvedBy?: string | null;
  approvedAt?: string | null; note?: string | null;
}
export interface Entry {
  id: string; partnerId: string; kind: string; customerId?: string; customerName?: string; orderId?: string; orderNo?: string;
  invoiceId?: string; invoiceNumber?: string; invoiceDue?: string; productId?: string; qty: number; unit: number;
  baseAmount: number; lateFactor?: number | null; lateDays?: number | null; amount: number; status: string;
  reason?: string | null; statementId?: string | null; createdAt: string; eligibleAt?: string | null; paidAt?: string | null;
}
export interface Statement {
  id: string; no: string; partnerId: string; partnerCode: string; partnerName: string; partnerKind: string; period: string;
  status: string; commission: number; clawback: number; carryIn: number; gross: number; tax: number; net: number;
  createdAt: string; confirmDue?: string | null; confirmedAt?: string | null; confirmNote?: string | null;
  disputes: { entryId: string; note: string; at: string; amount?: number; answer?: string; result?: string; by?: string; answeredAt?: string }[];
  approvalStep?: 'QLK' | 'KTT' | 'GD' | null; approvals: { by: string; role: string; at: string }[];
  paidAt?: string | null; payoutRef?: string | null;
}
export interface StatementDetail extends Statement { entries: Entry[]; history: HistoryEntry[] }
export interface BatchResult { id: string; ok: boolean; status?: string; result?: string; error?: string }

export interface DashRow {
  partnerId: string; code: string; name: string; status: string; tier: string; liters: number; revenue: number;
  commission: number; commissionPerLiter: number; payable: number; paid: number; held: number; clawback: number;
  waiting: number; lostLate: number; onTimeRate: number | null; newCustomers: number;
  funnel: { registered: number; approved: number; firstOrder: number; repeat: number };
}
export interface Dashboard {
  partners: DashRow[];
  expiring: { no: string; name: string; partner: string; status: string; protectUntil: string; daysLeft: number }[];
  moved: { no: string; name: string; endedAt: string; reason?: string }[];
  totals: {
    partnersActive: number; liters: number; revenue: number; commission: number; commissionPerLiter: number;
    payable: number; paid: number; held: number; clawback: number; internalLiters: number; internalRevenue: number;
  };
}

export const STEP_LABEL: Record<string, string> = { QLK: 'Quản lý kênh', KTT: 'Kế toán trưởng', GD: 'Giám đốc' };

/** Tải một endpoint kênh; tải lại mỗi khi store refresh (tick đổi). */
export function useChannel<T>(path: string | null) {
  const { tick } = useStore();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!path) return;
    try { setData(await bo.get<T>(path)); setError(null); } catch (e) { setError((e as Error).message); }
  }, [path]);
  useEffect(() => { load(); }, [load, tick]);
  return { data, error, reload: load };
}
