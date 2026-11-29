// SCR-10 – Biên bản hao hụt / khiếu nại số lượng
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Gavel, MapPin, MessageSquareWarning, ScrollText, ShieldAlert } from 'lucide-react';
import {
  byId, closeLoss, concludeLoss, customer, fmtDateTime, locationOf, lossCalc, num4, product, resolveComplaint, userName, vnd,
  type ErpState, type LossReport,
} from '@shared';
import { useStore } from '../../store';
import { useSession } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Empty, Field, NumInput, Pill, Seg, Stat } from '../../ui/kit';
import { DocLink, HistoryTimeline, ProductTag } from '../../ui/domain';
import { PhotoTile } from './opsUi';
import './ops.css';

type Filter = 'open' | 'all';

export default function Claims() {
  const { state } = useStore();
  const { id } = useParams();
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>('open');
  const list = state.lossReports.filter(l => filter === 'all' || l.status !== 'Đóng').sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  const sel = id ? byId(state.lossReports, id) : list[0];
  return (
    <div className="content">
      <PageHead scr="SCR-10" title="Biên bản hao hụt / khiếu nại" sub="Số liệu xuất – giao, niêm chì, ảnh, kết luận nguyên nhân và người chịu lỗi"
        actions={<Seg<Filter> options={[{ key: 'open', label: 'Đang mở' }, { key: 'all', label: 'Tất cả' }]} value={filter} onChange={setFilter} />} />
      <div className="cl-layout">
        <div>
          {list.length === 0 && <Card><Empty icon={<ScrollText size={32} />} title="Không có biên bản đang mở" /></Card>}
          {list.map(l => <ClaimItem key={l.id} s={state} l={l} on={l.id === sel?.id} onClick={() => nav(`/claims/${l.id}`)} />)}
        </div>
        <div>{sel ? <ClaimDetail key={sel.id} l={sel} /> : null}</div>
      </div>
    </div>
  );
}

function ClaimItem({ s, l, on, onClick }: { s: ErpState; l: LossReport; on: boolean; onClick(): void }) {
  const g = byId(s.deliveries, l.deliveryId);
  const lc = lossCalc(l.exportL15, l.deliverL15, l.normPct);
  return (
    <div className={`wh-q${on ? ' on' : ''}`} onClick={onClick}>
      <div className="row between"><b className="mono small">{l.no}</b><Pill status={l.status} size="sm" /></div>
      <div className="row gap4 mt4">
        <Pill tone={l.kind === 'Hao hụt' ? 'violet' : 'amber'} size="sm">{l.kind === 'Hao hụt' ? <ShieldAlert size={11} /> : <MessageSquareWarning size={11} />}{l.kind}</Pill>
        <span className="small strong">{g ? customer(s, g.customerId).short : ''}</span>
      </div>
      <div className="xs muted mt4">{l.reason}</div>
      <div className="xs mt4">Xuất {l.exportL15.toLocaleString('vi-VN')} · giao {l.deliverL15.toLocaleString('vi-VN')} L15 · <b className={lc.over ? 'danger-text' : ''}>{lc.lossPct.toFixed(2).replace('.', ',')}%</b> · {fmtDateTime(l.openedAt)}</div>
    </div>
  );
}

