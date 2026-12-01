// SCR-04 – Chi tiết đơn: chuỗi chứng từ con, người đang giữ, thời gian ở trạng thái, nhật ký.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Ban, ChevronRight, ClipboardCheck, FileText, Landmark, Package, Scissors, Send, Truck, Wallet, ScrollText, MapPin,
} from 'lucide-react';
import {
  byId, checkOrder, customer, deliveredQty, docAmount, docLiters, fmtDate, fmtDateTime, invoicedQty,
  locationOf, num, releasedQty, since, userName, vnd, type Order,
} from '@shared';
import { useStore } from '../../store';
import { bo } from '../../api';
import { useSession, useVisibleCustomerIds } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Empty, Field, Modal, Pill, ReasonDialog } from '../../ui/kit';
import { CreditPanel, HistoryTimeline, OrderProgressChips, ProductTag, SlaBadge, UserChip } from '../../ui/domain';
import {
  auditOf, chainOf, DELIVERY_HOLDER, INVOICE_HOLDER, invoicePayStatus, lastAt, ORDER_HOLDER, RELEASE_HOLDER, slaItems,
  type ChainLink,
} from './_b/common';
import './_b/sales-b.css';

const BANK_ACC = '0071000888999';

export default function OrderDetail() {
  const { id } = useParams();
  const { state, act, tick } = useStore();
  void tick;
  const { can } = useSession();
  const visible = useVisibleCustomerIds();
  const [dlg, setDlg] = useState<null | 'submit' | 'short' | 'cancel'>(null);
  const [showAllLog, setShowAllLog] = useState(false);

  const o = byId(state.orders, id);
  if (!o) return <div className="content"><Empty title="Không tìm thấy đơn hàng" /></div>;
  if (!visible.has(o.customerId)) return <div className="content"><Empty title="Không có quyền xem đơn này">NV kinh doanh chỉ xem khách mình phụ trách.</Empty></div>;

  const c = customer(state, o.customerId);
  const loc = locationOf(state, o.customerId, o.locationId);
  const value = docAmount(o.lines);
  const chain = chainOf(state, o);
  const audit = auditOf(state, o);
  const ap = (o.approvalId && byId(state.approvals, o.approvalId)) || state.approvals.filter(a => a.docId === o.id).slice(-1)[0];
  const sla = slaItems(state).find(x => x.link === `/orders/${o.id}`)?.sla;
  const quote = o.quoteId ? byId(state.quotes, o.quoteId) : undefined;
  const contract = o.contractId ? byId(state.contracts, o.contractId) : undefined;
  const wh = o.suggestedWarehouseId ? byId(state.warehouses, o.suggestedWarehouseId) : undefined;
  const canEdit = can('sales.edit');
  const st = o.status;

  return (
    <div className="content">
      <PageHead
        scr="SCR-04 · Chi tiết đơn – dòng thời gian"
        crumbs={[{ to: '/sales', label: 'Báo giá & đơn hàng' }]}
        title={<span className="row wrap gap12"><span className="mono">{o.no}</span><Pill status={st} /></span>}
        sub={<span className="row wrap gap8"><Link to={`/debts/${c.id}`}>{c.name}</Link><span className="faint">·</span><span>{num(docLiters(o.lines))} L · {vnd(value)}</span><OrderProgressChips order={o} /></span>}
        actions={<>
          {st === 'Chờ duyệt' && can('sales.approve') && <Link to="/approvals" className="btn primary"><ClipboardCheck size={15} />Mở hộp duyệt</Link>}
          {canEdit && ['Nháp', 'Bị trả lại'].includes(st) && <Button variant="primary" icon={<Send size={15} />} onClick={() => setDlg('submit')}>Gửi đơn</Button>}
          {canEdit && ['Đã duyệt', 'Đang thực hiện'].includes(st) && <Button icon={<Scissors size={15} />} onClick={() => setDlg('short')}>Đóng thiếu</Button>}
          {canEdit && ['Nháp', 'Chờ duyệt', 'Bị trả lại', 'Đã duyệt', 'Đang thực hiện'].includes(st) && <Button variant="danger-ghost" icon={<Ban size={15} />} onClick={() => setDlg('cancel')}>Hủy đơn</Button>}
        </>}
      />

      {/* Người đang giữ */}
      <div className="card mt8" style={{ marginBottom: 16 }}>
        <div className="card-b row wrap gap24">
          <div><div className="xs muted">Trạng thái</div><Pill status={st} /></div>
          <div><div className="xs muted">Người đang chịu trách nhiệm</div><div className="strong">{ORDER_HOLDER[st]}</div></div>
          <div><div className="xs muted">Ở trạng thái này</div><div className="strong">{since(lastAt(o.history) ?? o.date)}</div></div>
          {sla && <div><div className="xs muted">Thời hạn xử lý <span className="rule">4.5</span></div><SlaBadge sla={sla} /></div>}
          <div className="grow" />
          <div><div className="xs muted">NV kinh doanh</div><UserChip id={o.salesRepId} /></div>
        </div>
      </div>

      {st === 'Bị trả lại' && <div style={{ marginBottom: 16 }}><Callout kind="warn" title="Đơn bị trả lại">{[...o.history].reverse().find(h => h.to === 'Bị trả lại')?.note}</Callout></div>}
      {st === 'Tạm giữ' && <div style={{ marginBottom: 16 }}><Callout kind="violet" title="Đơn đang tạm giữ">{[...o.history].reverse().find(h => h.to === 'Tạm giữ')?.note}</Callout></div>}
      {o.approvalCondition && <div style={{ marginBottom: 16 }}><Callout kind="info" title="Điều kiện duyệt (DUY-R4)">{o.approvalCondition} – được kiểm tra khi lập LXK.</Callout></div>}

      <div className="od-grid">
        <div className="col">
          <Card title="Dòng hàng" icon={<Package size={16} />} tight>
            <div className="tw">
              <table className="t">
                <thead><tr>
                  <th>Mặt hàng</th><th className="num">Đặt</th><th className="num">Đã lên lệnh</th><th className="num">Đã giao</th><th className="num">Đã HĐ</th>
                  <th>Kỳ giá</th><th className="num">Giá cơ sở</th><th className="num">CK</th><th className="num">Giá bán</th><th className="num">Thành tiền</th>
                </tr></thead>
                <tbody>
                  {o.lines.map(l => {
                    const closed = state.releases.some(r => r.orderId === o.id && r.exportPeriodCode && r.lines.some(x => x.orderLineId === l.id));
                    return (
                      <tr key={l.id}>
                        <td><ProductTag id={l.productId} /></td>
                        <td className="num">{num(l.qty)}</td>
                        <td className="num">{num(releasedQty(state, o.id, l.productId))}</td>
                        <td className="num">{num(deliveredQty(state, o.id, l.productId, o.billingBasis))}</td>
                        <td className="num">{num(invoicedQty(state, o.id, l.productId))}</td>
                        <td><span className="mono small">{l.periodCode}</span><div className="xs muted">{o.pricingBasis === 'Duyệt đơn' ? 'Giữ giá khi duyệt' : closed ? 'Đã chốt khi xuất kho' : 'Tạm tính'}</div></td>
                        <td className="num">{num(l.basePrice)}</td>
                        <td className="num">{num(l.discount)}</td>
                        <td className="num strong">{num(l.price)}</td>
                        <td className="num">{vnd(l.qty * l.price)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr><td>Tổng</td><td className="num">{num(docLiters(o.lines))}</td><td colSpan={7} className="xs muted">Đơn vị: lít · tính tiền theo {o.billingBasis} <span className="rule">SL-R2</span></td><td className="num">{vnd(value)}</td></tr></tfoot>
              </table>
            </div>
          </Card>

          <Card title="Chuỗi chứng từ" icon={<ChevronRight size={16} />} tight
            actions={<span className="xs muted">LXK → chuyến → PGN → HĐ → thu tiền <span className="rule">3.2</span></span>}>
            {chain.length === 0 ? (
              <div className="card-b">
                <Empty title={['Đã duyệt'].includes(st) ? 'Đang chờ điều độ lên lệnh xuất kho' : 'Chưa có lệnh xuất kho'}>
                  {st === 'Đã duyệt' && <Link to="/dispatch">Mở bảng điều độ</Link>}
                </Empty>
              </div>
            ) : chain.map(cl => <ChainRow key={cl.release.id} cl={cl} order={o} />)}
          </Card>

          <Card title="Nhật ký chuyển trạng thái" icon={<ScrollText size={16} />} tight
            actions={<span className="xs muted">Đơn + chứng từ con · không xóa được <span className="rule">NK-R1</span></span>}>
            <div className="tw">
              <table className="t" style={{ fontSize: 13 }}>
                <thead><tr><th>Thời điểm</th><th>Chứng từ</th><th>Chuyển trạng thái</th><th>Người</th><th>Lý do / ghi chú</th></tr></thead>
                <tbody>
                  {(showAllLog ? audit : audit.slice(0, 12)).map((r, i) => (
                    <tr key={i}>
                      <td className="nowrap small">{fmtDateTime(r.at)}</td>
                      <td className="nowrap">{r.link ? <Link to={r.link} className="mono small">{r.doc}</Link> : <span className="mono small">{r.doc}</span>}</td>
                      <td className="nowrap">{r.from && r.from !== r.to ? <><Pill status={r.from} size="sm" /> <span className="faint">→</span> </> : null}<Pill status={r.to} size="sm" /></td>
                      <td className="nowrap small">{userName(state, r.by)}</td>
                      <td className="small">{r.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {audit.length > 12 && <div className="card-b"><Button size="sm" variant="ghost" onClick={() => setShowAllLog(!showAllLog)}>{showAllLog ? 'Thu gọn' : `Xem tất cả ${audit.length} dòng`}</Button></div>}
          </Card>
        </div>

        <div className="col">
          <Card title="Thông tin đơn">
            <dl className="kv">
              <dt>Khách hàng</dt><dd><Link to={`/debts/${c.id}`}>{c.short}</Link> <span className="muted small">{c.code} · MST {c.taxCode}</span></dd>
              {contract && <><dt>Hợp đồng</dt><dd className="mono small">{contract.code}</dd></>}
              {quote && <><dt>Báo giá nguồn</dt><dd><Link to={`/quotes/${quote.id}`} className="mono small">{quote.no}</Link></dd></>}
              <dt>Ngày đặt</dt><dd>{fmtDateTime(o.date)}</dd>
              <dt>Giao yêu cầu</dt><dd>{fmtDate(o.deliveryDate)} · {o.deliveryWindow}</dd>
              <dt>Nhận hàng</dt><dd>{o.receiveMode}</dd>
              {loc && <><dt>Điểm giao</dt><dd><div className="row gap4"><MapPin size={13} />{loc.name}</div><div className="xs muted">{loc.address}</div><div className="xs">{loc.receiver} · {loc.phone}</div>{loc.tankNote && <div className="xs warn-text">{loc.tankNote}</div>}</dd></>}
              <dt>Kho đề xuất</dt><dd>{wh ? `${wh.code} – ${wh.name}` : '—'}</dd>
              <dt>Thanh toán</dt><dd>{o.paymentTerm}</dd>
              <dt>Chốt giá theo</dt><dd>{o.pricingBasis === 'Xuất kho' ? 'Thời điểm xuất kho' : 'Thời điểm duyệt đơn'} <span className="rule">GIA-R4</span></dd>
              <dt>Tính tiền theo</dt><dd>{o.billingBasis}</dd>
            </dl>
            {o.noteForDispatch && <div className="mt12"><Callout kind="info" title="Ghi chú cho điều độ">{o.noteForDispatch}</Callout></div>}
          </Card>

          {c.prepaid && (
            <Card title="Đề nghị thanh toán" icon={<Wallet size={16} />} actions={<span className="rule">DH-R9</span>}>
              <dl className="kv">
                <dt>Số tiền</dt><dd className="strong">{vnd(value)}</dd>
                <dt>Tài khoản</dt><dd><span className="mono">{BANK_ACC}</span> · Vietcombank</dd>
                <dt>Nội dung CK</dt><dd className="mono strong">{c.code} CK {o.no}</dd>
                <dt>Đã nhận</dt><dd>{vnd(c.prepaidBalance)} <span className="muted small">(số dư trả trước)</span></dd>
              </dl>
              <div className="xs muted mt8">Nội dung chứa số đơn để hệ thống tự khớp sao kê (quy tắc 1).</div>
            </Card>
          )}

          <Card title="Công nợ khách" icon={<Landmark size={16} />} actions={<Link to={`/debts/${c.id}`} className="small">Chi tiết</Link>}>
            <CreditPanel customerId={c.id} compact extra={['Nháp', 'Bị trả lại'].includes(st) ? value : 0} excludeOrderId={['Nháp', 'Bị trả lại'].includes(st) ? o.id : undefined} />
          </Card>

          {ap && (
            <Card title="Yêu cầu duyệt" icon={<ClipboardCheck size={16} />} actions={<Pill status={ap.status} size="sm" />}>
              <div className="col gap8">
                {ap.violations.map((v, i) => (
                  <div key={i} className="row top gap8">
                    <Pill tone={v.level === 'GD' ? 'red' : 'amber'} size="sm">{v.level === 'GD' ? 'GĐ' : 'TP KD'}</Pill>
                    <div><div className="strong small">{v.label}</div><div className="xs muted">{v.detail}</div></div>
                  </div>
                ))}
                <div className="xs muted">Cấp duyệt cuối: <b>{ap.finalLevel === 'GD' ? 'Giám đốc' : 'TP kinh doanh'}</b> · cấp hiện tại: {ap.currentLevel === 'GD' ? 'Giám đốc' : 'TP kinh doanh'} <span className="rule">DUY-R1</span></div>
                {ap.decisions.length > 0 && <div className="divider" style={{ margin: '4px 0' }} />}
                {ap.decisions.map((d, i) => (
                  <div key={i} className="small"><b>{d.action}</b> · {userName(state, d.by)} · {fmtDateTime(d.at)}{d.note && <div className="xs muted">{d.note}</div>}{d.condition && <div className="xs">Điều kiện: {d.condition}</div>}</div>
                ))}
              </div>
            </Card>
          )}

          <Card title="Lịch sử đơn">
            <HistoryTimeline history={o.history} limit={8} />
          </Card>
        </div>
      </div>

      {dlg === 'submit' && <SubmitDialog order={o} onClose={() => setDlg(null)} onConfirm={() => {
        act(() => bo.post<{ check: { auto: boolean; finalLevel?: string } }>(`/orders/${o.id}/submit`), r => r.check.auto ? 'Đơn đã duyệt tự động, đã báo điều độ' : `Đã gửi duyệt – cấp cuối ${r.check.finalLevel === 'GD' ? 'Giám đốc' : 'TP kinh doanh'}`);
        setDlg(null);
      }} />}
      {dlg === 'short' && <ReasonDialog title={`Đóng thiếu ${o.no}`} sub="Phần chưa giao được đóng; phần đã giao tiếp tục xuất HĐ và thu tiền (DH-R5)."
        options={['Khách không nhận thêm', 'Hết nhu cầu', 'Thiếu hàng tại kho', 'Khác']} confirmText="Đóng thiếu"
        onClose={() => setDlg(null)} onSubmit={reason => { act(() => bo.post(`/orders/${o.id}/short-close`, { reason }), 'Đã đóng thiếu đơn'); setDlg(null); }} />}
      {dlg === 'cancel' && <CancelDialog order={o} onClose={() => setDlg(null)} onConfirm={reason => { act(() => bo.post(`/orders/${o.id}/cancel`, { reason }), 'Đã hủy đơn'); setDlg(null); }} />}
    </div>
  );
}

function ChainRow({ cl, order }: { cl: ChainLink; order: Order }) {
  const { state } = useStore();
  const { release: r, trip, delivery: g, invoices, payments } = cl;
  const wh = byId(state.warehouses, r.warehouseId);
  const veh = trip ? byId(state.vehicles, trip.vehicleId) : undefined;
  const drv = trip ? byId(state.drivers, trip.driverId) : undefined;
  const loss = g ? state.lossReports.find(l => l.deliveryId === g.id) : undefined;
  const dL15 = (g?.readings ?? []).reduce((a, x) => a + x.l15, 0);
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  const issued = invoices.filter(i => i.number);
  const Arrow = () => <span className="chain-arrow"><ChevronRight size={16} /></span>;
  return (
    <div className="chain-row">
      <div className="chain">
        <div className="chain-node">
          <span className="k"><Package size={11} />Lệnh xuất kho</span>
          <Link to={`/warehouse/${r.id}`} className="mono strong">{r.no}</Link>
          <Pill status={r.status} size="sm" />
          <span className="xs">{wh?.code} · {r.lines.map(l => `${num(l.qty)} L`).join(' + ')}</span>
          <span className="holder">{RELEASE_HOLDER[r.status]} · {since(lastAt(r.history) ?? order.date)}</span>
          {r.holdReason && <span className="xs" style={{ color: 'var(--violet-fg)' }}>{r.holdReason}</span>}
        </div>
        <Arrow />
        {trip ? (
          <div className="chain-node">
            <span className="k"><Truck size={11} />Chuyến xe</span>
            <Link to="/tracking" className="mono strong">{trip.no}</Link>
            <Pill status={trip.status} size="sm" />
            <span className="xs">{veh?.plate} · {drv?.name}</span>
            <span className="holder">Điều độ theo dõi</span>
          </div>
        ) : r.customerVehicle ? (
          <div className="chain-node">
            <span className="k"><Truck size={11} />Khách nhận tại kho</span>
            <span className="strong">{r.customerVehicle.plate || 'Chưa khai báo xe'}</span>
            <span className="xs">{r.customerVehicle.driver}</span>
            <span className="holder">Thủ kho kiểm tra giấy tờ <span className="rule">LX-R10</span></span>
          </div>
        ) : (
          <div className="chain-node empty"><span className="k"><Truck size={11} />Chuyến xe</span><Link to="/dispatch" className="small">Chưa gán xe →</Link></div>
        )}
        <Arrow />
        {g ? (
          <div className="chain-node">
            <span className="k"><FileText size={11} />Phiếu giao nhận</span>
            <span className="mono strong">{g.no}</span>
            <Pill status={g.status} size="sm" />
            {dL15 > 0 && <span className="xs">{num(dL15)} L15 khách nhận</span>}
            <span className="holder">{DELIVERY_HOLDER[g.status]} · {since(lastAt(g.history) ?? order.date)}</span>
            {loss && <Link to={`/claims/${loss.id}`} className="xs danger-text">{loss.no} · {loss.status}</Link>}
          </div>
        ) : <div className="chain-node empty"><span className="k"><FileText size={11} />Phiếu giao nhận</span><span className="small">Sinh khi xuất kho</span></div>}
        <Arrow />
        {invoices.length ? (
          <div className="chain-node">
            <span className="k"><FileText size={11} />Hóa đơn</span>
            {invoices.map(i => (
              <div key={i.id} className="col gap4">
                <Link to="/invoices" className="mono strong">{i.number ? `HĐ ${i.number}` : 'HĐ nháp'}</Link>
                <Pill status={i.status} size="sm" />
                <span className="xs">{vnd(i.total)} · hạn {fmtDate(i.dueDate)}</span>
                <span className="holder">{INVOICE_HOLDER[i.status]}</span>
              </div>
            ))}
          </div>
        ) : <div className="chain-node empty"><span className="k"><FileText size={11} />Hóa đơn</span><span className="small">{g?.status === 'Khách khiếu nại' ? 'Chặn do khiếu nại (HD-R8)' : 'Sinh khi PGN xác nhận'}</span></div>}
        <Arrow />
        {issued.length ? (
          <div className="chain-node">
            <span className="k"><Wallet size={11} />Thu tiền</span>
            {issued.map(i => <Pill key={i.id} status={invoicePayStatus(i)} size="sm" />)}
            <span className="xs strong">{vnd(paid)} / {vnd(issued.reduce((a, i) => a + i.total, 0))}</span>
            {payments.map(p => <Link key={p.id} to="/bank" className="xs">{p.kind} · {p.ref} · {fmtDate(p.at)}</Link>)}
            <span className="holder">KT công nợ; NV KD nhắc nợ</span>
          </div>
        ) : <div className="chain-node empty"><span className="k"><Wallet size={11} />Thu tiền</span><span className="small">Sau khi HĐ cấp mã</span></div>}
      </div>
    </div>
  );
}

function SubmitDialog({ order, onClose, onConfirm }: { order: Order; onClose(): void; onConfirm(): void }) {
  const { state } = useStore();
  const { actor } = useSession();
  const r = checkOrder(state, order, actor.role);
  return (
    <Modal title={`Gửi đơn ${order.no}`} sub="Kết quả kiểm tra trước khi gửi (DH-R1)" onClose={onClose} wide
      footer={<><Button onClick={onClose}>Hủy</Button><Button variant="primary" icon={<Send size={15} />} onClick={onConfirm}>{r.auto ? 'Gửi – duyệt tự động' : 'Gửi duyệt'}</Button></>}>
      <div className="col gap12">
        {r.auto
          ? <Callout kind="ok" title="Trong hạn mức, đơn sẽ được duyệt tự động">Điều độ nhận thông báo ngay sau khi gửi (DH-R2).</Callout>
          : <Callout kind="warn" title={`Cần duyệt – cấp cuối: ${r.finalLevel === 'GD' ? 'Giám đốc' : 'TP kinh doanh'}`}>
              <ul>{r.violations.map((v, i) => <li key={i}><b>{v.label}</b>: {v.detail} <span className="xs">({v.level === 'GD' ? 'GĐ' : 'TP KD'})</span></li>)}</ul>
              {r.escalatedSelf && <div className="small mt4">Bạn là TP KD tự lập đơn nên yêu cầu chuyển thẳng Giám đốc (DUY-R3).</div>}
              <div className="small mt4">Một yêu cầu duyệt duy nhất gom mọi lý do (DUY-R1).</div>
            </Callout>}
        <CreditPanel customerId={order.customerId} extra={docAmount(order.lines)} excludeOrderId={order.id} />
      </div>
    </Modal>
  );
}

function CancelDialog({ order, onClose, onConfirm }: { order: Order; onClose(): void; onConfirm(reason: string): void }) {
  const { state } = useStore();
  const { actor } = useSession();
  const [reason, setReason] = useState('');
  const [consent, setConsent] = useState(false);
  const approved = ['Đã duyệt', 'Đang thực hiện'].includes(order.status);
  const needConsent = approved && actor.role === 'NVKD';
  const rels = state.releases.filter(r => r.orderId === order.id && r.status !== 'Đã hủy');
  const blocked = rels.filter(r => ['Đang xuất', 'Đã xuất kho', 'Đang giao', 'Đã giao'].includes(r.status));
  return (
    <Modal title={`Hủy đơn ${order.no}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Không</Button><Button variant="danger" disabled={!reason.trim() || (needConsent && !consent) || blocked.length > 0} onClick={() => onConfirm(reason.trim() + (needConsent ? ' (TP KD đã đồng ý)' : ''))}>Hủy đơn</Button></>}>
      <div className="col gap12">
        {blocked.length > 0
          ? <Callout kind="danger" title="Không hủy được (DH-R6)">Đơn đã có lệnh từ Đang xuất trở đi: {blocked.map(r => r.no).join(', ')}. Xử lý theo ngoại lệ E04.</Callout>
          : rels.length > 0 && <Callout kind="warn" title="Các lệnh chưa xuất sẽ bị hủy theo">{rels.map(r => r.no).join(', ')} – hệ thống báo điều độ và tài xế.</Callout>}
        <Field label="Lý do hủy" required><textarea className="textarea" value={reason} onChange={e => setReason(e.target.value)} autoFocus /></Field>
        {needConsent && <label className="check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />TP kinh doanh đã đồng ý hủy đơn đã duyệt</label>}
      </div>
    </Modal>
  );
}
