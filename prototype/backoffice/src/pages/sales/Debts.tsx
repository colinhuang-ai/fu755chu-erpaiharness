// SCR-13 – Công nợ khách: danh sách khách (NV KD chỉ thấy khách mình) và chi tiết công nợ, nhắc nợ.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, BellRing, Lock, LockOpen, MessageSquarePlus, Phone, Plus, Search, Wallet } from 'lucide-react';
import {
  addDays, byId, calendarDays, docAmount, exposure, fmtDate, fmtDateTime, invBalance, isOverdue,
  openInvoices, overdueDays, overdueInvoices, userName, vnd, vndShort, nowISO, type Customer, type Invoice,
} from '@shared';
import { bo } from '../../api';
import { useStore } from '../../store';
import { useSession, useVisibleCustomerIds } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Empty, Field, Meter, Modal, NumInput, Pill, ReasonDialog, Seg, Stat } from '../../ui/kit';
import { CreditPanel, OrderProgressChips, PaymentHistory, UserChip } from '../../ui/domain';
import './_b/sales-b.css';

type Filter = 'all' | 'overdue' | 'soon' | 'locked';
type Sort = 'overdue' | 'debt' | 'name';

const soonInvoices = (s: Parameters<typeof openInvoices>[0], cid: string) =>
  openInvoices(s, cid).filter(i => !isOverdue(i) && calendarDays(nowISO(), i.dueDate) <= 3);

export default function Debts() {
  const { id } = useParams();
  return id ? <DebtDetail id={id} /> : <DebtList />;
}

