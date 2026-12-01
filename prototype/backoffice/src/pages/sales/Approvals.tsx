// SCR-05 – Hộp duyệt (TP KD, GĐ): thẻ yêu cầu duyệt đủ số liệu HM-R4, duyệt / trả lại / duyệt có điều kiện.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, CheckCheck, ClipboardCheck, CornerUpLeft, Lock, UserCog, ChevronRight } from 'lucide-react';
import {
  byId, canApprove, customer, docAmount, docLiters, fmtDate, fmtDateTime, fmtTime, num, since,
  userName, vnd, addDays, nowISO, type ApprovalRequest,
} from '@shared';
import { useStore } from '../../store';
import { bo } from '../../api';
import { useSession } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Empty, Field, Modal, Pill, ReasonDialog, Tabs } from '../../ui/kit';
import { CreditPanel, PaymentHistory, ProductTag, SlaBadge, UserChip } from '../../ui/domain';
import { slaFrom } from './_b/common';
import './_b/sales-b.css';

type TabKey = 'mine' | 'other' | 'done';

export default function Approvals() {
  const { state, tick } = useStore();
  void tick;
  const { user } = useSession();
  const [tab, setTab] = useState<TabKey>('mine');
  const pending = state.approvals.filter(a => a.status === 'Chờ duyệt');
  const mine = pending.filter(a => canApprove(user.role, user.id, a)).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  const other = pending.filter(a => !canApprove(user.role, user.id, a));
  const done = state.approvals.filter(a => a.status !== 'Chờ duyệt' || a.decisions.some(d => d.by === user.id))
    .sort((a, b) => (b.decisions.at(-1)?.at ?? b.requestedAt).localeCompare(a.decisions.at(-1)?.at ?? a.requestedAt));
  const list = tab === 'mine' ? mine : tab === 'other' ? other : done;
  const isApprover = user.role === 'TPKD' || user.role === 'GD';

  return (
    <div className="content">
      <PageHead scr="SCR-05" title="Hộp duyệt"
        sub="Mỗi chứng từ một yêu cầu duyệt gom mọi lý do; TP KD duyệt trước, Giám đốc duyệt cấp cuối hoặc duyệt thẳng." />
      {!isApprover && <div style={{ marginBottom: 16 }}><Callout kind="info">Bạn đang xem với vai trò không có quyền duyệt – chỉ xem.</Callout></div>}
      <Delegation />
      <Tabs<TabKey> value={tab} onChange={setTab} tabs={[
        { key: 'mine', label: 'Chờ tôi duyệt', count: mine.length },
        { key: 'other', label: 'Chờ cấp khác', count: other.length },
        { key: 'done', label: 'Đã xử lý', count: done.length },
      ]} />
      {list.length === 0 ? (
        <Card><Empty icon={<CheckCheck size={32} />} title={tab === 'mine' ? 'Không còn yêu cầu chờ bạn duyệt' : 'Không có yêu cầu'} /></Card>
      ) : (
        <div className="ap-list">{list.map(a => <ApprovalCard key={a.id} ap={a} />)}</div>
      )}
    </div>
  );
}

function LevelPath({ ap }: { ap: ApprovalRequest }) {
  const tpDone = ap.decisions.some(d => d.action === 'Chuyển cấp') || (ap.status === 'Đã duyệt' && ap.finalLevel === 'TPKD');
  const steps: { key: 'TPKD' | 'GD'; label: string }[] = ap.finalLevel === 'GD'
    ? (ap.currentLevel === 'GD' && !tpDone ? [{ key: 'GD', label: 'Giám đốc' }] : [{ key: 'TPKD', label: 'TP KD' }, { key: 'GD', label: 'Giám đốc' }])
    : [{ key: 'TPKD', label: 'TP KD' }];
  return (
    <span className="lvl-path">
      {steps.map((s, i) => {
        const doneStep = ap.status === 'Đã duyệt' || (s.key === 'TPKD' && tpDone);
        const cur = ap.status === 'Chờ duyệt' && ap.currentLevel === s.key;
        return <span key={s.key} className="row gap4">{i > 0 && <ChevronRight size={12} className="faint" />}<span className={`lvl-step${doneStep ? ' done' : cur ? ' cur' : ''}`}>{doneStep && <Check size={11} />} {s.label}</span></span>;
      })}
      {ap.status === 'Trả lại' && <Pill status="Trả lại" size="sm" />}
    </span>
  );
}

