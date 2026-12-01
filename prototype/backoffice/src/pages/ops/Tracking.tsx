// SCR-07 – Theo dõi chuyến: bản đồ sơ đồ (SVG), trạng thái LXK từng điểm giao, PGN chờ đồng bộ
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CloudOff, Gauge, Maximize2, MessageSquareWarning, Phone, Truck } from 'lucide-react';
import {
  byId, customer, fmtTime, isSameDay, locationOf, minutesBetween, nowISO, duration, type ErpState, type Trip,
} from '@shared';
import { useStore } from '../../store';
import { Button, Empty, Pill, Seg } from '../../ui/kit';
import './ops.css';

const RATE = 6; // px / phút (≈ 30 km/h theo tỉ lệ sơ đồ)
const W = 1000, H = 680;

interface Pt { x: number; y: number }

function stopsOf(s: ErpState, t: Trip) {
  return t.releaseIds.map(id => byId(s.releases, id)!).filter(Boolean).map(r => {
    const g = s.deliveries.find(d => d.releaseId === r.id);
    const loc = locationOf(s, r.customerId, r.locationId);
    const done = r.status === 'Đã giao' || r.status === 'Đã hủy' || (!!g && g.status !== 'Chờ giao');
    return { r, g, loc, done };
  });
}

/** Vị trí xe tại thời điểm hiện tại: đi thẳng từ vị trí GPS cuối về điểm đến tiếp theo */
function truckPos(s: ErpState, t: Trip) {
  const w = byId(s.warehouses, t.warehouseId)!;
  const stops = stopsOf(s, t);
  const next = t.status === 'Đang chạy' && t.departedAt ? stops.find(x => !x.done && ['Đang giao', 'Đã xuất kho'].includes(x.r.status)) : undefined;
  const target: Pt = next?.loc ?? (t.departedAt ? { x: w.x, y: w.y } : { x: w.x, y: w.y });
  const base: Pt & { at: string } = t.pos ?? { x: w.x, y: w.y, at: t.departedAt ?? t.plannedOut };
  if (t.status !== 'Đang chạy' || !t.departedAt) return { p: { x: w.x, y: w.y }, target, next, eta: undefined as number | undefined, moving: false };
  const dist = Math.hypot(target.x - base.x, target.y - base.y);
  const el = Math.max(0, minutesBetween(base.at, nowISO()));
  const k = dist ? Math.min(1, (el * RATE) / dist) : 1;
  const p = { x: base.x + (target.x - base.x) * k, y: base.y + (target.y - base.y) * k };
  const eta = dist ? Math.max(0, Math.round((dist * (1 - k)) / RATE)) : 0;
  return { p, target, next, eta, moving: k < 1 };
}

export default function Tracking() {
  const { state, tick } = useStore();
  void tick;
  const [sel, setSel] = useState<string | null>(null);
  const [filter, setFilter] = useState<'active' | 'today'>('active');
  const now = nowISO();
  const trips = state.trips
    .filter(t => t.status !== 'Đã hủy' && (t.status === 'Đang chạy' || isSameDay(t.plannedOut, now)))
    .filter(t => filter === 'today' || t.status !== 'Kết thúc')
    .sort((a, b) => (a.status === 'Đang chạy' ? 0 : 1) - (b.status === 'Đang chạy' ? 0 : 1) || a.plannedOut.localeCompare(b.plannedOut));
  const pendingSync = state.deliveries.filter(d => d.status === 'Đã ký – chờ đồng bộ');
  const complaints = state.deliveries.filter(d => d.status === 'Khách khiếu nại');
  const selTrip = sel ? byId(state.trips, sel) : undefined;
  const focus = selTrip ? truckPos(state, selTrip).p : undefined;
  const vb = focus ? `${Math.max(0, Math.min(W - 560, focus.x - 280))} ${Math.max(0, Math.min(H - 380, focus.y - 190))} 560 380` : `0 0 ${W} ${H}`;

  return (
    <div className="content flush">
      <div className="ops-board" style={{ gridTemplateColumns: 'minmax(0,1fr) 400px' }}>
        <section className="ops-col" style={{ borderRight: '1px solid var(--border)' }}>
          <div className="map-wrap">
            <MapSvg s={state} viewBox={vb} selected={sel} onSelect={setSel} />
            <div className="map-tools">
              <span className="pill sm gray" style={{ background: 'var(--surface)' }}>SCR-07 · sơ đồ mô phỏng</span>
              {sel && <Button size="sm" icon={<Maximize2 size={13} />} onClick={() => setSel(null)}>Toàn cảnh</Button>}
            </div>
            <div className="map-legend">
              <span><svg width="14" height="14"><rect x="1" y="1" width="12" height="12" rx="3" fill="var(--accent)" /></svg>Kho</span>
              <span><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="var(--surface)" stroke="var(--blue-dot)" strokeWidth="2.5" /></svg>Điểm giao</span>
              <span><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="var(--green-dot)" /></svg>Đã giao</span>
              <span><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="var(--amber-dot)" /></svg>Khiếu nại</span>
              <span><Truck size={13} />Xe đang chạy</span>
            </div>
          </div>
        </section>
        <section className="ops-col">
          <div className="ops-col-h">
            <h2>Chuyến hôm nay</h2>
            <Seg<'active' | 'today'> options={[{ key: 'active', label: 'Đang hoạt động' }, { key: 'today', label: 'Tất cả' }]} value={filter} onChange={setFilter} />
          </div>
          <div className="ops-col-b">
            {pendingSync.length > 0 && (
              <div className="callout warn" style={{ marginBottom: 8 }}><CloudOff size={16} /><div><b>{pendingSync.length} PGN chờ đồng bộ</b> <span className="rule">E10</span><div className="xs">{pendingSync.map(d => `${d.no} · ${customer(state, d.customerId).short}`).join(' · ')} – tài xế đã cho khách ký khi mất mạng.</div></div></div>
            )}
            {complaints.length > 0 && (
              <div className="callout danger" style={{ marginBottom: 8 }}><MessageSquareWarning size={16} /><div><b>{complaints.length} PGN khách khiếu nại số lượng</b><div className="xs">{complaints.map(d => <Link key={d.id} to={`/claims/${state.lossReports.find(l => l.deliveryId === d.id)?.id ?? ''}`} style={{ marginRight: 8 }}>{d.no}</Link>)}</div></div></div>
            )}
            {trips.length === 0 && <Empty title="Không có chuyến" />}
            {trips.map(t => <TripRow key={t.id} s={state} t={t} on={t.id === sel} onClick={() => setSel(t.id === sel ? null : t.id)} />)}
          </div>
        </section>
      </div>
    </div>
  );
}

