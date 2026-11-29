// Thành phần nghiệp vụ dùng chung giữa các màn hình.
import { Link } from 'react-router-dom';
import { Clock, Lock, AlertTriangle, Truck, Receipt, Wallet } from 'lucide-react';
import {
  byId, exposure, fmtDate, fmtDateTime, fmtTime, overdueDays, overdueInvoices, invBalance, orderProgress, product,
  since, toneOf, userName, vnd, vndShort, duration, minutesBetween, nowISO, type ErpState, type HistoryEntry, type Order, type Sla,
} from '@shared';
import { useStore } from '../store';
import { Meter, Pill } from './kit';

export function ProductTag({ id, qty }: { id: string; qty?: number }) {
  const { state } = useStore();
  const p = product(state, id);
  return <span className="prod"><i style={{ background: p.color }} />{p.short}{qty !== undefined && <span className="muted">· {qty.toLocaleString('vi-VN')} L</span>}</span>;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts[parts.length - 2][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
}
export function UserChip({ id, sub }: { id?: string; sub?: string }) {
  const { state } = useStore();
  const name = userName(state, id);
  return <span className="row gap4"><span className="avatar">{id === 'system' ? 'HT' : initials(name)}</span><span><span>{name}</span>{sub && <span className="muted xs" style={{ display: 'block' }}>{sub}</span>}</span></span>;
}

/** 3 chỉ số tiến độ trên đơn (3.3) */
export function OrderProgressChips({ order, compact }: { order: Order; compact?: boolean }) {
  const { state } = useStore();
  if (['Nháp', 'Chờ duyệt', 'Bị trả lại', 'Đã hủy'].includes(order.status)) return null;
  const p = orderProgress(state, order);
  return (
    <span className="progress-chips">
      <Pill status={p.delivery} size="sm">{!compact && <Truck size={11} />}{p.delivery}</Pill>
      <Pill status={p.invoice} size="sm">{!compact && <Receipt size={11} />}{p.invoice === 'Chưa xuất' ? 'Chưa xuất HĐ' : p.invoice === 'Xuất một phần' ? 'HĐ một phần' : 'Đã xuất HĐ đủ'}</Pill>
      <Pill status={p.payment} size="sm">{!compact && <Wallet size={11} />}{p.payment}</Pill>
    </span>
  );
}

/** Dòng thời gian nhật ký chuyển trạng thái (NK-R1) */
export function HistoryTimeline({ history, limit }: { history: HistoryEntry[]; limit?: number }) {
  const { state } = useStore();
  const items = [...history].reverse().slice(0, limit);
  return (
    <ul className="timeline">
      {items.map((h, i) => (
        <li key={i}>
          <span className={`tl-dot ${toneOf(h.to)}`} />
          <div className="row wrap gap4">
            {h.from && h.from !== h.to && <><Pill status={h.from} size="sm" /><span className="faint">→</span></>}
            <Pill status={h.to} size="sm" />
            <span className="small muted">{fmtDateTime(h.at)} · {userName(state, h.by)}</span>
          </div>
          {h.note && <div className="small mt4">{h.note}</div>}
        </li>
      ))}
    </ul>
  );
}

export function SlaBadge({ sla }: { sla?: Sla }) {
  if (!sla) return null;
  const cls = sla.overdue ? 'over' : sla.minutesLeft < 15 ? 'soon' : 'ok';
  return (
    <span className={`sla ${cls}`} title={`${sla.label} · người giữ: ${sla.holder}`}>
      <Clock size={12} />
      {sla.overdue ? `Quá hạn ${duration(-sla.minutesLeft)}${sla.escalated ? ' · đã báo cấp trên' : ''}` : `Còn ${duration(sla.minutesLeft)}`}
    </span>
  );
}

/** "đã ở trạng thái này bao lâu" */
export function TimeInStatus({ history }: { history: HistoryEntry[] }) {
  const last = history[history.length - 1];
  if (!last) return null;
  return <span className="small muted">{since(last.at)}</span>;
}

/** Thẻ công nợ khách (HM-R4): hạn mức, dư nợ dự kiến, mức vượt, HĐ quá hạn */
export function CreditPanel({ customerId, extra = 0, excludeOrderId, compact }: { customerId: string; extra?: number; excludeOrderId?: string; compact?: boolean }) {
  const { state } = useStore();
  const c = byId(state.customers, customerId);
  if (!c) return null;
  const ex = exposure(state, customerId, { excludeOrderId, extra });
  const od = overdueInvoices(state, customerId);
  const tone = ex.over > 0 ? 'danger' : ex.available < c.creditLimit * 0.15 ? 'warn' : undefined;
  return (
    <div className="col gap12">
      {c.salesLock && (
        <div className="callout danger"><Lock size={16} /><div><b>Khách đang khóa bán</b><div className="small">{c.salesLock.reason} · {userName(state, c.salesLock.by)}, {fmtDate(c.salesLock.at)}</div></div></div>
      )}
      {c.prepaid ? (
        <div className="callout info"><Wallet size={16} /><div><b>Khách trả trước</b> – không xét hạn mức (HM-R3). Số dư trả trước: <b>{vnd(c.prepaidBalance)}</b></div></div>
      ) : (
        <>
          <div className="grid c3" style={{ gap: 10 }}>
            <div><div className="xs muted">Hạn mức</div><div className="strong">{vndShort(ex.limit)}</div></div>
            <div><div className="xs muted">Dư nợ dự kiến{extra ? ' (gồm đơn này)' : ''}</div><div className={`strong ${tone === 'danger' ? 'danger-text' : ''}`}>{vndShort(ex.projected)}</div></div>
            <div><div className="xs muted">{ex.over > 0 ? 'Vượt hạn mức' : 'Còn lại'}</div><div className={`strong ${ex.over > 0 ? 'danger-text' : 'ok-text'}`}>{ex.over > 0 ? `${vndShort(ex.over)} (${ex.overPct.toFixed(1).replace('.', ',')}%)` : vndShort(ex.available)}</div></div>
          </div>
          <Meter value={ex.projected} max={Math.max(ex.limit, ex.projected)} mark={ex.limit} tone={tone} />
          {!compact && (
            <table className="t" style={{ fontSize: 12.5 }}>
              <tbody>
                <tr><td className="muted">Số dư phải thu (HĐ chưa thu)</td><td className="num">{vnd(ex.receivable)}</td></tr>
                <tr><td className="muted">+ Đã giao, chưa xuất HĐ</td><td className="num">{vnd(ex.deliveredNotInvoiced)}</td></tr>
                <tr><td className="muted">+ Đơn đã duyệt, chưa giao</td><td className="num">{vnd(ex.approvedUndelivered)}</td></tr>
                <tr><td className="muted">+ Đơn đang xét{extra ? ' (gồm đơn này)' : ''}</td><td className="num">{vnd(ex.pending)}</td></tr>
                <tr><td className="muted">− Tiền trả trước chưa phân bổ</td><td className="num">{vnd(ex.prepaid)}</td></tr>
              </tbody>
            </table>
          )}
        </>
      )}
      {od.length > 0 && (
        <div className="callout danger">
          <AlertTriangle size={16} />
          <div className="grow">
            <b>{od.length} hóa đơn quá hạn</b>
            <table className="t mt4" style={{ fontSize: 12.5, background: 'transparent' }}>
              <thead><tr><th>Số HĐ</th><th>Đến hạn</th><th className="num">Số dư</th><th className="num">Quá hạn</th></tr></thead>
              <tbody>{od.map(i => <tr key={i.id}><td className="mono">{i.number}</td><td>{fmtDate(i.dueDate)}</td><td className="num">{vnd(invBalance(i))}</td><td className="num strong">{overdueDays(i)} ngày</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/** Lịch sử thanh toán 3 tháng gần nhất (HM-R4) */
export function PaymentHistory({ customerId }: { customerId: string }) {
  const { state } = useStore();
  const rows = paymentsOf(state, customerId);
  if (!rows.length) return <div className="small muted">Chưa có thanh toán trong 3 tháng.</div>;
  return (
    <table className="t" style={{ fontSize: 12.5 }}>
      <thead><tr><th>Ngày</th><th>Nguồn</th><th className="num">Số tiền</th><th>Vào HĐ</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.id}><td>{fmtDate(r.at)}</td><td>{r.source}</td><td className="num">{vnd(r.amount)}</td><td className="mono xs">{r.invoices}</td></tr>)}</tbody>
    </table>
  );
}
export function paymentsOf(state: ErpState, customerId: string) {
  const recent = (iso: string) => minutesBetween(iso, nowISO()) <= 90 * 1440;
  const bank = state.bankTxns.filter(t => t.customerId === customerId && t.status === 'Đã hạch toán' && recent(t.at)).map(t => ({
    id: t.id, at: t.at, source: 'Chuyển khoản', amount: t.amount,
    invoices: t.allocations.map(a => byId(state.invoices, a.invoiceId)?.number).filter(Boolean).join(', ') || 'Trả trước',
  }));
  const cash = state.receipts.filter(r => r.customerId === customerId).map(r => ({
    id: r.id, at: r.at, source: `Tiền mặt ${r.no}`, amount: r.amount,
    invoices: r.allocations.map(a => byId(state.invoices, a.invoiceId)?.number).filter(Boolean).join(', ') || 'Trả trước',
  }));
  return [...bank, ...cash].sort((a, b) => b.at.localeCompare(a.at));
}

export function DocLink({ to, children }: { to: string; children: React.ReactNode }) {
  return <Link to={to} className="mono strong" onClick={e => e.stopPropagation()}>{children}</Link>;
}

/** Thời gian hiển thị ngắn: "09:20" nếu hôm nay, ngược lại "09:20 25/11" */
export function When({ iso }: { iso?: string }) {
  if (!iso) return <span className="faint">—</span>;
  const today = fmtDate(iso) === fmtDate(nowISO());
  return <span className="nowrap">{today ? fmtTime(iso) : fmtDateTime(iso)}</span>;
}