function ApprovalCard({ ap }: { ap: ApprovalRequest }) {
  const { state, act } = useStore();
  const { user } = useSession();
  const [dlg, setDlg] = useState<null | 'cond' | 'return'>(null);
  const c = customer(state, ap.customerId);
  const order = ap.docType === 'Đơn hàng' ? byId(state.orders, ap.docId) : undefined;
  const quote = ap.docType === 'Báo giá' ? byId(state.quotes, ap.docId) : undefined;
  const rel = ap.docType === 'Lệnh xuất kho' ? byId(state.releases, ap.docId) : undefined;
  const relOrder = rel ? byId(state.orders, rel.orderId) : undefined;
  const lines = order?.lines ?? quote?.lines ?? [];
  const value = rel && relOrder
    ? rel.lines.reduce((a, l) => a + l.qty * (relOrder.lines.find(x => x.id === l.orderLineId)?.price ?? 0), 0)
    : docAmount(lines);
  const link = order ? `/orders/${order.id}` : quote ? `/quotes/${quote.id}` : '/dispatch';
  const slaMin = ap.docType === 'Báo giá' ? 120 : 30;
  const sla = ap.status === 'Chờ duyệt' ? slaFrom(`${ap.docType} chờ duyệt`, ap.currentLevel === 'GD' ? 'Giám đốc' : 'TP KD', ap.requestedAt, slaMin) : undefined;
  const mayAct = canApprove(user.role, user.id, ap);
  const why = ap.status !== 'Chờ duyệt' ? null
    : ap.requestedBy === user.id ? 'Bạn là người lập – không tự duyệt chứng từ của mình (DUY-R3)'
      : user.role === 'TPKD' && ap.currentLevel === 'GD' ? 'Đang chờ Giám đốc duyệt cấp cuối'
        : !['TPKD', 'GD'].includes(user.role) ? 'Vai trò hiện tại không có quyền duyệt' : null;
  const pendingOrder = order && order.status === 'Chờ duyệt';
  const escalateNext = user.role === 'TPKD' && ap.finalLevel === 'GD';

  const doApprove = (opts: { note?: string; condition?: string } = {}) =>
    act(() => bo.post<{ result: string }>(`/approvals/${ap.id}/approve`, opts), r => r.result === 'escalated' ? `Đã chuyển Giám đốc duyệt cấp cuối – ${ap.docNo}` : `Đã duyệt ${ap.docNo}`);

  return (
    <section className="card">
      <div className="card-h" style={{ flexWrap: 'wrap' }}>
        <Pill tone="gray" size="sm">{ap.docType}</Pill>
        <Link to={link} className="mono strong">{ap.docNo}</Link>
        <span className="strong">{c.short}</span>
        <span className="grow" />
        <SlaBadge sla={sla} />
        <Pill status={ap.status} size="sm" />
      </div>
      <div className="card-b col gap12">
        <div className="row wrap gap16 small">
          <span className="row gap4"><span className="muted">Người lập:</span>{ap.requestedBy === 'system' ? <b>Hệ thống</b> : <UserChip id={ap.requestedBy} />}</span>
          <span><span className="muted">Gửi lúc</span> {fmtTime(ap.requestedAt)} {fmtDate(ap.requestedAt) !== fmtDate(nowISO()) && fmtDate(ap.requestedAt)} · chờ {since(ap.requestedAt)}</span>
          <span className="row gap4"><span className="muted">Luồng duyệt:</span><LevelPath ap={ap} /></span>
        </div>

        <div>
          <div className="xs muted strong" style={{ textTransform: 'uppercase', letterSpacing: '.06em' }}>Lý do cần duyệt ({ap.violations.length}) <span className="rule">DUY-R1</span></div>
          {ap.violations.map((v, i) => (
            <div key={i} className="viol">
              <Pill tone={v.level === 'GD' ? 'red' : 'amber'} size="sm">{v.level === 'GD' ? 'GĐ' : 'TP KD'}</Pill>
              <div className="grow"><span className="strong">{v.label}</span> <span className="muted">– {v.detail}</span></div>
            </div>
          ))}
          <div className="xs muted mt4">Cấp duyệt cuối = cấp cao nhất các lý do yêu cầu: <b>{ap.finalLevel === 'GD' ? 'Giám đốc' : 'TP kinh doanh'}</b></div>
        </div>

        <div className="ap-grid">
          <div className="col gap8">
            {rel ? (
              <>
                <Callout kind="violet" title="Lệnh xuất kho đang tạm giữ">{rel.holdReason}</Callout>
                <dl className="kv small">
                  <dt>Đơn</dt><dd>{relOrder && <Link to={`/orders/${relOrder.id}`} className="mono">{relOrder.no}</Link>}</dd>
                  <dt>Kho · giờ xuất</dt><dd>{byId(state.warehouses, rel.warehouseId)?.code} · {fmtDateTime(rel.plannedOut)}</dd>
                  <dt>Hàng</dt><dd>{rel.lines.map(l => <div key={l.id}><ProductTag id={l.productId} qty={l.qty} /></div>)}</dd>
                  <dt>Giá trị</dt><dd className="strong">{vnd(value)}</dd>
                </dl>
                <div className="xs muted">Duyệt sẽ giải phóng lệnh về trạng thái Mới để điều độ gán xe (HM-R3, E12).</div>
              </>
            ) : (
              <table className="t" style={{ fontSize: 12.5 }}>
                <thead><tr><th>Mặt hàng</th><th className="num">SL (L)</th><th className="num">CK</th><th className="num">Giá bán</th><th className="num">Thành tiền</th></tr></thead>
                <tbody>{lines.map(l => (
                  <tr key={l.id}><td><ProductTag id={l.productId} /></td><td className="num">{num(l.qty)}</td><td className="num">{num(l.discount)}</td><td className="num">{num(l.price)}</td><td className="num">{vnd(l.qty * l.price)}</td></tr>
                ))}</tbody>
                <tfoot><tr><td>Tổng</td><td className="num">{num(docLiters(lines))}</td><td colSpan={2} /><td className="num">{vnd(value)}</td></tr></tfoot>
              </table>
            )}
            {order && <div className="xs muted">Giao {fmtDate(order.deliveryDate)} {order.deliveryWindow} · {order.paymentTerm}{order.noteForDispatch && ` · ${order.noteForDispatch}`}</div>}
            {quote?.note && <div className="xs muted">Ghi chú: {quote.note}</div>}
            {ap.decisions.length > 0 && (
              <div className="col gap4 mt4">
                {ap.decisions.map((d, i) => (
                  <div key={i} className="small"><Pill tone={d.action === 'Trả lại' ? 'red' : d.action === 'Duyệt' ? 'green' : 'blue'} size="sm">{d.action}</Pill> {userName(state, d.by)} · {fmtDateTime(d.at)}{d.note && <span className="muted"> – {d.note}</span>}{d.condition && <div className="xs">Điều kiện: {d.condition}</div>}</div>
                ))}
              </div>
            )}
          </div>
          <div className="col gap8">
            <div className="xs muted strong" style={{ textTransform: 'uppercase', letterSpacing: '.06em' }}>Công nợ khách <span className="rule">HM-R4</span></div>
            <CreditPanel customerId={c.id} compact extra={pendingOrder ? value : 0} excludeOrderId={pendingOrder ? order!.id : undefined} />
            <details className="more">
              <summary>Lịch sử thanh toán 3 tháng</summary>
              <PaymentHistory customerId={c.id} />
            </details>
          </div>
        </div>
      </div>
      {ap.status === 'Chờ duyệt' && (mayAct ? (
        <div className="ap-actions">
          <Button variant="primary" icon={<Check size={15} />} onClick={() => doApprove()}>{escalateNext ? 'Đồng ý, chuyển GĐ' : 'Duyệt'}</Button>
          <Button icon={<ClipboardCheck size={15} />} onClick={() => setDlg('cond')}>Duyệt có điều kiện</Button>
          <Button variant="danger-ghost" icon={<CornerUpLeft size={15} />} onClick={() => setDlg('return')}>Trả lại</Button>
        </div>
      ) : why && <div className="ap-actions"><span className="small muted row gap4"><Lock size={13} />{why}</span></div>)}

      {dlg === 'cond' && <ConditionDialog ap={ap} onClose={() => setDlg(null)} onSubmit={(condition, note) => { doApprove({ condition, note }); setDlg(null); }} />}
      {dlg === 'return' && <ReasonDialog title={`Trả lại ${ap.docNo}`} sub="Từ chối hoặc trả lại bắt buộc ghi lý do (DUY-R4)." danger confirmText="Trả lại"
        options={['Yêu cầu khách thanh toán nợ quá hạn trước', 'Giảm số lượng đơn', 'Chiết khấu / giá chưa hợp lý', 'Khác']}
        onClose={() => setDlg(null)} onSubmit={reason => { act(() => bo.post(`/approvals/${ap.id}/return`, { reason }), `Đã trả lại ${ap.docNo}`); setDlg(null); }} />}
    </section>
  );
}