function TripRow({ s, t, on, onClick }: { s: ErpState; t: Trip; on: boolean; onClick(): void }) {
  const v = byId(s.vehicles, t.vehicleId)!;
  const d = byId(s.drivers, t.driverId)!;
  const w = byId(s.warehouses, t.warehouseId)!;
  const pos = truckPos(s, t);
  const stops = stopsOf(s, t);
  const returning = t.status === 'Đang chạy' && t.departedAt && !pos.next;
  return (
    <div className={`trk-row${on ? ' on' : ''}`} onClick={onClick}>
      <div className="row between">
        <span className="row gap4"><Truck size={15} /><b className="mono">{t.no}</b></span>
        <Pill status={t.status} size="sm" />
      </div>
      <div className="xs muted mt4">{v.plate} · {d.name} · <a href={`tel:${d.phone.replace(/\s/g, '')}`} onClick={e => e.stopPropagation()}><Phone size={10} /> {d.phone}</a></div>
      <div className="xs muted">{w.code} · xuất {fmtTime(t.plannedOut)}{t.departedAt ? ` · rời kho ${fmtTime(t.departedAt)}` : ''}</div>
      {t.status === 'Đang chạy' && (
        <div className="row gap12 xs mt4">
          <span className="row gap4"><Gauge size={12} />{pos.moving ? `${t.pos?.speed ?? 35} km/h` : 'Đang dừng'}</span>
          {pos.next && pos.eta !== undefined && <span className="strong">ETA {pos.next.loc?.name.split(' – ')[0]}: {pos.eta === 0 ? 'đã đến' : `~${duration(pos.eta)}`}</span>}
          {returning && <span className="muted">Đang về kho</span>}
        </div>
      )}
      {stops.map((x, i) => (
        <div key={x.r.id} className="stop">
          <span className={`n${x.done ? ' done' : x === pos.next ? ' cur' : ''}`}>{i + 1}</span>
          <div className="grow">
            <div className="row between gap4"><span className="strong">{customer(s, x.r.customerId).short}</span><Pill status={x.r.status} size="sm" /></div>
            <div className="xs muted">{x.loc?.name} · <span className="mono">{x.r.no}</span></div>
            {x.g && x.g.status !== 'Chờ giao' && <div className="mt4"><Pill status={x.g.status} size="sm">{x.g.no} · {x.g.status}</Pill>{x.g.gps?.flagged && <span className="xs warn-text"> · ngoài bán kính 300 m</span>}{x.g.clockSkewFlag && <span className="xs warn-text"> · lệch giờ thiết bị</span>}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

function MapSvg({ s, viewBox, selected, onSelect }: { s: ErpState; viewBox: string; selected: string | null; onSelect(id: string): void }) {
  const active = s.trips.filter(t => t.status === 'Đang chạy' || (t.status === 'Kế hoạch' && isSameDay(t.plannedOut, nowISO())));
  const stopState = new Map<string, 'done' | 'claim' | 'todo'>();
  for (const t of active) for (const x of stopsOf(s, t)) if (x.loc) stopState.set(x.loc.id, x.g?.status === 'Khách khiếu nại' ? 'claim' : x.done ? 'done' : 'todo');
  const selTrip = selected ? byId(s.trips, selected) : undefined;
  const route = selTrip ? [byId(s.warehouses, selTrip.warehouseId)!, ...stopsOf(s, selTrip).map(x => x.loc).filter((l): l is NonNullable<typeof l> => !!l)] : [];
  return (
    <svg viewBox={viewBox} preserveAspectRatio="xMidYMid meet" style={{ transition: 'all .4s' }} role="img" aria-label="Sơ đồ vị trí xe">
      <rect x="0" y="0" width={W} height={H} fill="var(--map-land)" />
      {/* sông Sài Gòn – Nhà Bè – Đồng Nai */}
      <path d="M 1000 120 C 900 200 820 260 760 300 C 700 340 690 380 640 420 C 600 450 610 500 560 540 C 520 575 540 620 520 680" fill="none" stroke="var(--map-water)" strokeWidth="26" strokeLinecap="round" />
      <path d="M 760 300 C 800 360 860 420 1000 460" fill="none" stroke="var(--map-water)" strokeWidth="16" />
      <path d="M 640 420 C 700 470 760 520 820 680" fill="none" stroke="var(--map-water)" strokeWidth="14" />
      {/* đường chính */}
      {[
        'M 40 140 L 330 140 L 560 170 L 860 170 L 1000 150', // QL1A – Xa lộ Hà Nội
        'M 300 450 L 300 680',                               // QL50
        'M 170 500 L 455 470 L 620 470 L 760 440',            // Nguyễn Văn Linh
        'M 520 520 L 585 610 L 600 680',                      // Huỳnh Tấn Phát – Hiệp Phước
        'M 450 300 L 640 250 L 820 230 L 860 170',            // Xa lộ Hà Nội
        'M 190 330 L 450 300 L 455 470',                      // Kinh Dương Vương – trung tâm
        'M 330 140 L 450 300 L 520 520',                      // trục trung tâm – Nhà Bè
        'M 40 330 L 190 330',
      ].map((d, i) => (
        <g key={i}><path d={d} fill="none" stroke="var(--map-road-edge)" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" /><path d={d} fill="none" stroke="var(--map-road)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></g>
      ))}
      {[['TP. HỒ CHÍ MINH', 400, 250], ['Thủ Đức', 680, 210], ['Biên Hòa', 880, 120], ['Bình Chánh', 150, 560], ['Nhà Bè', 600, 560], ['Quận 12', 300, 110], ['Bình Tân', 150, 300]].map(([t, x, y]) => (
        <text key={String(t)} x={Number(x)} y={Number(y)} fontSize="13" fill="var(--faint)" fontWeight="600" letterSpacing=".08em">{t}</text>
      ))}
      {/* tuyến của chuyến đang chọn */}
      {route.length > 1 && <polyline points={route.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="3" strokeDasharray="8 6" />}
      {/* điểm giao */}
      {s.customers.flatMap(c => c.locations.map(l => ({ c, l }))).map(({ c, l }) => {
        const st = stopState.get(l.id);
        const fill = st === 'done' ? 'var(--green-dot)' : st === 'claim' ? 'var(--amber-dot)' : 'var(--surface)';
        return (
          <g key={l.id} opacity={st ? 1 : 0.55}>
            <circle cx={l.x} cy={l.y} r={st ? 8 : 6} fill={fill} stroke={st ? 'var(--blue-dot)' : 'var(--faint)'} strokeWidth={st === 'todo' ? 3 : 1.5} />
            <text x={l.x + 11} y={l.y + 4} fontSize="11.5" fill="var(--text)" fontWeight={st ? 600 : 400}>{c.short}</text>
          </g>
        );
      })}
      {/* kho */}
      {s.warehouses.map(w => (
        <g key={w.id}>
          <rect x={w.x - 11} y={w.y - 11} width="22" height="22" rx="5" fill="var(--accent)" />
          <text x={w.x} y={w.y + 4} fontSize="10" fill="var(--on-accent)" textAnchor="middle" fontWeight="700">{w.code.replace('KHO', 'K')}</text>
          <text x={w.x + 15} y={w.y - 8} fontSize="12" fill="var(--text)" fontWeight="700">{w.name}</text>
        </g>
      ))}
      {/* xe */}
      {active.filter(t => t.status === 'Đang chạy').map(t => {
        const { p } = truckPos(s, t);
        const on = t.id === selected;
        const v = byId(s.vehicles, t.vehicleId)!;
        return (
          <g key={t.id} className="truck-g" style={{ transform: `translate(${p.x}px, ${p.y}px)` }} onClick={() => onSelect(t.id)}>
            {on && <circle r="22" fill="var(--accent)" opacity=".18" />}
            <circle r="13" fill={on ? 'var(--accent)' : 'var(--blue-dot)'} stroke="var(--surface)" strokeWidth="2.5" />
            <path d="M -6 -3 h 7 v 6 h -7 z M 1 -1 h 3 l 2 2 v 2 h -5 z" fill={on ? 'var(--on-accent)' : '#fff'} />
            <rect x="-34" y="16" width="68" height="16" rx="4" fill="var(--surface)" stroke="var(--border)" />
            <text y="28" fontSize="10.5" textAnchor="middle" fill="var(--text)" fontWeight="700">{v.plate}</text>
          </g>
        );
      })}
    </svg>
  );
}
