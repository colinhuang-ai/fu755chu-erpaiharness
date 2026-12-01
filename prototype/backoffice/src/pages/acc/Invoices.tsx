// SCR-11 – Hóa đơn chờ phát hành (KT bán hàng)
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Clock, Eye, FilePen, FileText, Lock, RotateCw, Search, Send, Settings2 } from 'lucide-react';
import {
  addMinutes, byId, customer, duration, fmtDate, fmtDateTime, invBalance,
  invoiceLine, invoiceTotal, isOverdue, isSameDay, minutesBetween, nowISO, num, num2, overdueDays, product, vnd,
  type DeliveryNote, type ErpState, type Invoice, type ReleaseOrder,
} from '@shared';
import { bo } from '../../api';
import { useStore } from '../../store';
import { useSession } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Empty, Field, Modal, NumInput, Pill, ReasonDialog, Stat, Tabs, Drawer } from '../../ui/kit';
import { DocLink, HistoryTimeline, ProductTag, When } from '../../ui/domain';
import './acc.css';

type TabKey = 'draft' | 'error' | 'issued' | 'adjust';

const ISSUED = ['Đã gửi CQT', 'Đã cấp mã', 'Đã gửi khách'];

function refs(s: ErpState, inv: Invoice) {
  const o = byId(s.orders, inv.orderId);
  const gs = inv.deliveryIds.map(id => byId(s.deliveries, id)).filter((x): x is DeliveryNote => !!x);
  const rs = gs.map(g => byId(s.releases, g.releaseId)).filter((x): x is ReleaseOrder => !!x);
  const ct = o?.contractId ? byId(s.contracts, o.contractId) : undefined;
  return { o, gs, rs, ct };
}
/** Số tiền hiển thị: HĐ điều chỉnh đã trừ thẳng vào HĐ gốc nên lấy từ dòng */
const shownTotal = (inv: Invoice) => (inv.adjustsId ? invoiceTotal(inv.lines) : inv.total);

/** HD-R9: 2 giờ sau khi PGN xác nhận, và trong ngày giao */
function invoiceSla(inv: Invoice) {
  const due = addMinutes(inv.createdAt, 120);
  const left = minutesBetween(nowISO(), due);
  const lateDay = !isSameDay(inv.date, nowISO()) && Date.parse(nowISO()) > Date.parse(inv.date);
  return { left, overdue: left < 0, lateDay };
}
function SlaCell({ inv }: { inv: Invoice }) {
  const sla = invoiceSla(inv);
  if (sla.lateDay) return <span className="sla over"><AlertTriangle size={12} />Quá ngày giao · đã báo KTT</span>;
  if (sla.overdue) return <span className="sla over"><Clock size={12} />Quá hạn {duration(-sla.left)}</span>;
  return <span className={`sla ${sla.left < 30 ? 'soon' : 'ok'}`}><Clock size={12} />Còn {duration(sla.left)}</span>;
}

