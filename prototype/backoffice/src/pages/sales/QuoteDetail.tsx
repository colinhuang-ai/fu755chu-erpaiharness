// SCR-02 · Chi tiết báo giá: dòng giá, xem trước PDF, gửi khách, khách chốt / từ chối, sao chép
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Copy, FileCheck2, Lock, Mail, MessageCircle, Pencil, Send, ThumbsDown, ThumbsUp, X, Clock } from 'lucide-react';
import {
  byId, customer as getCustomer, docAmount, duration, fmtDate, fmtDateTime, locationOf, minutesBetween, nowISO,
  product, upcomingPeriod, userName, vnd, type Quote,
} from '@shared';
import { useStore, useTick } from '../../store';
import { bo } from '../../api';
import { useSession } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, ConfirmDialog, Empty, Pill, ReasonDialog } from '../../ui/kit';
import { HistoryTimeline, ProductTag, UserChip } from '../../ui/domain';
import { quoteHolder } from './_a/common';
import './_a/sales-a.css';

const ACTIVE = ['Nháp', 'Chờ duyệt', 'Đã duyệt', 'Đã gửi', 'Đã chốt'];
const REJECT = ['Giá cao', 'Đã mua nơi khác', 'Chưa có nhu cầu', 'Khác'];

export default function QuoteDetail() {
  const { id } = useParams();
  const { state, act } = useStore();
  useTick();
  const { can } = useSession();
  const nav = useNavigate();
  const [dialog, setDialog] = useState<'reject' | 'cancel' | 'send' | null>(null);
  const q = byId(state.quotes, id);
  if (!q) return <div className="content"><PageHead scr="SCR-02" title="Báo giá" crumbs={[{ to: '/sales?tab=quotes', label: 'Báo giá & đơn' }]} /><Empty title="Không tìm thấy báo giá" /></div>;

  const c = getCustomer(state, q.customerId);
  const loc = locationOf(state, q.customerId, q.locationId);
  const wh = byId(state.warehouses, q.warehouseId);
  const edit = can('sales.edit');
  const left = minutesBetween(nowISO(), q.validUntil);
  const next = upcomingPeriod(state);
  const approval = [...state.approvals].filter(a => a.docId === q.id).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];
  const canPdf = ['Đã duyệt', 'Đã gửi', 'Đã chốt'].includes(q.status);
  const total = docAmount(q.lines);

  const won = async () => {
    const o = await act(() => bo.post<{ id: string; no: string }>(`/quotes/${q.id}/won`), o => `Đã tạo đơn nháp ${o.no} từ ${q.no}`);
    if (o) nav(`/orders/${o.id}`);
  };
  const copy = async () => {
    const nq = await act(() => bo.post<{ id: string; no: string }>(`/quotes/${q.id}/copy`), x => `Đã tạo ${x.no} với giá kỳ hiện hành`);
    if (nq) nav(`/quotes/${nq.id}`);
  };
  const submit = () => act(() => bo.post<{ check: { auto: boolean; finalLevel?: string } }>(`/quotes/${q.id}/submit`),
    r => r.check.auto ? 'Báo giá đã duyệt – có thể gửi khách' : `Đã gửi ${r.check.finalLevel === 'GD' ? 'Giám đốc' : 'TP KD'} duyệt`);
  const reject = async (text: string) => {
    // ReasonDialog trả "Giá cao – ghi chú" hoặc chỉ ghi chú khi chọn "Khác"; backend nhận reason (4 lựa chọn) + note.
    const opt = REJECT.find(o => text === o || text.startsWith(`${o} – `));
    const body = opt ? { reason: opt, note: text.slice(opt.length + 3) || undefined } : { reason: 'Khác', note: text };
    if (await act(() => bo.post(`/quotes/${q.id}/reject`, body), 'Đã ghi nhận khách từ chối') !== undefined) setDialog(null);
  };

  const actions = edit && (
    <>
      {q.status === 'Nháp' && <>
        <Button icon={<Pencil size={15} />} onClick={() => nav('/quotes/new', { state: { editQuoteId: q.id } })}>Sửa</Button>
        <Button variant="primary" icon={<FileCheck2 size={15} />} onClick={submit}>Hoàn tất / Gửi duyệt</Button>
      </>}
      {q.status === 'Đã duyệt' && <Button variant="primary" icon={<Send size={15} />} onClick={() => setDialog('send')}>Gửi khách</Button>}
      {q.status === 'Đã gửi' && <>
        <Button icon={<ThumbsDown size={15} />} onClick={() => setDialog('reject')}>Khách từ chối</Button>
        <Button variant="primary" icon={<ThumbsUp size={15} />} onClick={won} disabled={left < 0}>Khách chốt → tạo đơn</Button>
      </>}
      {q.status === 'Đã chốt' && left >= 0 && <Button icon={<ThumbsUp size={15} />} onClick={won}>Tạo thêm đơn</Button>}
      {['Nháp', 'Chờ duyệt', 'Đã duyệt'].includes(q.status) && <Button variant="danger-ghost" icon={<X size={15} />} onClick={() => setDialog('cancel')}>Hủy</Button>}
      {!['Nháp'].includes(q.status) && <Button icon={<Copy size={15} />} onClick={copy}>Sao chép thành báo giá mới</Button>}
    </>
  );

  return (
    <div className="content">
      <PageHead scr="SCR-02" crumbs={[{ to: '/sales?tab=quotes', label: 'Báo giá & đơn' }]}
        title={<span className="row wrap gap8"><span className="mono">{q.no}</span><Pill status={q.status} /></span>}
        sub={<>{c.name}{c.isProspect && <span className="tag" style={{ marginLeft: 6 }}>khách tiềm năng</span>} · lập {fmtDateTime(q.date)} · đang giữ: {quoteHolder(state, q)}</>}
        actions={actions} />

      {q.status === 'Hết hiệu lực' && <div className="mt8" style={{ marginBottom: 16 }}><Callout kind="danger" title="Báo giá đã hết hiệu lực – không tạo đơn được (BG-R3)">Dùng "Sao chép thành báo giá mới" để lấy giá kỳ hiện hành.</Callout></div>}
      {q.status === 'Đã gửi' && c.isProspect && <div style={{ marginBottom: 16 }}><Callout kind="info" title="Khách tiềm năng">Trước khi bấm "Khách chốt", cần hoàn thiện hồ sơ khách (MST, địa chỉ xuất hóa đơn) – BR-BH-30.</Callout></div>}
      {q.status === 'Khách từ chối' && <div style={{ marginBottom: 16 }}><Callout kind="danger" title={`Khách từ chối: ${q.rejectReason}`}>Lý do được dùng cho báo cáo tỷ lệ chốt (BG-R6).</Callout></div>}

      <div className="sa-layout">
        <div className="col gap16">
          <Card title="Dòng hàng" tight>
            <div className="tw">
              <table className="t">
                <thead><tr><th>Mặt hàng</th><th className="num">Số lượng</th><th>Kỳ giá</th><th className="num">Giá cơ sở</th><th className="num">CK đ/L</th><th className="num">Giá bán</th><th className="num">Thành tiền</th></tr></thead>
                <tbody>
                  {q.lines.map(l => (
                    <tr key={l.id}>
                      <td><ProductTag id={l.productId} /></td>
                      <td className="num">{l.qty.toLocaleString('vi-VN')} L</td>
                      <td className="mono small">{l.periodCode}</td>
                      <td className="num">{l.basePrice.toLocaleString('vi-VN')}</td>
                      <td className="num">{l.discount.toLocaleString('vi-VN')}</td>
                      <td className="num strong">{l.price.toLocaleString('vi-VN')}</td>
                      <td className="num">{vnd(l.qty * l.price)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={6}>Tổng thanh toán (đã gồm thuế GTGT)</td><td className="num">{vnd(total)}</td></tr></tfoot>
              </table>
            </div>
          </Card>

          <Card title={<span className="row gap8"><span className="strong">Bản PDF gửi khách</span>{!canPdf && <span className="tag"><Lock size={11} />chưa duyệt</span>}</span>}>
            <QuotePdf q={q} locked={!canPdf} />
          </Card>
        </div>

        <div className="sa-side">
          <Card title="Thông tin">
            <dl className="kv">
              <dt>Khách</dt><dd>{c.short} <span className="muted">· {c.code}</span></dd>
              <dt>NV phụ trách</dt><dd><UserChip id={q.salesRepId} /></dd>
              <dt>Hiệu lực đến</dt><dd>
                {fmtDateTime(q.validUntil)}
                {ACTIVE.includes(q.status) && <div className={`sla ${left < 0 ? 'over' : left < 120 ? 'soon' : 'ok'}`}><Clock size={12} />{left < 0 ? 'đã quá hạn' : `còn ${duration(left)}`}</div>}
                {ACTIVE.includes(q.status) && next && next.effectiveFrom <= q.validUntil && <div className="xs warn-text">Kỳ giá {next.code} hiệu lực {fmtDateTime(next.effectiveFrom)}</div>}
              </dd>
              <dt>Nhận hàng</dt><dd>{q.receiveMode}{loc && <div className="small muted">{loc.name} · vùng {loc.region}</div>}</dd>
              <dt>Kho dự kiến</dt><dd>{wh?.code} – {wh?.name}</dd>
              <dt>Thanh toán</dt><dd>{q.paymentTerm}</dd>
              <dt>Gửi khách</dt><dd>{q.sentVia ? `${q.sentVia} · ${fmtDateTime(q.sentAt)}` : <span className="faint">Chưa gửi</span>}</dd>
              {q.orderIds.length > 0 && <><dt>Đơn đã tạo</dt><dd className="col gap4">{q.orderIds.map(oid => { const o = byId(state.orders, oid); return o && <Link key={oid} className="mono" to={`/orders/${oid}`}>{o.no}</Link>; })}</dd></>}
            </dl>
          </Card>

          {approval && (
            <Card title={<span className="row gap8"><span className="strong">Yêu cầu duyệt</span><Pill status={approval.status} size="sm" /></span>}>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {approval.violations.map((v, i) => <li key={i}><b>{v.label}</b>: {v.detail} ({v.level === 'GD' ? 'GĐ' : 'TP KD'})</li>)}
              </ul>
              <div className="small muted mt8">Cấp cuối: {approval.finalLevel === 'GD' ? 'Giám đốc' : 'TP KD'}{approval.status === 'Chờ duyệt' && ` · đang chờ ${approval.currentLevel === 'GD' ? 'Giám đốc' : 'TP KD'}`}</div>
              {approval.decisions.map((d, i) => <div key={i} className="small mt4">{fmtDateTime(d.at)} · {userName(state, d.by)}: <b>{d.action}</b>{d.note && ` – ${d.note}`}</div>)}
            </Card>
          )}

          <Card title="Nhật ký"><HistoryTimeline history={q.history} /></Card>
        </div>
      </div>

      {dialog === 'reject' && <ReasonDialog title="Khách từ chối báo giá" sub="Bắt buộc chọn lý do để báo cáo tỷ lệ chốt (BG-R6)" options={REJECT} danger confirmText="Ghi nhận từ chối"
        onClose={() => setDialog(null)} onSubmit={reject} />}
      {dialog === 'cancel' && <ConfirmDialog title={`Hủy ${q.no}?`} danger confirmText="Hủy báo giá" onClose={() => setDialog(null)}
        onConfirm={() => { act(() => bo.post(`/quotes/${q.id}/cancel`), 'Đã hủy báo giá'); setDialog(null); }}>
        <p>Báo giá chưa gửi khách sẽ chuyển <Pill status="Đã hủy" size="sm" />. Số báo giá không được dùng lại.</p>
      </ConfirmDialog>}
      {dialog === 'send' && <SendDialog q={q} onClose={() => setDialog(null)} onSend={via => { act(() => bo.post(`/quotes/${q.id}/send`, { via }), `Đã gửi ${q.no} qua ${via}`); setDialog(null); }} />}
    </div>
  );
}

function SendDialog({ q, onClose, onSend }: { q: Quote; onClose(): void; onSend(via: 'Zalo' | 'Email'): void }) {
  const { state } = useStore();
  const loc = locationOf(state, q.customerId, q.locationId) ?? getCustomer(state, q.customerId).locations[0];
  return (
    <ConfirmDialog title={`Gửi ${q.no} cho khách`} confirmText="Gửi qua Zalo" onClose={onClose} onConfirm={() => onSend('Zalo')}>
      <p className="small muted">Gửi PDF ngay từ hệ thống; thời điểm và kênh gửi được lưu lại (BG-R4).</p>
      <div className="col gap8 mt12">
        <button className="menu-item" onClick={() => onSend('Zalo')}><MessageCircle size={16} /><span className="grow">Zalo · {loc?.receiver} ({loc?.phone})</span></button>
        <button className="menu-item" onClick={() => onSend('Email')}><Mail size={16} /><span className="grow">Email · ketoan@{getCustomer(state, q.customerId).code.toLowerCase()}.vn</span></button>
      </div>
    </ConfirmDialog>
  );
}

/** Bản xem trước PDF báo giá (chỉ xuất khi đã duyệt – BG-R2) */
function QuotePdf({ q, locked }: { q: Quote; locked: boolean }) {
  const { state } = useStore();
  const c = getCustomer(state, q.customerId);
  const loc = locationOf(state, q.customerId, q.locationId);
  const total = docAmount(q.lines);
  return (
    <div className={`sa-pdf${locked ? ' locked' : ''}`}>
      {locked && <div className="sa-pdf-lock"><div><Lock size={18} /><div className="strong mt4">Chưa xuất được PDF</div><div className="small muted">Báo giá phải ở trạng thái Đã duyệt mới xuất PDF và gửi khách (BG-R2).</div></div></div>}
      <div className="lh">
        <div><b>CÔNG TY CP XĂNG DẦU VIBE (mẫu)</b><div>Đường Huỳnh Tấn Phát, Nhà Bè, TP.HCM</div><div>MST 0300000000 · Hotline 1900 0000</div></div>
        <div style={{ textAlign: 'right' }}><div>Số: <b>{q.no}</b></div><div>Ngày: {fmtDate(q.date)}</div></div>
      </div>
      <h4>BẢNG BÁO GIÁ</h4>
      <div>Kính gửi: <b>{c.name}</b>{c.taxCode && ` – MST ${c.taxCode}`}</div>
      {loc && <div>Địa điểm giao: {loc.name}, {loc.address}</div>}
      <table>
        <thead><tr><th>STT</th><th>Mặt hàng</th><th>ĐVT</th><th>Số lượng</th><th>Đơn giá (đ/lít, gồm VAT)</th><th>Thành tiền</th></tr></thead>
        <tbody>
          {q.lines.map((l, i) => (
            <tr key={l.id}><td>{i + 1}</td><td>{product(state, l.productId).name}</td><td>lít</td><td style={{ textAlign: 'right' }}>{l.qty.toLocaleString('vi-VN')}</td><td style={{ textAlign: 'right' }}>{l.price.toLocaleString('vi-VN')}</td><td style={{ textAlign: 'right' }}>{(l.qty * l.price).toLocaleString('vi-VN')}</td></tr>
          ))}
          <tr><td colSpan={5} style={{ textAlign: 'right', fontWeight: 600 }}>Tổng cộng</td><td style={{ textAlign: 'right', fontWeight: 600 }}>{total.toLocaleString('vi-VN')}</td></tr>
        </tbody>
      </table>
      <div>• Giá theo kỳ điều hành {q.lines[0]?.periodCode}, đã gồm thuế GTGT 10% và thuế BVMT.</div>
      <div>• Hình thức nhận: {q.receiveMode}. Thanh toán: {q.paymentTerm}.</div>
      <div>• Báo giá có hiệu lực đến {fmtDateTime(q.validUntil)} hoặc khi kỳ giá mới có hiệu lực, tùy thời điểm nào đến trước.</div>
      {q.note && <div>• {q.note}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18, textAlign: 'center' }}>
        <div><b>NHÂN VIÊN KINH DOANH</b><div style={{ height: 36 }} />{userName(state, q.salesRepId)}</div>
      </div>
    </div>
  );
}