function DebtList() {
  const { state, tick } = useStore();
  void tick;
  const { user } = useSession();
  const visible = useVisibleCustomerIds();
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('overdue');
  const [q, setQ] = useState('');

  const rows = state.customers.filter(c => visible.has(c.id) && !c.isProspect).map(c => {
    const ex = exposure(state, c.id);
    const od = overdueInvoices(state, c.id);
    const soon = soonInvoices(state, c.id);
    return {
      c, ex, odAmount: od.reduce((a, i) => a + invBalance(i), 0), odDays: Math.max(0, ...od.map(i => overdueDays(i))),
      soonAmount: soon.reduce((a, i) => a + invBalance(i), 0), soonCount: soon.length,
    };
  });
  const filtered = rows
    .filter(r => filter === 'all' || (filter === 'overdue' && r.odAmount > 0) || (filter === 'soon' && r.soonCount > 0) || (filter === 'locked' && r.c.salesLock))
    .filter(r => !q || `${r.c.name} ${r.c.code} ${r.c.taxCode}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => sort === 'name' ? a.c.short.localeCompare(b.c.short, 'vi') : sort === 'debt' ? b.ex.receivable - a.ex.receivable : (b.odAmount - a.odAmount) || (b.ex.receivable - a.ex.receivable));

  const total = rows.reduce((a, r) => a + r.ex.receivable, 0);
  const totalOd = rows.reduce((a, r) => a + r.odAmount, 0);
  const totalSoon = rows.reduce((a, r) => a + r.soonAmount, 0);
  const overLimit = rows.filter(r => !r.c.prepaid && r.ex.over > 0).length;

  return (
    <div className="content">
      <PageHead scr="SCR-13" title="Công nợ khách"
        sub={user.role === 'NVKD' ? 'Khách bạn phụ trách · chỉ tiêu thu hồi nợ (BR-NS-40)' : 'Toàn bộ khách trong phạm vi đơn vị'} />
      <div className="grid c4" style={{ marginBottom: 16 }}>
        <Stat label="Phải thu" value={vndShort(total)} hint={`${rows.length} khách`} />
        <Stat label="Quá hạn" value={vndShort(totalOd)} tone={totalOd > 0 ? 'danger' : undefined} hint={`${rows.filter(r => r.odAmount > 0).length} khách`} />
        <Stat label="Đến hạn trong 3 ngày" value={vndShort(totalSoon)} tone={totalSoon > 0 ? 'warn' : undefined} hint={`${rows.reduce((a, r) => a + r.soonCount, 0)} hóa đơn`} />
        <Stat label="Vượt hạn mức" value={overLimit} unit="khách" tone={overLimit ? 'danger' : 'ok'} hint="Theo dư nợ dự kiến (4.3)" />
      </div>
      <div className="row wrap gap12" style={{ marginBottom: 12 }}>
        <Seg<Filter> value={filter} onChange={setFilter} options={[
          { key: 'all', label: 'Tất cả' }, { key: 'overdue', label: 'Có quá hạn' }, { key: 'soon', label: 'Sắp đến hạn' }, { key: 'locked', label: 'Khóa bán' },
        ]} />
        <div className="search grow" style={{ minWidth: 200, maxWidth: 320 }}><Search size={15} /><input className="input" placeholder="Tìm khách, mã, MST…" value={q} onChange={e => setQ(e.target.value)} /></div>
        <select className="select" style={{ width: 'auto' }} value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sắp xếp">
          <option value="overdue">Quá hạn nhiều nhất</option><option value="debt">Dư nợ cao nhất</option><option value="name">Tên khách</option>
        </select>
      </div>
      {filtered.length === 0 ? <Card><Empty title="Không có khách phù hợp" /></Card> : (
        <div className="debt-list">
          {filtered.map(r => (
            <section key={r.c.id} className="card debt-card" onClick={() => nav(`/debts/${r.c.id}`)}>
              <div className="card-b">
                <div className="row top">
                  <div className="grow">
                    <div className="strong">{r.c.short}</div>
                    <div className="xs muted">{r.c.code} · {r.c.type} · {userName(state, r.c.salesRepId)}</div>
                  </div>
                  <div className="row gap4 wrap" style={{ justifyContent: 'flex-end' }}>
                    {r.c.salesLock && <Pill tone="red" size="sm"><Lock size={10} />Khóa bán</Pill>}
                    {r.c.prepaid && <Pill tone="blue" size="sm">Trả trước</Pill>}
                    {!r.c.prepaid && r.ex.over > 0 && <Pill tone="red" size="sm">Vượt hạn mức</Pill>}
                  </div>
                </div>
                {r.c.prepaid ? (
                  <div className="small">Số dư trả trước: <b>{vnd(r.c.prepaidBalance)}</b> · phải thu {vndShort(r.ex.receivable)}</div>
                ) : (
                  <>
                    <div className="figs">
                      <div><span className="xs muted">Hạn mức</span><b>{vndShort(r.ex.limit)}</b></div>
                      <div><span className="xs muted">Dư nợ dự kiến</span><b className={r.ex.over > 0 ? 'danger-text' : ''}>{vndShort(r.ex.projected)}</b></div>
                      <div><span className="xs muted">Còn lại</span><b className={r.ex.available < 0 ? 'danger-text' : 'ok-text'}>{vndShort(r.ex.available)}</b></div>
                    </div>
                    <Meter value={r.ex.projected} max={Math.max(r.ex.limit, r.ex.projected)} mark={r.ex.limit} tone={r.ex.over > 0 ? 'danger' : r.ex.available < r.ex.limit * 0.15 ? 'warn' : undefined} />
                  </>
                )}
                <div className="row wrap gap12 small">
                  {r.odAmount > 0 ? <span className="danger-text row gap4"><AlertTriangle size={13} />Quá hạn {vndShort(r.odAmount)} · {r.odDays} ngày</span> : <span className="muted">Không quá hạn</span>}
                  {r.soonCount > 0 && <span className="warn-text">Sắp đến hạn {vndShort(r.soonAmount)}</span>}
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function agingBucket(i: Invoice) {
  if (!isOverdue(i)) return calendarDays(nowISO(), i.dueDate) <= 3 ? { label: 'Sắp đến hạn', tone: 'amber' as const } : { label: 'Trong hạn', tone: 'green' as const };
  const d = overdueDays(i);
  if (d <= 15) return { label: '1–15 ngày', tone: 'amber' as const };
  if (d <= 30) return { label: '16–30 ngày', tone: 'red' as const };
  if (d <= 60) return { label: '31–60 ngày', tone: 'red' as const };
  return { label: '> 60 ngày', tone: 'red' as const };
}
/** TT-R8: lịch nhắc tự động trước hạn 3 ngày, đúng hạn, sau hạn 1/7/15 ngày */
function nextReminder(i: Invoice) {
  const steps: [number, string][] = [[-3, 'trước hạn 3 ngày'], [0, 'đúng ngày đến hạn'], [1, 'sau hạn 1 ngày'], [7, 'sau hạn 7 ngày'], [15, 'sau hạn 15 ngày']];
  for (const [d, label] of steps) {
    const when = addDays(i.dueDate, d);
    if (calendarDays(nowISO(), when) >= 0) return { when, label };
  }
  return null;
}

function DebtDetail({ id }: { id: string }) {
  const { state, act, tick } = useStore();
  void tick;
  const { can, user } = useSession();
  const visible = useVisibleCustomerIds();
  const [dlg, setDlg] = useState<null | 'dun' | 'lock'>(null);
  const c = byId(state.customers, id);
  if (!c) return <div className="content"><Empty title="Không tìm thấy khách hàng" /></div>;
  if (!visible.has(c.id)) return <div className="content"><Empty title="Không có quyền xem">NV kinh doanh chỉ xem công nợ khách mình phụ trách.</Empty></div>;

  const inv = openInvoices(state, c.id);
  const contract = c.contractId ? byId(state.contracts, c.contractId) : undefined;
  const dun = state.dunning.filter(d => d.customerId === c.id);
  const running = state.orders.filter(o => o.customerId === c.id && !['Hoàn tất', 'Đã hủy'].includes(o.status));
  const canDunning = ['NVKD', 'TPKD', 'KTCN', 'KTT', 'GD'].includes(user.role);
  const canToggleAuto = ['TPKD', 'KTT', 'GD'].includes(user.role);

  return (
    <div className="content">
      <PageHead scr="SCR-13 · Công nợ khách" crumbs={[{ to: '/debts', label: 'Công nợ khách' }]}
        title={<span className="row wrap gap8">{c.name}{c.salesLock && <Pill tone="red"><Lock size={11} />Khóa bán</Pill>}{c.prepaid && <Pill tone="blue">Trả trước</Pill>}</span>}
        sub={<span>{c.code} · MST {c.taxCode} · {c.type} · kỳ hạn {c.prepaid ? 'trả trước' : `${c.paymentTermDays} ngày`}{contract && ` · ${contract.code}`}</span>}
        actions={<>
          {can('sales.edit') && !c.isProspect && <Link to={`/orders/new?customer=${c.id}`} className="btn"><Plus size={15} />Tạo đơn</Link>}
          {canDunning && <Button icon={<MessageSquarePlus size={15} />} onClick={() => setDlg('dun')}>Ghi kết quả nhắc nợ</Button>}
          {can('customer.lock') && (c.salesLock
            ? <Button icon={<LockOpen size={15} />} onClick={() => setDlg('lock')}>Mở khóa bán</Button>
            : <Button variant="danger-ghost" icon={<Lock size={15} />} onClick={() => setDlg('lock')}>Khóa bán</Button>)}
        </>} />

      <div className="od-grid">
        <div className="col">
          <Card title="Hạn mức và dư nợ dự kiến" actions={<span className="rule">4.3 · HM-R4</span>}>
            <CreditPanel customerId={c.id} />
          </Card>

          <Card title={`Hóa đơn chưa thu (${inv.length})`} tight>
            {inv.length === 0 ? <Empty title="Không còn hóa đơn chưa thu" /> : (
              <div className="tw">
                <table className="t">
                  <thead><tr><th>Số HĐ</th><th>Ngày HĐ</th><th>Đến hạn</th><th className="num">Tổng</th><th className="num">Đã thu</th><th className="num">Còn lại</th><th>Tuổi nợ</th><th>Nhắc tự động tiếp</th></tr></thead>
                  <tbody>{inv.map(i => {
                    const b = agingBucket(i);
                    const nr = nextReminder(i);
                    const o = byId(state.orders, i.orderId);
                    return (
                      <tr key={i.id}>
                        <td><span className="mono strong">{i.number}</span>{o && <div className="xs"><Link to={`/orders/${o.id}`}>{o.no}</Link></div>}</td>
                        <td className="nowrap">{fmtDate(i.date)}</td>
                        <td className="nowrap">{fmtDate(i.dueDate)}</td>
                        <td className="num">{vnd(i.total)}</td>
                        <td className="num">{vnd(i.paid)}</td>
                        <td className="num strong">{vnd(invBalance(i))}</td>
                        <td className="nowrap"><Pill tone={b.tone} size="sm">{b.label}</Pill>{isOverdue(i) && <div className="xs danger-text">quá {overdueDays(i)} ngày</div>}</td>
                        <td className="small">{c.autoDunning && nr ? <>{fmtDate(nr.when)}<div className="xs muted">{nr.label}</div></> : <span className="muted">{c.autoDunning ? 'Đã hết lịch' : 'Đã tắt'}</span>}</td>
                      </tr>
                    );
                  })}</tbody>
                  <tfoot><tr><td colSpan={5}>Tổng còn phải thu</td><td className="num">{vnd(inv.reduce((a, i) => a + invBalance(i), 0))}</td><td colSpan={2} /></tr></tfoot>
                </table>
              </div>
            )}
          </Card>

          <Card title={`Đơn đang xử lý (${running.length})`} tight>
            {running.length === 0 ? <Empty title="Không có đơn đang xử lý" /> : (
              <div className="tw">
                <table className="t">
                  <thead><tr><th>Số đơn</th><th>Trạng thái</th><th>Giao</th><th className="num">Giá trị</th><th>Tiến độ</th></tr></thead>
                  <tbody>{running.map(o => (
                    <tr key={o.id}>
                      <td><Link to={`/orders/${o.id}`} className="mono strong">{o.no}</Link></td>
                      <td><Pill status={o.status} size="sm" /></td>
                      <td className="nowrap small">{fmtDate(o.deliveryDate)} {o.deliveryWindow}</td>
                      <td className="num">{vnd(docAmount(o.lines))}</td>
                      <td><OrderProgressChips order={o} compact /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="col">
          <Card title="Nhắc nợ" icon={<BellRing size={16} />} actions={<span className="rule">TT-R8</span>}>
            <div className="col gap8">
              <div className="row between">
                <span className="small">Nhắc tự động qua Zalo / SMS / email</span>
                {canToggleAuto
                  ? <label className="check small"><input type="checkbox" checked={c.autoDunning} onChange={() => act(() => bo.post(`/customers/${c.id}/auto-dunning`, { enabled: !c.autoDunning }), c.autoDunning ? 'Đã tắt nhắc nợ tự động cho khách' : 'Đã bật nhắc nợ tự động')} />{c.autoDunning ? 'Đang bật' : 'Đang tắt'}</label>
                  : <Pill tone={c.autoDunning ? 'green' : 'gray'} size="sm">{c.autoDunning ? 'Đang bật' : 'Đã tắt'}</Pill>}
              </div>
              <div className="xs muted">Lịch: trước hạn 3 ngày · đúng hạn · sau hạn 1, 7, 15 ngày <span className="rule">Q13</span></div>
              <div className="divider" style={{ margin: '4px 0' }} />
              {dun.length === 0 ? <div className="small muted">Chưa có lần nhắc nợ nào.</div> : (
                <ul className="timeline">
                  {dun.map(d => (
                    <li key={d.id}>
                      <span className={`tl-dot ${d.channel === 'Tự động' ? 'gray' : 'blue'}`} />
                      <div className="row wrap gap4 small"><b>{d.channel}</b><span className="muted">· {userName(state, d.by)} · {fmtDateTime(d.at)}</span></div>
                      <div className="small">{d.result}</div>
                      {d.promiseDate && <div className="xs warn-text">Hẹn trả: {fmtDate(d.promiseDate)}</div>}
                      {d.invoiceId && <div className="xs muted">HĐ {byId(state.invoices, d.invoiceId)?.number}</div>}
                    </li>
                  ))}
                </ul>
              )}
              {canDunning && <Button size="sm" icon={<Phone size={14} />} onClick={() => setDlg('dun')}>Ghi kết quả nhắc nợ</Button>}
            </div>
          </Card>

          <Card title="Thông tin khách">
            <dl className="kv small">
              <dt>NV phụ trách</dt><dd><UserChip id={c.salesRepId} /></dd>
              <dt>Địa chỉ HĐ</dt><dd>{c.billingAddress || '—'}</dd>
              <dt>Chiết khấu</dt><dd>{c.discountPolicy.source}</dd>
              <dt>STK đã ghi nhận</dt><dd className="mono">{c.bankAccounts.join(', ') || '—'}</dd>
              {contract && <><dt>Hợp đồng</dt><dd>{contract.code} · đã thực hiện {Math.round(contract.deliveredLiters / contract.committedLiters * 100)}% <span className="rule">DH-R7</span></dd></>}
              {c.salesLock && <><dt>Khóa bán</dt><dd className="danger-text">{c.salesLock.reason}<div className="xs muted">{userName(state, c.salesLock.by)} · {fmtDateTime(c.salesLock.at)}</div></dd></>}
            </dl>
          </Card>

          <Card title="Thanh toán 3 tháng gần nhất" icon={<Wallet size={16} />}>
            <PaymentHistory customerId={c.id} />
          </Card>
        </div>
      </div>

      {dlg === 'dun' && <DunningDialog customer={c} invoices={inv} onClose={() => setDlg(null)}
        onSubmit={async data => { if (await act(() => bo.post(`/debts/${c.id}/dunning`, data), 'Đã ghi kết quả nhắc nợ') !== undefined) setDlg(null); }} />}
      {dlg === 'lock' && (c.salesLock
        ? <ReasonDialog title={`Mở khóa bán – ${c.short}`} sub="Các lệnh đang tạm giữ sẽ được kiểm tra lại (HM-R5)." label="Lý do mở khóa" confirmText="Mở khóa"
          onClose={() => setDlg(null)} onSubmit={reason => { act(() => bo.post(`/customers/${c.id}/sales-lock`, { lock: false, reason }), `Đã mở khóa bán ${c.short}`); setDlg(null); }} />
        : <ReasonDialog title={`Khóa bán – ${c.short}`} sub="Đơn mới sẽ phải Giám đốc duyệt; lệnh chưa xuất chuyển Tạm giữ – công nợ." label="Lý do khóa bán" confirmText="Khóa bán" danger
          onClose={() => setDlg(null)} onSubmit={reason => { act(() => bo.post(`/customers/${c.id}/sales-lock`, { lock: true, reason }), `Đã khóa bán ${c.short}`); setDlg(null); }} />)}
    </div>
  );
}

function DunningDialog({ customer: c, invoices, onClose, onSubmit }: {
  customer: Customer; invoices: Invoice[]; onClose(): void;
  onSubmit(d: { invoiceId?: string; channel: 'Gọi điện' | 'Zalo' | 'Gặp trực tiếp'; result: string; promiseDate?: string }): void;
}) {
  const [channel, setChannel] = useState<'Gọi điện' | 'Zalo' | 'Gặp trực tiếp'>('Gọi điện');
  const [invoiceId, setInvoiceId] = useState(invoices.find(i => isOverdue(i))?.id ?? invoices[0]?.id ?? '');
  const [result, setResult] = useState('');
  const [promise, setPromise] = useState('');
  const [amount, setAmount] = useState<number | ''>('');
  return (
    <Modal title={`Ghi kết quả nhắc nợ – ${c.short}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Hủy</Button><Button variant="primary" disabled={!result.trim()} onClick={() => onSubmit({
        channel, invoiceId: invoiceId || undefined,
        result: result.trim() + (amount ? ` · hẹn trả ${Number(amount).toLocaleString('vi-VN')} ₫` : ''),
        promiseDate: promise ? `${promise}T00:00:00+07:00` : undefined,
      })}>Lưu</Button></>}>
      <div className="col gap12">
        <Field label="Kênh">
          <Seg<'Gọi điện' | 'Zalo' | 'Gặp trực tiếp'> value={channel} onChange={setChannel} options={[{ key: 'Gọi điện', label: 'Gọi điện' }, { key: 'Zalo', label: 'Zalo' }, { key: 'Gặp trực tiếp', label: 'Gặp trực tiếp' }]} />
        </Field>
        <Field label="Hóa đơn">
          <select className="select" value={invoiceId} onChange={e => setInvoiceId(e.target.value)}>
            <option value="">Không chọn – nhắc chung</option>
            {invoices.map(i => <option key={i.id} value={i.id}>HĐ {i.number} · còn {vnd(invBalance(i))} · hạn {fmtDate(i.dueDate)}{isOverdue(i) ? ` (quá ${overdueDays(i)} ngày)` : ''}</option>)}
          </select>
        </Field>
        <Field label="Kết quả" required><textarea className="textarea" value={result} onChange={e => setResult(e.target.value)} autoFocus placeholder="Ví dụ: khách xác nhận công nợ, hẹn chuyển khoản thứ Sáu" /></Field>
        <div className="grid c2" style={{ gap: 12 }}>
          <Field label="Hẹn ngày trả"><input type="date" className="input" value={promise} onChange={e => setPromise(e.target.value)} /></Field>
          <Field label="Số tiền hẹn trả"><NumInput value={amount} onChange={setAmount} placeholder="0" /></Field>
        </div>
        {invoices.some(i => isOverdue(i)) && <Callout kind="warn">Khách đang có nợ quá hạn – đơn mới sẽ phải duyệt (BR-BH-11).</Callout>}
      </div>
    </Modal>
  );
}