export default function Invoices() {
  const { state, act, toast } = useStore();
  const { can } = useSession();
  const editable = can('invoice.issue');
  const [tab, setTab] = useState<TabKey>('draft');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<string | null>(null);
  const [fix, setFix] = useState<string | null>(null);
  const [q, setQ] = useState('');

  const match = (inv: Invoice) => {
    if (!q.trim()) return true;
    const c = customer(state, inv.customerId);
    const o = byId(state.orders, inv.orderId);
    const hay = `${c.name} ${c.short} ${inv.number ?? ''} ${o?.no ?? ''} ${inv.deliveryIds.map(id => byId(state.deliveries, id)?.no).join(' ')}`.toLowerCase();
    return hay.includes(q.trim().toLowerCase());
  };
  const drafts = state.invoices.filter(i => i.status === 'Nháp' && !i.adjustsId);
  const errors = state.invoices.filter(i => i.status === 'Lỗi phát hành');
  const issued = state.invoices.filter(i => ISSUED.includes(i.status) && !i.adjustsId);
  const adjusts = state.invoices.filter(i => i.adjustsId || ['Đã điều chỉnh', 'Bị thay thế'].includes(i.status));
  const blocked = (inv: Invoice) => inv.deliveryIds.some(id => byId(state.deliveries, id)?.status === 'Khách khiếu nại');
  const draftOver = drafts.filter(i => invoiceSla(i).overdue).length;
  const issuedToday = state.invoices.filter(i => ISSUED.includes(i.status) && i.history.some(h => h.to === 'Đã cấp mã' && isSameDay(h.at, nowISO())));

  const issueMany = async (ids: string[]) => {
    // Phát hành hàng loạt – HĐ lỗi không ảnh hưởng HĐ khác (backend trả kết quả từng HĐ).
    const res = await act(async () => {
      const r = await bo.post<{ items: { id: string; ok: boolean; number?: string; error?: string }[] }>('/invoices/issue-batch', { ids });
      const no = (id: string) => byId(state.orders, byId(state.invoices, id)?.orderId)?.no ?? id;
      return {
        ok: r.items.filter(x => x.ok).map(x => x.number ?? x.id),
        fail: r.items.filter(x => !x.ok).map(x => `${no(x.id)}: ${x.error ?? 'lỗi'}`),
      };
    });
    if (!res) return;
    if (res.ok.length) toast(`Đã phát hành ${res.ok.length} hóa đơn (${res.ok.join(', ')}) · đã gửi PDF + XML cho khách`, 'success');
    if (res.fail.length) toast(`${res.fail.length} HĐ không phát hành được – ${res.fail.join('; ')}`, 'danger');
    setSel(new Set());
  };

  const list = (tab === 'draft' ? drafts : tab === 'error' ? errors : tab === 'issued' ? issued : adjusts).filter(match);
  const selectable = list.filter(i => i.status === 'Nháp' && !blocked(i));
  const allSel = selectable.length > 0 && selectable.every(i => sel.has(i.id));
  const toggle = (id: string) => setSel(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="content">
      <PageHead scr="SCR-11" title="Hóa đơn chờ phát hành" sub="Hóa đơn GTGT điện tử sinh tự động từ phiếu giao nhận đã xác nhận (HD-R1). Phát hành trong 2 giờ và trong ngày giao."
        actions={editable && tab === 'draft' ? <Button variant="primary" icon={<Send size={15} />} disabled={!sel.size} onClick={() => issueMany([...sel])}>Phát hành hàng loạt{sel.size ? ` (${sel.size})` : ''}</Button> : undefined} />

      <div className="grid c4">
        <Stat label="Chờ phát hành" value={drafts.length} unit="HĐ" hint={draftOver ? `${draftOver} HĐ quá 2 giờ` : 'Trong thời hạn'} tone={draftOver ? 'danger' : undefined} icon={<FileText size={14} />} />
        <Stat label="Lỗi phát hành" value={errors.length} unit="HĐ" hint="Sửa trong 4 giờ làm việc" tone={errors.length ? 'danger' : 'ok'} icon={<AlertTriangle size={14} />} />
        <Stat label="Đã cấp mã hôm nay" value={issuedToday.length} unit="HĐ" hint={vnd(issuedToday.reduce((a, i) => a + i.total, 0))} />
        <Stat label="Giá trị nháp" value={vnd(drafts.reduce((a, i) => a + i.total, 0))} hint="Doanh thu chưa ghi nhận" />
      </div>

      <div className="row mt16 wrap" style={{ justifyContent: 'space-between' }}>
        <div className="grow" style={{ minWidth: 0 }}>
          <Tabs<TabKey> value={tab} onChange={k => { setTab(k); setSel(new Set()); }} tabs={[
            { key: 'draft', label: 'Chờ phát hành', count: drafts.length },
            { key: 'error', label: 'Lỗi phát hành', count: errors.length },
            { key: 'issued', label: 'Đã phát hành', count: issued.length },
            { key: 'adjust', label: 'Điều chỉnh / thay thế', count: adjusts.length },
          ]} />
        </div>
      </div>
      <div className="row mb8" style={{ marginBottom: 12 }}>
        <div className="search" style={{ width: 320 }}><Search size={15} /><input className="input" placeholder="Tìm khách, số HĐ, số đơn, PGN…" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>

      {tab === 'error' && errors.length > 0 && (
        <div className="mb8" style={{ marginBottom: 12 }}>
          <Callout kind="danger" title="Hóa đơn bị nhà cung cấp / cơ quan thuế từ chối (HD-R5, E09)">
            Hệ thống đã tự thử lại 3 lần khi lỗi kết nối. Lỗi dữ liệu người mua: sửa hồ sơ khách (có duyệt) rồi gửi lại – không sửa tay trên hóa đơn.
          </Callout>
        </div>
      )}

      <Card tight>
        {list.length === 0 ? <Empty title={tab === 'draft' ? 'Không còn hóa đơn chờ phát hành' : 'Không có hóa đơn'} /> : (
          <div className="tw">
            <table className="t">
              <thead>
                <tr>
                  {tab === 'draft' && editable && <th style={{ width: 32 }}><input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(selectable.map(i => i.id)))} aria-label="Chọn tất cả" /></th>}
                  <th>{tab === 'draft' ? 'Nguồn' : 'Số HĐ'}</th>
                  <th>Khách hàng</th>
                  <th>Ngày lập</th>
                  <th>Dòng hàng</th>
                  <th className="num">Tổng thanh toán</th>
                  {tab === 'draft' && <th>Thời hạn (HD-R9)</th>}
                  {tab === 'error' && <th>Lỗi</th>}
                  {(tab === 'issued' || tab === 'adjust') && <th>Hạn TT / Thu</th>}
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map(inv => {
                  const { o, gs } = refs(state, inv);
                  const c = customer(state, inv.customerId);
                  const isBlocked = blocked(inv);
                  const orig = inv.adjustsId ? byId(state.invoices, inv.adjustsId) : undefined;
                  const adjs = state.invoices.filter(x => x.adjustsId === inv.id);
                  return (
                    <tr key={inv.id} className={`click${sel.has(inv.id) ? ' sel' : ''}${isBlocked ? ' acc-blocked' : ''}`} onClick={() => setPreview(inv.id)}>
                      {tab === 'draft' && editable && (
                        <td onClick={e => e.stopPropagation()}>
                          <input type="checkbox" disabled={isBlocked} checked={sel.has(inv.id)} onChange={() => toggle(inv.id)} aria-label="Chọn" />
                        </td>
                      )}
                      <td>
                        {inv.number ? <span className="mono strong">{inv.number}</span> : <span className="muted small">Nháp</span>}
                        <div className="xs muted">
                          {gs.map(g => g.no).join(', ')}{o && <> · <DocLink to={`/orders/${o.id}`}>{o.no}</DocLink></>}
                        </div>
                        {orig && <div className="xs">Điều chỉnh cho HĐ <b className="mono">{orig.number}</b></div>}
                        {adjs.length > 0 && <div className="xs">Có HĐ điều chỉnh: {adjs.map(a => a.number).join(', ')}</div>}
                      </td>
                      <td><div>{c.short}</div><div className="xs muted mono">MST {c.taxCode}</div></td>
                      <td><When iso={inv.date} /></td>
                      <td>
                        <div className="col gap4">
                          {inv.lines.map((l, i) => <span key={i} className="row gap4"><ProductTag id={l.productId} /><span className="small muted">{num(l.qty)} {o?.billingBasis === 'Lít thực tế' ? 'L' : 'L15'}</span></span>)}
                        </div>
                      </td>
                      <td className="num strong">{vnd(shownTotal(inv))}</td>
                      {tab === 'draft' && (
                        <td>
                          {isBlocked
                            ? <span className="sla over"><Lock size={12} />PGN khách khiếu nại – chặn (HD-R8)</span>
                            : <SlaCell inv={inv} />}
                        </td>
                      )}
                      {tab === 'error' && (
                        <td style={{ maxWidth: 340 }}>
                          <div className="small danger-text">{inv.error ?? 'Đã sửa, chờ gửi lại'}</div>
                          <div className="xs muted">Đã thử {inv.retries ?? 0} lần</div>
                        </td>
                      )}
                      {(tab === 'issued' || tab === 'adjust') && (
                        <td>
                          <div className="small">{fmtDate(inv.dueDate)}</div>
                          {!inv.adjustsId && <div className={`xs ${isOverdue(inv) ? 'danger-text strong' : 'muted'}`}>{isOverdue(inv) ? `Quá hạn ${overdueDays(inv)} ngày · ` : ''}còn {vnd(invBalance(inv))}</div>}
                        </td>
                      )}
                      <td><Pill status={inv.status} size="sm" /></td>
                      <td onClick={e => e.stopPropagation()}>
                        <div className="btn-group" style={{ flexWrap: 'nowrap' }}>
                          <Button size="sm" variant="ghost" icon={<Eye size={14} />} onClick={() => setPreview(inv.id)} title="Xem trước" />
                          {editable && inv.status === 'Nháp' && <Button size="sm" variant="primary" disabled={isBlocked} icon={<Send size={13} />} onClick={() => issueMany([inv.id])}>Phát hành</Button>}
                          {editable && inv.status === 'Lỗi phát hành' && <Button size="sm" variant="primary" icon={<RotateCw size={13} />} onClick={() => setFix(inv.id)}>Đã sửa – gửi lại</Button>}
                          {editable && ISSUED.includes(inv.status) && !inv.adjustsId && <Button size="sm" icon={<FilePen size={13} />} onClick={() => setAdjust(inv.id)}>Điều chỉnh giảm</Button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AutoIssueCard />

      {preview && (() => {
        const inv = byId(state.invoices, preview);
        if (!inv) return null;
        return (
          <Drawer wide title={inv.number ? `Hóa đơn ${inv.symbol}-${inv.number}` : 'Hóa đơn nháp'} sub={`${customer(state, inv.customerId).name}`} onClose={() => setPreview(null)}
            footer={<>
              <Button onClick={() => setPreview(null)}>Đóng</Button>
              {editable && inv.status === 'Nháp' && <Button variant="primary" disabled={blocked(inv)} icon={<Send size={14} />} onClick={() => { issueMany([inv.id]); }}>Phát hành</Button>}
              {editable && inv.status === 'Lỗi phát hành' && <Button variant="primary" icon={<RotateCw size={14} />} onClick={() => setFix(inv.id)}>Đã sửa hồ sơ – gửi lại</Button>}
              {editable && ISSUED.includes(inv.status) && !inv.adjustsId && <Button icon={<FilePen size={14} />} onClick={() => setAdjust(inv.id)}>Lập HĐ điều chỉnh giảm</Button>}
            </>}>
            <InvoicePreview inv={inv} />
          </Drawer>
        );
      })()}

      {fix && (
        <ReasonDialog title="Đã sửa nguyên nhân – gửi lại" label="Nội dung đã sửa" confirmText="Gửi lại CQT"
          sub="Ghi rõ đã sửa gì (ví dụ: đã xác minh MST với CQT, cập nhật hồ sơ khách đã duyệt)."
          extra={<Callout kind="danger">{byId(state.invoices, fix)?.error}</Callout>}
          onClose={() => setFix(null)}
          onSubmit={async note => {
            const ok = await act(async () => { await bo.post(`/invoices/${fix}/fix-error`, { note }); return (await bo.post<Invoice>(`/invoices/${fix}/issue`)).number; }, n => `Đã phát hành HĐ ${n}`);
            if (ok !== undefined) { setFix(null); setTab('issued'); }
          }} />
      )}
      {adjust && <AdjustDialog invoiceId={adjust} onClose={() => setAdjust(null)} onDone={() => { setAdjust(null); setPreview(null); setTab('adjust'); }} />}
    </div>
  );
}

const SELLER = { name: 'Công ty CP Xăng dầu VibeERP (đơn vị demo)', tax: '0319 999 999', addr: 'Đường Huỳnh Tấn Phát, Nhà Bè, TP.HCM' };

function InvoicePreview({ inv }: { inv: Invoice }) {
  const { state } = useStore();
  const c = customer(state, inv.customerId);
  const { o, gs, rs, ct } = refs(state, inv);
  const orig = inv.adjustsId ? byId(state.invoices, inv.adjustsId) : undefined;
  const amount = inv.lines.reduce((a, l) => a + l.amount, 0);
  const vat = inv.lines.reduce((a, l) => a + l.vat, 0);
  const total = amount + vat;
  const bvmt = inv.lines.reduce((a, l) => a + Math.abs(l.qty) * product(state, l.productId).bvmtPerLiter, 0);
  const roundDiff = inv.lines.reduce((a, l) => a + (l.vat - Math.round(l.amount * l.vatRate)), 0);
  const unitLabel = o?.billingBasis === 'Lít thực tế' ? 'Lít' : 'Lít 15°C';
  return (
    <div className="col gap16">
      {inv.status === 'Lỗi phát hành' && inv.error && <Callout kind="danger" title={`Lỗi phát hành · đã thử ${inv.retries ?? 0} lần`}>{inv.error}</Callout>}
      {inv.deliveryIds.some(id => byId(state.deliveries, id)?.status === 'Khách khiếu nại') && (
        <Callout kind="warn" title="PGN đang khách khiếu nại số lượng">Không lập hóa đơn cho đến khi NV KD và điều độ chốt số với khách (HD-R8).</Callout>
      )}
      <div className={`einv${inv.number ? '' : ' einv-draft'}`}>
        <div className="einv-head">
          <div>
            <h2>{orig ? 'Hóa đơn điều chỉnh giảm' : 'Hóa đơn giá trị gia tăng'}</h2>
            <div className="small muted">Bản thể hiện của hóa đơn điện tử</div>
            {orig && <div className="small mt4">Điều chỉnh cho HĐ ký hiệu {orig.symbol} số <b className="mono">{orig.number}</b> ngày {fmtDate(orig.date)}</div>}
          </div>
          <div className="einv-meta">
            <div>Mẫu số: <b>{inv.template}</b> · Ký hiệu: <b>{inv.symbol}</b></div>
            <div>Số: <b className="mono">{inv.number ?? '— (chưa cấp)'}</b></div>
            <div>Mã CQT: <span className="mono">{inv.cqtCode ?? '—'}</span></div>
            <div>Ngày lập: <b>{fmtDate(inv.date)}</b></div>
          </div>
        </div>
        <div className="einv-parties">
          <div>
            <h4>Người bán</h4>
            <div className="strong">{SELLER.name}</div>
            <div className="small">MST: <span className="mono">{SELLER.tax}</span></div>
            <div className="small muted">{SELLER.addr}</div>
          </div>
          <div>
            <h4>Người mua <span className="locked xs"><Lock size={11} />lấy từ hồ sơ khách</span></h4>
            <div className="strong">{c.name}</div>
            <div className="small">MST: <span className="mono">{c.taxCode}</span></div>
            <div className="small muted">{c.billingAddress || <span className="danger-text">Thiếu địa chỉ xuất HĐ</span>}</div>
            <div className="small">Hình thức TT: chuyển khoản · {o?.paymentTerm ?? `Trả chậm ${c.paymentTermDays} ngày`}</div>
          </div>
        </div>
        <div className="small muted" style={{ marginBottom: 8 }}>
          Tham chiếu: PGN {gs.map(g => g.no).join(', ') || '—'} · LXK {rs.map(r => r.no).join(', ') || '—'} · Đơn {o?.no ?? '—'}{ct ? ` · Hợp đồng ${ct.code}` : ''}
        </div>
        <table className="t">
          <thead><tr><th>#</th><th>Hàng hóa</th><th>ĐVT</th><th className="num">Số lượng</th><th className="num">Đơn giá chưa GTGT</th><th className="num">Thành tiền</th><th className="num">Thuế suất</th><th className="num">Tiền thuế</th></tr></thead>
          <tbody>
            {inv.lines.map((l, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{product(state, l.productId).name}</td>
                <td>{unitLabel}</td>
                <td className="num">{num(l.qty)}</td>
                <td className="num">{num2(l.unitPrice)}</td>
                <td className="num">{num(l.amount)}</td>
                <td className="num">{Math.round(l.vatRate * 100)}%</td>
                <td className="num">{num(l.vat)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="einv-total">
          <span className="muted">Cộng tiền hàng</span><span className="num">{vnd(amount)}</span>
          <span className="muted">Tiền thuế GTGT (10%)</span><span className="num">{vnd(vat)}</span>
          <span className="grand">Tổng thanh toán</span><span className="grand num">{vnd(total)}</span>
          <span className="muted">Hạn thanh toán</span><span className="num">{fmtDate(inv.dueDate)}</span>
        </div>
      </div>

      <div className="grid c2">
        <Card title="Cách tính (HD-R2, HD-R3)">
          <div className="col gap8 small">
            {inv.lines.map((l, i) => (
              <div key={i}>
                <b>{product(state, l.productId).short}</b>: giá bán đã gồm thuế {num(l.priceInclVat)} đ/lít ÷ 1,1 = <b>{num2(l.unitPrice)}</b> đ/lít chưa GTGT.
                Tổng = {num(l.qty)} × {num(l.priceInclVat)} = {vnd(l.amount + l.vat)}.
              </div>
            ))}
            <div>Chênh lệch làm tròn <b>{num(roundDiff)} đ</b> được dồn vào tiền thuế để tổng thanh toán đúng bằng số lượng × giá bán đã gồm thuế.</div>
            <div>Thuế bảo vệ môi trường đã nằm trong giá bán, thể hiện theo quy định (khoảng {vnd(bvmt)}), không tính trùng.</div>
            <div>Hạn thanh toán = ngày HĐ {fmtDate(inv.date)} + {c.paymentTermDays} ngày.</div>
          </div>
        </Card>
        <Card title="Nhật ký hóa đơn">
          <HistoryTimeline history={inv.history} />
          <div className="small muted">Tạo lúc {fmtDateTime(inv.createdAt)}</div>
          {inv.status === 'Nháp' && <div className="mt8"><Link to={`/orders/${inv.orderId}`}>Xem chuỗi chứng từ của đơn →</Link></div>}
        </Card>
      </div>
    </div>
  );
}

function AdjustDialog({ invoiceId, onClose, onDone }: { invoiceId: string; onClose(): void; onDone(): void }) {
  const { state, act } = useStore();
  const inv = byId(state.invoices, invoiceId)!;
  const l0 = inv.lines[0];
  const [qty, setQty] = useState<number>(0);
  const [reason, setReason] = useState('');
  const preview = qty > 0 ? invoiceLine(product(state, l0.productId), -qty, l0.priceInclVat) : undefined;
  const valid = qty > 0 && qty <= l0.qty && reason.trim().length > 0;
  return (
    <Modal title={`Lập HĐ điều chỉnh giảm cho HĐ ${inv.number}`} sub="Không xóa hóa đơn gốc; HĐ điều chỉnh luôn liên kết HĐ gốc (HD-R7). Dùng cho sai lệch số lượng sau khiếu nại (E06, BR-BH-15)."
      onClose={onClose}
      footer={<><Button onClick={onClose}>Hủy</Button><Button variant="primary" disabled={!valid} onClick={async () => {
        const r = await act(() => bo.post<Invoice>(`/invoices/${invoiceId}/adjust`, { qtyDelta: -qty, reason: reason.trim() }), a => `Đã phát hành HĐ điều chỉnh ${a.number} · công nợ giảm ${vnd(-invoiceTotal(a.lines))}`);
        if (r) onDone();
      }}>Phát hành HĐ điều chỉnh</Button></>}>
      <div className="col gap12">
        <div className="small">Dòng hàng gốc: <ProductTag id={l0.productId} /> · {num(l0.qty)} × {num(l0.priceInclVat)} đ/lít (đã gồm thuế)</div>
        <Field label="Số lượng điều chỉnh giảm (lít)" required help={`Tối đa ${num(l0.qty)}`}>
          <NumInput value={qty || ''} onChange={setQty} autoFocus />
        </Field>
        <Field label="Lý do / căn cứ biên bản điều chỉnh" required>
          <textarea className="textarea" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ví dụ: Biên bản điều chỉnh hai bên xác nhận thiếu 40 lít L15 do sai barem…" />
        </Field>
        {preview && (
          <Callout kind="info" title="HĐ điều chỉnh dự kiến">
            Giảm tiền hàng {vnd(-preview.amount)}, thuế GTGT {vnd(-preview.vat)} → công nợ và doanh thu giảm {vnd(-(preview.amount + preview.vat))}. Bút toán: Nợ 511, 33311 / Có 131.
          </Callout>
        )}
        {qty > l0.qty && <Callout kind="danger">Số lượng điều chỉnh vượt số lượng trên hóa đơn gốc.</Callout>}
      </div>
    </Modal>
  );
}

/** Q8: phát hành tự động cho khách đã xác minh hồ sơ */
function AutoIssueCard() {
  const { state } = useStore();
  const cs = state.customers.filter(c => !c.isProspect);
  return (
    <div className="mt16">
      <Card title="Cấu hình phát hành (Q8, HD-R4)" icon={<Settings2 size={16} />}>
        <div className="small muted" style={{ marginBottom: 10 }}>
          Khách có hồ sơ đã xác minh: hóa đơn tự phát hành ngay khi PGN xác nhận. Các khách còn lại: KT bán hàng duyệt trên danh sách chờ. Chỉ đọc – thay đổi trong hồ sơ khách.
        </div>
        <div className="row wrap gap8">
          {cs.map(c => (
            <span key={c.id} className="tag">{c.short}: {c.autoInvoice ? <span className="ok-text strong">tự động</span> : <span className="warn-text strong">KT duyệt</span>}</span>
          ))}
        </div>
      </Card>
    </div>
  );
}
