// Thẻ chuyến và sơ đồ ngăn bồn.
import { useNavigate } from 'react-router-dom';
import { Clock, Timer, Warehouse as WIcon } from 'lucide-react';
import { byId, duration, fmtTime, minutesBetween, nowISO, product, type ErpState, type Trip } from '@shared';
import { loadSummary, releasesOf, stageOf, STAGE_TONE, stopName, tripDateLabel } from '../lib';
import { Pill } from './ios';

export function TripCard({ s, t, highlight }: { s: ErpState; t: Trip; highlight?: boolean }) {
  const nav = useNavigate();
  const stage = stageOf(s, t);
  const w = byId(s.warehouses, t.warehouseId)!;
  const v = byId(s.vehicles, t.vehicleId)!;
  const rels = releasesOf(s, t).filter(r => r.status !== 'Đã hủy' || t.status === 'Đã hủy');
  const load = loadSummary(s, t);
  const slaLeft = stage === 'Chờ nhận' && t.assignedAt ? 30 - minutesBetween(t.assignedAt, nowISO()) : undefined;
  return (
    <button type="button" className={`card${highlight ? (stage === 'Chờ nhận' ? ' pending' : ' hero') : ''}`} onClick={() => nav(`/trips/${t.id}`)}>
      <div className="card-top">
        <span className="card-title mono">{t.no}</span>
        <span className="grow" />
        <Pill tone={STAGE_TONE[stage]}>{stage}</Pill>
      </div>
      <div className="card-meta" style={{ marginTop: 3 }}>{tripDateLabel(t)} · xuất {fmtTime(t.plannedOut)} · {v.plate}</div>
      <div className="route">
        <span className="rdot" /><div className="rtext"><span className="row" style={{ gap: 5 }}><WIcon size={14} />{w.name}</span></div>
        {rels.map((r, i) => {
          const { title, customer } = stopName(s, r);
          const done = r.status === 'Đã giao';
          return [
            <span key={`d${i}`} className={`rdot ${done ? 'done' : i === rels.length - 1 ? 'end' : ''}${i === rels.length - 1 ? ' last' : ''}`} />,
            <div key={`t${i}`} className="rtext">{title}<small>{customer.short} · {r.status}</small></div>,
          ];
        })}
      </div>
      <div className="chips">
        {load.map(l => { const p = product(s, l.productId); return <span key={l.productId} className="chip"><i style={{ background: p.color }} />{p.short} <b className="num">{l.qty.toLocaleString('vi-VN')} L</b></span>; })}
      </div>
      {slaLeft !== undefined && (
        <div className="row" style={{ marginTop: 10, color: slaLeft < 0 ? 'var(--red)' : 'var(--orange)', fontSize: 14, fontWeight: 600 }}>
          <Timer size={15} />{slaLeft >= 0 ? `Nhận lệnh trong ${duration(slaLeft)} (hạn 30 phút)` : `Quá hạn nhận lệnh ${duration(-slaLeft)} – điều độ đã được báo`}
        </div>
      )}
      {stage === 'Đang giao' && t.departedAt && (
        <div className="row card-meta" style={{ marginTop: 8 }}><Clock size={13} />Rời kho {fmtTime(t.departedAt)} · {rels.filter(r => r.status === 'Đã giao').length}/{rels.length} điểm đã giao</div>
      )}
    </button>
  );
}

/** Sơ đồ bồn xe: mỗi ngăn tô màu theo mặt hàng, chiều cao theo lượng / dung tích */
export function TankDiagram({ s, t }: { s: ErpState; t: Trip }) {
  const v = byId(s.vehicles, t.vehicleId)!;
  const rels = releasesOf(s, t).filter(r => r.status !== 'Đã hủy');
  const total = v.compartments.reduce((a, c) => a + c.capacity, 0);
  return (
    <div className="tank">
      {v.compartments.map(c => {
        const hit = rels.flatMap(r => r.lines.flatMap(l => l.compartments.filter(x => x.no === c.no).map(x => ({ qty: x.qty, productId: l.productId }))))[0];
        const p = hit ? product(s, hit.productId) : undefined;
        return (
          <div key={c.no} className="comp" style={{ flex: c.capacity / total }}>
            {hit && p && <div className="fill" style={{ height: `${Math.min(100, (hit.qty / c.capacity) * 100)}%`, background: p.color, opacity: .35 }} />}
            <span className="no">N{c.no}</span>
            <span className="lbl">{p ? p.short : 'Trống'}</span>
          </div>
        );
      })}
    </div>
  );
}