function ClaimDetail({ l }: { l: LossReport }) {
  const { state, run } = useStore();
  const { actor, can } = useSession();
  const g = byId(state.deliveries, l.deliveryId)!;
  const r = byId(state.releases, l.releaseId)!;
  const o = byId(state.orders, r.orderId)!;
  const t = r.tripId ? byId(state.trips, r.tripId) : undefined;
  const d = t ? byId(state.drivers, t.driverId) : undefined;
  const v = t ? byId(state.vehicles, t.vehicleId) : undefined;
  const w = byId(state.warehouses, r.warehouseId)!;
  const loc = locationOf(state, g.customerId, g.locationId);
  const lc = lossCalc(l.exportL15, l.deliverL15, l.normPct);
  const pid = r.lines[0].productId;
  const avg = w.avgCost[pid];
  const overL15 = Math.max(0, lc.loss - lc.normL15);
  const isComplaint = l.kind === 'Khiếu nại số lượng';
  const inv = state.invoices.find(i => i.deliveryIds.includes(g.id));

  const compRows = (r.readings ?? []).map(x => {
    const dr = (g.readings ?? []).find(y => y.no === x.no);
    return { x, dr };
  });

  return (
    <div className="col gap16">
      <Card title={<div><div className="row gap8 wrap"><b className="mono">{l.no}</b><Pill tone={isComplaint ? 'amber' : 'violet'} size="sm">{l.kind}</Pill><Pill status={l.status} /></div>
        <div className="xs muted mt4">PGN <span className="mono">{g.no}</span> · LXK <span className="mono">{r.no}</span> · đơn <DocLink to={`/orders/${o.id}`}>{o.no}</DocLink></div></div>}>
        <dl className="kv">
          <dt>Khách / điểm giao</dt><dd>{customer(state, g.customerId).name} · {loc?.name}</dd>
          {t && <><dt>Chuyến</dt><dd><span className="mono">{t.no}</span> · {v?.plate} · {d?.name} ({d?.code})</dd></>}
          <dt>Kho xuất</dt><dd>{w.name} · xuất {fmtDateTime(r.exportedAt)}</dd>
          <dt>Giờ đến / giao xong</dt><dd>{fmtDateTime(g.arrivedAt)} → {fmtDateTime(g.finishedAt)}{g.clockSkewFlag && <span className="warn-text"> · lệch giờ thiết bị</span>}</dd>
          <dt>GPS check-in</dt><dd className="row gap4"><MapPin size={13} />{g.gps ? `${g.gps.distanceM} m từ điểm giao` : '—'}{g.gps?.flagged && <Pill tone="amber" size="sm">ngoài bán kính 300 m</Pill>}</dd>
          <dt>Lý do mở</dt><dd>{l.reason}</dd>
        </dl>
      </Card>

      <div className="grid c4">
        <Stat label="L15 xuất kho" value={l.exportL15.toLocaleString('vi-VN')} unit="L15" />
        <Stat label={isComplaint ? 'L15 theo đồng hồ xe' : 'L15 giao'} value={l.deliverL15.toLocaleString('vi-VN')} unit="L15" />
        <Stat label="Hao hụt vận chuyển" value={`${lc.loss.toLocaleString('vi-VN')}`} unit={`L15 · ${lc.lossPct.toFixed(2).replace('.', ',')}%`} tone={lc.over ? 'danger' : 'ok'} />
        <Stat label="Định mức" value={`${String(l.normPct).replace('.', ',')}%`} unit={`= ${lc.normL15.toLocaleString('vi-VN')} L15`} hint={lc.over ? `Vượt ${overL15.toLocaleString('vi-VN')} L15 ≈ ${vnd(overL15 * avg)}` : 'Trong định mức'} />
      </div>

      {isComplaint && g.complaint && (
        <Callout kind="warn" title={`Khách khiếu nại ${g.complaint.type.toLowerCase()} – chặn hóa đơn (GN-R4, HD-R8)`}>
          <div>{g.complaint.note}</div>
          {g.complaint.claimedL15 !== undefined && <div className="mt4">Khách xác nhận nhận: <b>{g.complaint.claimedL15.toLocaleString('vi-VN')} L15</b> · chênh với đồng hồ xe {(l.deliverL15 - g.complaint.claimedL15).toLocaleString('vi-VN')} L15</div>}
          <div className="xs mt4">Người nhận: {g.receiver?.name} ({g.receiver?.title}) · {g.receiver?.phone}</div>
        </Callout>
      )}

      <Card title="Số liệu xuất – giao theo ngăn" tight>
        <div className="tw">
          <table className="t">
            <thead><tr><th>Ngăn</th><th>Mặt hàng</th><th className="num">Xuất: lít · °C</th><th className="num">VCF</th><th className="num">L15 xuất</th><th className="num">Giao: lít · °C</th><th className="num">VCF</th><th className="num">L15 giao</th><th>Đo bằng</th><th className="num">Chênh</th></tr></thead>
            <tbody>
              {compRows.map(({ x, dr }) => (
                <tr key={x.no}>
                  <td>{x.no}</td><td><ProductTag id={x.productId} /></td>
                  <td className="num">{x.liters.toLocaleString('vi-VN')} · {x.tempC.toLocaleString('vi-VN')}</td><td className="num">{num4(x.vcf)}</td><td className="num strong">{x.l15.toLocaleString('vi-VN')}</td>
                  <td className="num">{dr ? `${dr.liters.toLocaleString('vi-VN')} · ${dr.tempC.toLocaleString('vi-VN')}` : '—'}</td><td className="num">{dr ? num4(dr.vcf) : '—'}</td><td className="num strong">{dr?.l15.toLocaleString('vi-VN') ?? '—'}</td>
                  <td className="small">{dr ? `${dr.method} · ${dr.customerTank}` : '—'}</td>
                  <td className={`num ${dr && x.l15 - dr.l15 > 0 ? 'danger-text' : ''}`}>{dr ? (x.l15 - dr.l15).toLocaleString('vi-VN') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid c2">
        <Card title="Niêm chì" tight>
          <table className="t">
            <thead><tr><th>Ngăn</th><th>Lúc xuất</th><th>Lúc giao</th><th>Tình trạng</th></tr></thead>
            <tbody>
              {(g.seals ?? []).map(sl => {
                const ok = sl.intact && sl.actual === sl.expected;
                return <tr key={sl.no}><td>{sl.no}</td><td className="mono xs">{sl.expected}</td><td className="mono xs">{sl.actual}</td><td><Pill tone={ok ? 'green' : 'red'} size="sm">{ok ? 'Nguyên vẹn, khớp số' : !sl.intact ? 'Không nguyên vẹn' : 'Sai số'}</Pill></td></tr>;
              })}
              {r.valveSeal && <tr><td>Van xả</td><td className="mono xs">{r.valveSeal}</td><td colSpan={2} className="xs muted">—</td></tr>}
              {!(g.seals ?? []).length && <tr><td colSpan={4} className="muted small">Chưa có dữ liệu niêm chì</td></tr>}
            </tbody>
          </table>
        </Card>
        <Card title="Ảnh chứng từ">
          <div className="row gap8 wrap">{(g.photos ?? []).map(p => <PhotoTile key={p} name={p} />)}{!(g.photos ?? []).length && <span className="small muted">Không có ảnh</span>}</div>
        </Card>
      </div>

      {/* ---------- Hành động ---------- */}
      {isComplaint && l.status === 'Mở' && (can('claim.handle') ? <ResolveComplaint l={l} claimed={g.complaint?.claimedL15} /> : <Callout kind="info">NV kinh doanh hoặc Điều độ chốt số với khách (E05).</Callout>)}
      {!isComplaint && l.status === 'Mở' && (can('loss.handle') ? <ConcludeLoss l={l} /> : <Callout kind="info">Trưởng kho / Giám đốc xác định nguyên nhân biên bản (GN-R2).</Callout>)}
      {!isComplaint && l.status === 'Đã xác định lỗi' && (
        <Card title="Duyệt & đóng biên bản" icon={<Gavel size={16} />}>
          <dl className="kv">
            <dt>Nguyên nhân</dt><dd><b>{l.cause}</b>{l.faultUserId && ` – ${userName(state, l.faultUserId)}`}</dd>
            <dt>Kết luận</dt><dd>{l.conclusion}</dd>
            <dt>Bút toán sẽ ghi</dt><dd>Nợ <b>{l.cause === 'Lỗi cá nhân' ? `1388 (${userName(state, l.faultUserId)})` : '632'}</b> / Có <b>157</b> · {overL15.toLocaleString('vi-VN')} L15 × {avg.toLocaleString('vi-VN')} = <b>{vnd(overL15 * avg)}</b></dd>
          </dl>
          {l.cause === 'Lỗi cá nhân' && <div className="xs muted mt8">Lỗi cá nhân chuyển khấu trừ lương theo BR-NS-43.</div>}
          <div className="row mt12">
            <Button variant="primary" icon={<CheckCircle2 size={15} />} disabled={!can('loss.handle')} onClick={() => run(s => closeLoss(s, actor, l.id), `Đã đóng ${l.no} và ghi bút toán`)}>Duyệt & đóng biên bản</Button>
          </div>
        </Card>
      )}
      {l.status === 'Đóng' && (
        <Callout kind="ok" title="Biên bản đã đóng">
          {l.conclusion}{l.agreedL15 !== undefined && <> · số chốt <b>{l.agreedL15.toLocaleString('vi-VN')} L15</b></>}
          {inv && <div className="xs mt4">Hóa đơn: {inv.number ? `số ${inv.number}` : 'nháp'} · <Pill status={inv.status} size="sm" /></div>}
        </Callout>
      )}

      <Card title="Nhật ký">
        <div className="grid c2">
          <div><div className="xs muted strong" style={{ marginBottom: 8 }}>Biên bản</div><HistoryTimeline history={l.history} /></div>
          <div><div className="xs muted strong" style={{ marginBottom: 8 }}>Phiếu giao nhận</div><HistoryTimeline history={g.history} /></div>
        </div>
      </Card>
      <div className="xs muted">Mặt hàng {product(state, pid).name} · giá vốn bình quân {w.code}: {avg.toLocaleString('vi-VN')} đ/L15</div>
    </div>
  );
}

/** E05 – chốt số với khách → PGN Đã xác nhận → HĐ nháp */
function ResolveComplaint({ l, claimed }: { l: LossReport; claimed?: number }) {
  const { run } = useStore();
  const { actor } = useSession();
  const [qty, setQty] = useState(l.deliverL15);
  const [note, setNote] = useState('');
  return (
    <Card title="Chốt số với khách" icon={<MessageSquareWarning size={16} />} actions={<span className="rule">E05</span>}>
      <div className="col gap12">
        <div className="xs muted">Đối chiếu ảnh đồng hồ, GPS, niêm chì với khách. Sau khi chốt, PGN chuyển Đã xác nhận và hệ thống sinh hóa đơn nháp với số đã chốt.</div>
        <div className="row gap8 wrap">
          <Button size="sm" onClick={() => setQty(l.deliverL15)}>Theo đồng hồ xe ({l.deliverL15.toLocaleString('vi-VN')})</Button>
          {claimed !== undefined && <Button size="sm" onClick={() => setQty(claimed)}>Theo khách ({claimed.toLocaleString('vi-VN')})</Button>}
          {claimed !== undefined && <Button size="sm" onClick={() => setQty(Math.round((claimed + l.deliverL15) / 2))}>Chia đôi chênh lệch</Button>}
        </div>
        <div className="grid c2">
          <Field label="Số lượng chốt (L15)" required><NumInput value={qty} onChange={setQty} /></Field>
          <Field label="Kết luận đối chiếu" required><input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="VD: barem bồn khách sai số, thống nhất theo đồng hồ xe" /></Field>
        </div>
        <div className="row"><Button variant="primary" icon={<CheckCircle2 size={15} />} disabled={!note.trim() || qty <= 0}
          onClick={() => run(s => resolveComplaint(s, actor, l.id, qty, note.trim()), `Đã chốt ${qty.toLocaleString('vi-VN')} L15 – PGN đã xác nhận, hóa đơn được tạo`)}>Chốt số & xác nhận PGN</Button></div>
      </div>
    </Card>
  );
}

/** GN-R2 – xác định nguyên nhân hao hụt */
function ConcludeLoss({ l }: { l: LossReport }) {
  const { state, run } = useStore();
  const { actor } = useSession();
  const r = byId(state.releases, l.releaseId)!;
  const t = r.tripId ? byId(state.trips, r.tripId) : undefined;
  const drvUser = t ? byId(state.drivers, t.driverId)?.userId : undefined;
  const [cause, setCause] = useState<'Khách quan' | 'Lỗi cá nhân'>('Khách quan');
  const [fault, setFault] = useState(drvUser ?? '');
  const [note, setNote] = useState('');
  const people = state.users.filter(u => u.role === 'TAIXE' || u.role === 'THUKHO');
  return (
    <Card title="Xác định nguyên nhân" icon={<Gavel size={16} />} actions={<span className="rule">GN-R2</span>}>
      <div className="col gap12">
        <Seg<'Khách quan' | 'Lỗi cá nhân'> options={[{ key: 'Khách quan', label: 'Khách quan' }, { key: 'Lỗi cá nhân', label: 'Lỗi cá nhân' }]} value={cause} onChange={setCause} />
        <div className="grid c2">
          {cause === 'Lỗi cá nhân' && (
            <Field label="Người chịu lỗi" required>
              <select className="select" value={fault} onChange={e => setFault(e.target.value)}>
                <option value="">— Chọn —</option>
                {people.map(u => <option key={u.id} value={u.id}>{u.name} · {u.title}</option>)}
              </select>
            </Field>
          )}
          <Field label="Kết luận" required className={cause === 'Khách quan' ? '' : ''}>
            <input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder={cause === 'Khách quan' ? 'VD: nhiệt độ tăng cao, bay hơi trên đường dài' : 'VD: tài xế xả không hết ngăn 2'} />
          </Field>
        </div>
        <div className="row"><Button variant="primary" disabled={!note.trim() || (cause === 'Lỗi cá nhân' && !fault)}
          onClick={() => run(s => concludeLoss(s, actor, l.id, { cause, faultUserId: cause === 'Lỗi cá nhân' ? fault : undefined, conclusion: note.trim() }), 'Đã ghi nguyên nhân biên bản')}>Lưu kết luận</Button></div>
      </div>
    </Card>
  );
}