function ConditionDialog({ ap, onClose, onSubmit }: { ap: ApprovalRequest; onClose(): void; onSubmit(condition: string, note: string): void }) {
  const [cond, setCond] = useState('');
  const [note, setNote] = useState('');
  const presets = ap.docType === 'Đơn hàng'
    ? ['Chỉ giao tối đa 20.000 lít', 'Chỉ xuất kho sau khi khách trả nợ quá hạn', 'Giao một chuyến, chuyến sau duyệt lại']
    : ['Chỉ áp dụng cho lô này', 'Hiệu lực đến hết ngày'];
  return (
    <Modal title={`Duyệt có điều kiện ${ap.docNo}`} sub="Điều kiện được lưu và kiểm tra khi lập lệnh xuất kho (DUY-R4)." onClose={onClose}
      footer={<><Button onClick={onClose}>Hủy</Button><Button variant="primary" disabled={!cond.trim()} onClick={() => onSubmit(cond.trim(), note.trim())}>Duyệt kèm điều kiện</Button></>}>
      <div className="col gap12">
        <div className="row wrap gap4">{presets.map(p => <button key={p} className="btn sm" onClick={() => setCond(p)}>{p}</button>)}</div>
        <Field label="Điều kiện" required><input className="input" value={cond} onChange={e => setCond(e.target.value)} autoFocus placeholder="Ví dụ: chỉ giao tối đa 20.000 lít" /></Field>
        <Field label="Ghi chú cho người lập"><textarea className="textarea" value={note} onChange={e => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/** DUY-R5: ủy quyền duyệt khi vắng mặt (mô phỏng, chỉ lưu trong phiên) */
function Delegation() {
  const { state } = useStore();
  const { user } = useSession();
  const [deleg, setDeleg] = useState<{ to: string; until: string; at: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [until, setUntil] = useState(addDays(nowISO(), 3).slice(0, 10));
  if (!['TPKD', 'GD'].includes(user.role)) return null;
  const candidates = state.users.filter(u => ['TPKD', 'GD'].includes(u.role) && u.id !== user.id);
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-b row wrap gap12">
        <UserCog size={18} className="muted" />
        <div className="grow">
          <div className="strong small">Ủy quyền duyệt <span className="rule">DUY-R5</span></div>
          {deleg
            ? <div className="small">Đang ủy quyền cho <b>{userName(state, deleg.to)}</b> đến hết {fmtDate(`${deleg.until}T23:59:00+07:00`)} · ghi nhật ký người ủy quyền và người được ủy quyền lúc {fmtDateTime(deleg.at)}</div>
            : <div className="small muted">Không có ủy quyền đang hiệu lực.</div>}
        </div>
        {deleg ? <Button size="sm" onClick={() => setDeleg(null)}>Thu hồi</Button> : <Button size="sm" onClick={() => { setTo(candidates[0]?.id ?? ''); setOpen(true); }}>Ủy quyền khi vắng mặt</Button>}
      </div>
      {open && (
        <Modal title="Ủy quyền duyệt" sub="Có thời hạn; nhật ký ghi cả người ủy quyền và người được ủy quyền." onClose={() => setOpen(false)}
          footer={<><Button onClick={() => setOpen(false)}>Hủy</Button><Button variant="primary" disabled={!to || !until} onClick={() => { setDeleg({ to, until, at: nowISO() }); setOpen(false); }}>Ủy quyền</Button></>}>
          <div className="col gap12">
            <Field label="Người được ủy quyền" required>
              <select className="select" value={to} onChange={e => setTo(e.target.value)}>
                {candidates.map(u => <option key={u.id} value={u.id}>{u.name} – {u.title}</option>)}
              </select>
            </Field>
            <Field label="Hiệu lực đến hết ngày" required><input type="date" className="input" value={until} onChange={e => setUntil(e.target.value)} /></Field>
            <div className="xs muted">Bản prototype: ủy quyền chỉ lưu trong phiên hiện tại.</div>
          </div>
        </Modal>
      )}
    </div>
  );
}
