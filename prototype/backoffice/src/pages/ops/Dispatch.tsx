// SCR-06 – Bảng điều độ: đơn chờ lên lệnh · lịch xe theo giờ · xếp ngăn & gán chuyến
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, CalendarClock, Container, GripVertical, Lock, OctagonX, Plus, Send, Sparkles, Split, Trash2, Truck, UserRound, X,
} from 'lucide-react';
import {
  at, availableStock, byId, calendarDays, customer, driverIssues, fmtDate, fmtTime,
  isSameDay, locationOf, nowISO, product, releasedQty, releaseSla, suggestCompartments, validateAssignment, vehicleIssues, weekday,
  type ErpState, type Order, type ReleaseOrder, type Trip,
} from '@shared';
import { bo } from '../../api';
import { useStore } from '../../store';
import { useSession } from '../../session';
import { Button, Callout, Field, Modal, NumInput, Pill, ReasonDialog } from '../../ui/kit';
import { DocLink, ProductTag, SlaBadge } from '../../ui/domain';
import { hourOf, orderDispatchSla } from './opsUi';
import './ops.css';

type CompMap = Record<string, { no: number; qty: number }[]>;
const H0 = 5, H1 = 20;

function remainingLines(s: ErpState, o: Order) {
  return o.lines.map(l => ({ line: l, remaining: Math.max(0, l.qty - releasedQty(s, o.id, l.productId)) })).filter(x => x.remaining > 0);
}
const sumComp = (c: CompMap, lineId: string) => (c[lineId] ?? []).reduce((a, x) => a + x.qty, 0);

export default function Dispatch() {
  const { state, act, tick } = useStore();
  void tick;
  const { can } = useSession();
  const canAct = can('dispatch');

  const [vehId, setVehId] = useState('v6');
  const [planIds, setPlanIds] = useState<string[]>([]);
  const [comp, setComp] = useState<CompMap>({});
  const [driverId, setDriverId] = useState('');
  const [assistant, setAssistant] = useState('');
  const [attach, setAttach] = useState(false);
  const [mkOrder, setMkOrder] = useState<Order | null>(null);
  const [cancelR, setCancelR] = useState<ReleaseOrder | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const now = nowISO();
  const vehicle = byId(state.vehicles, vehId)!;
  const plannedTrip = state.trips.find(t => t.vehicleId === vehId && t.status === 'Kế hoạch');
  const attachTrip = attach && plannedTrip ? plannedTrip : undefined;
  const effDriverId = attachTrip ? attachTrip.driverId : driverId;

  // ---------- Cột trái ----------
  const pendingOrders = state.orders
    .filter(o => ['Đã duyệt', 'Đang thực hiện'].includes(o.status) && remainingLines(state, o).length > 0)
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  const groups = new Map<string, Order[]>();
  for (const o of pendingOrders) { const k = fmtDate(o.deliveryDate); groups.set(k, [...(groups.get(k) ?? []), o]); }
  const newRels = state.releases.filter(r => r.status === 'Mới');
  const held = state.releases.filter(r => r.status === 'Tạm giữ – công nợ');
  const waiting = state.releases.filter(r => r.status === 'Đã gán xe');

  // ---------- Kế hoạch đang soạn ----------
  const planRels = planIds.map(id => byId(state.releases, id)).filter((r): r is ReleaseOrder => !!r && r.status === 'Mới');
  const addToPlan = (r: ReleaseOrder) => setPlanIds(p => (p.includes(r.id) ? p : [...p, r.id]));
  const removeFromPlan = (r: ReleaseOrder) => {
    setPlanIds(p => p.filter(x => x !== r.id));
    setComp(c => { const n = { ...c }; r.lines.forEach(l => delete n[l.id]); return n; });
  };
  const dropLine = (no: number, rid: string, lid: string) => {
    const r = byId(state.releases, rid);
    const l = r?.lines.find(x => x.id === lid);
    if (!r || !l || r.status !== 'Mới') return;
    addToPlan(r);
    setComp(c => {
      const others = (c[lid] ?? []).filter(x => x.no !== no);
      const q = l.qty - others.reduce((a, x) => a + x.qty, 0);
      if (q <= 0) return c;
      return { ...c, [lid]: [...others, { no, qty: q }].sort((a, b) => a.no - b.no) };
    });
  };
  const setItemQty = (lid: string, no: number, qty: number) => setComp(c => ({ ...c, [lid]: (c[lid] ?? []).map(x => (x.no === no ? { ...x, qty } : x)) }));
  const removeItem = (lid: string, no: number) => setComp(c => ({ ...c, [lid]: (c[lid] ?? []).filter(x => x.no !== no) }));
  const suggest = () => {
    const used = new Set<number>();
    if (attachTrip) for (const rid of attachTrip.releaseIds) byId(state.releases, rid)?.lines.forEach(l => l.compartments.forEach(c => used.add(c.no)));
    const lines = planRels.flatMap(r => r.lines.map(l => ({ key: l.id, productId: l.productId, qty: l.qty })));
    setComp(suggestCompartments(vehicle, lines, used));
  };

  const validation = useMemo(() => {
    if (!planRels.length || !effDriverId) return null;
    try {
      return validateAssignment(state, { releaseIds: planRels.map(r => r.id), vehicleId: vehId, driverId: effDriverId, compartments: comp, tripId: attachTrip?.id });
    } catch { return null; }
  }, [state, planRels, vehId, effDriverId, comp, attachTrip]);

  const doAssign = async () => {
    const d = byId(state.drivers, effDriverId);
    const t = await act(() => bo.post<Trip>('/trips', { releaseIds: planRels.map(r => r.id), vehicleId: vehId, driverId: effDriverId, assistant: assistant || undefined, compartments: comp, tripId: attachTrip?.id }),
      t => `Đã gán ${t.no} · ${vehicle.plate} · ${d?.name}. Tài xế nhận thông báo đẩy.`);
    if (t) { setPlanIds([]); setComp({}); setAttach(false); }
  };

  // ---------- Ô ngăn ----------
  const occupancy = (no: number) => {
    const items: { lid: string; rid: string; productId: string; qty: number; locked: boolean; relNo: string }[] = [];
    if (attachTrip) for (const rid of attachTrip.releaseIds) {
      const r = byId(state.releases, rid);
      r?.lines.forEach(l => l.compartments.filter(c => c.no === no).forEach(c => items.push({ lid: l.id, rid, productId: l.productId, qty: c.qty, locked: true, relNo: r.no })));
    }
    for (const r of planRels) for (const l of r.lines) (comp[l.id] ?? []).filter(c => c.no === no).forEach(c => items.push({ lid: l.id, rid: r.id, productId: l.productId, qty: c.qty, locked: false, relNo: r.no }));
    return items;
  };

  return (
    <div className="content flush ops-scroll">
      <div className="ops-board">
        {/* ===== TRÁI ===== */}
        <section className="ops-col">
          <div className="ops-col-h"><h2>Việc chờ điều độ</h2><span className="pill sm gray">SCR-06</span></div>
          <div className="ops-col-b">
            <div className="ops-sec"><CalendarClock size={13} />Đơn chờ lên lệnh</div>
            {pendingOrders.length === 0 && <div className="small muted" style={{ padding: '4px 2px' }}>Không có đơn chờ lên lệnh.</div>}
            {[...groups].map(([day, os]) => (
              <div key={day}>
                <div className="xs muted strong" style={{ margin: '8px 2px 4px' }}>Giao {weekday(os[0].deliveryDate)} {day}{isSameDay(os[0].deliveryDate, now) ? ' · hôm nay' : ''}</div>
                {os.map(o => <OrderCard key={o.id} s={state} o={o} canAct={canAct} onMake={() => setMkOrder(o)} />)}
              </div>
            ))}

            <div className="ops-sec"><Container size={13} />LXK chưa gán xe ({newRels.length})</div>
            {newRels.length === 0 && <div className="small muted" style={{ padding: '4px 2px' }}>Không có lệnh mới.</div>}
            {newRels.map(r => (
              <ReleaseCard key={r.id} s={state} r={r} inPlan={planIds.includes(r.id)} comp={comp} canAct={canAct}
                onAdd={() => addToPlan(r)} onRemove={() => removeFromPlan(r)} onCancel={() => setCancelR(r)} />
            ))}

            {held.length > 0 && <div className="ops-sec"><Lock size={13} />Tạm giữ – công nợ ({held.length})</div>}
            {held.map(r => (
              <div key={r.id} className="ops-card hold">
                <div className="row between"><DocLink to={`/orders/${r.orderId}`}>{r.no}</DocLink><Pill status={r.status} size="sm" /></div>
                <div className="small strong mt4">{customer(state, r.customerId).short}</div>
                <div className="xs mt4">{r.holdReason}</div>
                <div className="xs muted mt4">Không gán xe được cho tới khi được duyệt hoặc tiền về <span className="rule">HM-R2 · HM-R5</span></div>
                {canAct && <div className="row mt8"><Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => setCancelR(r)}>Hủy lệnh</Button></div>}
              </div>
            ))}

            {waiting.length > 0 && <div className="ops-sec"><UserRound size={13} />Đã gán – chờ tài xế nhận</div>}
            {waiting.map(r => {
              const t = r.tripId ? byId(state.trips, r.tripId) : undefined;
              const d = t ? byId(state.drivers, t.driverId) : undefined;
              return (
                <div key={r.id} className="ops-card">
                  <div className="row between"><span className="mono strong small">{r.no}</span><SlaBadge sla={releaseSla(state, r)} /></div>
                  <div className="xs muted mt4">{t?.no} · {byId(state.vehicles, t?.vehicleId)?.plate} · {d?.name} · {d?.phone}</div>
                  {canAct && <div className="row mt8"><Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => setCancelR(r)}>Hủy lệnh</Button></div>}
                </div>
              );
            })}
          </div>
        </section>

        {/* ===== GIỮA ===== */}
        <section className="ops-col" style={{ background: 'var(--surface)' }}>
          <div className="ops-col-h"><h2>Lịch xe hôm nay</h2><span className="xs muted">{H0}:00 – {H1}:00 · bấm để chọn xe</span></div>
          <div className="ops-col-b">
            <VehicleTimeline s={state} selected={vehId} onSelect={id => { setVehId(id); setAttach(false); }} />
            <div className="ops-sec mt16"><UserRound size={13} />Tài xế & chứng chỉ</div>
            <DriverRoster s={state} />
          </div>
        </section>

        {/* ===== PHẢI ===== */}
        <section className="ops-col">
          <div className="ops-col-h"><h2>Xe, ngăn & gán chuyến</h2></div>
          <div className="ops-col-b">
            <div className="veh-chips">
              {state.vehicles.map(v => {
                const bad = vehicleIssues(state, v).some(i => i.level === 'block');
                return <button key={v.id} className={`veh-chip${v.id === vehId ? ' on' : ''}${bad ? ' bad' : ''}`} onClick={() => { setVehId(v.id); setAttach(false); }}>{bad && <OctagonX size={12} className="danger-text" />}{v.plate}</button>;
              })}
            </div>
            <div className="row between mt12">
              <div><div className="strong">{vehicle.plate}</div><div className="xs muted">{vehicle.model} · {vehicle.compartments.length} ngăn · {vehicle.compartments.reduce((a, c) => a + c.capacity, 0).toLocaleString('vi-VN')} L</div></div>
              <Button size="sm" icon={<Sparkles size={13} />} disabled={!planRels.length} onClick={suggest}>Gợi ý xếp ngăn</Button>
            </div>
            {vehicleIssues(state, vehicle).map((i, k) => (
              <div key={k} className={`xs mt4 row gap4 ${i.level === 'block' ? 'danger-text' : 'warn-text'}`}>{i.level === 'block' ? <OctagonX size={12} /> : <AlertTriangle size={12} />}{i.text}</div>
            ))}
            {plannedTrip && (
              <label className="check small mt8">
                <input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)} />
                Ghép vào chuyến kế hoạch {plannedTrip.no} ({fmtTime(plannedTrip.plannedOut)}, {byId(state.drivers, plannedTrip.driverId)?.name})
              </label>
            )}

            <div className="comp-grid mt12">
              {vehicle.compartments.map(c => {
                const items = occupancy(c.no);
                const total = items.reduce((a, x) => a + x.qty, 0);
                const mixed = new Set(items.map(x => x.productId)).size > 1;
                const bad = total > c.capacity || mixed;
                const color = items[0] ? product(state, items[0].productId).color : 'var(--accent)';
                return (
                  <div key={c.no} className={`compartment${bad ? ' over' : ''}${over === c.no ? ' drop' : ''}`}
                    onDragOver={e => { if (canAct) { e.preventDefault(); setOver(c.no); } }}
                    onDragLeave={() => setOver(null)}
                    onDrop={e => { e.preventDefault(); setOver(null); try { const d = JSON.parse(e.dataTransfer.getData('text/plain')); dropLine(c.no, d.rid, d.lid); } catch { /* bỏ qua */ } }}>
                    <div className="comp-h"><span>Ngăn {c.no}</span><span className="grow" /><span className={`xs ${bad ? 'danger-text' : 'muted'}`}>{total.toLocaleString('vi-VN')}/{c.capacity.toLocaleString('vi-VN')} L</span></div>
                    <div className="comp-fill"><span style={{ width: `${Math.min(100, (total / c.capacity) * 100)}%`, background: bad ? 'var(--red-fg)' : color }} /></div>
                    {items.length === 0 && <div className="xs faint">Kéo dòng lệnh vào đây</div>}
                    {items.map((x, k) => (
                      <div key={k} className={`comp-item${x.locked ? ' locked' : ''}`} title={x.relNo}>
                        <ProductTag id={x.productId} />
                        <span className="grow" />
                        {x.locked ? <span className="xs"><Lock size={10} /> {x.qty.toLocaleString('vi-VN')}</span> : (
                          <>
                            <NumInput value={x.qty} onChange={v => setItemQty(x.lid, c.no, v)} aria-label="Số lượng trong ngăn" />
                            <button className="btn ghost icon sm" style={{ width: 22, height: 22 }} onClick={() => removeItem(x.lid, c.no)} aria-label="Bỏ"><X size={12} /></button>
                          </>
                        )}
                      </div>
                    ))}
                    {bad && <div className="xs danger-text mt4">{mixed ? 'Không trộn hai mặt hàng' : 'Vượt dung tích – tách sang ngăn khác'}</div>}
                  </div>
                );
              })}
            </div>

            <div className="ops-sec mt16">Lệnh trong chuyến đang soạn</div>
            {planRels.length === 0 && <div className="xs muted">Kéo dòng LXK từ cột trái vào ngăn, hoặc bấm “Thêm vào chuyến”.</div>}
            {planRels.map(r => (
              <div key={r.id} className="small row between" style={{ padding: '3px 0' }}>
                <span><span className="mono">{r.no}</span> · {customer(state, r.customerId).short}</span>
                <span className="row gap4">
                  {r.lines.map(l => { const a = sumComp(comp, l.id); return <span key={l.id} className={`xs ${a === l.qty ? 'ok-text' : 'warn-text'}`}>{product(state, l.productId).short} {a.toLocaleString('vi-VN')}/{l.qty.toLocaleString('vi-VN')}</span>; })}
                  <button className="btn ghost icon sm" style={{ width: 22, height: 22 }} onClick={() => removeFromPlan(r)} aria-label="Bỏ khỏi chuyến"><X size={12} /></button>
                </span>
              </div>
            ))}

            <div className="grid c2 mt12" style={{ gap: 8 }}>
              <Field label="Tài xế" required>
                <select className="select" value={effDriverId} disabled={!!attachTrip} onChange={e => setDriverId(e.target.value)}>
                  <option value="">— Chọn tài xế —</option>
                  {state.drivers.map(d => {
                    const iss = driverIssues(state, d);
                    const b = iss.find(i => i.level === 'block');
                    return <option key={d.id} value={d.id}>{d.code} {d.name}{b ? ` ⛔ ${b.text}` : iss.length ? ' ⚠' : ''}</option>;
                  })}
                </select>
              </Field>
              <Field label="Phụ xe"><input className="input" value={assistant} onChange={e => setAssistant(e.target.value)} placeholder="Không bắt buộc" /></Field>
            </div>

            {validation && (
              <div className="col gap8 mt12">
                {validation.blocks.length > 0 && (
                  <Callout kind="danger" title="Không gán được – chặn cứng (LX-R3, LX-R4)">
                    <ul>{validation.blocks.map((b, i) => <li key={i}>{b}{/vượt dung tích/.test(b) ? ' → tách sang ngăn khác hoặc bấm “Gợi ý xếp ngăn”' : ''}</li>)}</ul>
                    <div className="xs mt4">Không có nút bỏ qua. Chọn xe / tài xế khác hoặc xếp lại ngăn.</div>
                  </Callout>
                )}
                {validation.warns.length > 0 && <Callout kind="warn" title="Lưu ý"><ul>{validation.warns.map((b, i) => <li key={i}>{b}</li>)}</ul></Callout>}
                {validation.blocks.length === 0 && <Callout kind="ok">Xe, tài xế và cách xếp ngăn hợp lệ.</Callout>}
              </div>
            )}

            <div className="row mt12">
              <Button variant="primary" icon={<Send size={15} />} disabled={!canAct || !planRels.length || !effDriverId || !validation || validation.blocks.length > 0} onClick={doAssign}>
                {attachTrip ? `Ghép vào ${attachTrip.no}` : 'Gán chuyến & gửi tài xế'}
              </Button>
              {planRels.length > 0 && <Button variant="ghost" onClick={() => { setPlanIds([]); setComp({}); }}>Bỏ soạn</Button>}
            </div>
            {!canAct && <div className="xs muted mt8">Chỉ Điều độ được tạo LXK và gán chuyến (mục 14).</div>}
          </div>
        </section>
      </div>

      {mkOrder && <CreateReleaseDialog order={mkOrder} onClose={() => setMkOrder(null)} onDone={() => setMkOrder(null)} />}
      {cancelR && (
        <ReasonDialog title={`Hủy ${cancelR.no}`} sub="Trả lại tồn đã giữ; báo tài xế và NV kinh doanh (LX-R9)" danger confirmText="Hủy lệnh"
          options={['Khách dời ngày giao', 'Xe hỏng / thiếu xe', 'Sai kho xuất', 'Khác']}
          onClose={() => setCancelR(null)}
          onSubmit={reason => { act(() => bo.post(`/releases/${cancelR.id}/cancel`, { reason }), `Đã hủy ${cancelR.no}`); removeFromPlan(cancelR); setCancelR(null); }} />
      )}
    </div>
  );
}

function OrderCard({ s, o, canAct, onMake }: { s: ErpState; o: Order; canAct: boolean; onMake(): void }) {
  const c = customer(s, o.customerId);
  const loc = locationOf(s, o.customerId, o.locationId);
  const rem = remainingLines(s, o);
  return (
    <div className="ops-card">
      <div className="row between"><DocLink to={`/orders/${o.id}`}>{o.no}</DocLink><SlaBadge sla={orderDispatchSla(o.deliveryDate)} /></div>
      <div className="small strong mt4">{c.short}</div>
      <div className="xs muted">{o.receiveMode === 'Nhận tại kho' ? 'Khách nhận tại kho' : loc?.name} · {o.deliveryWindow}</div>
      {rem.map(x => (
        <div key={x.line.id} className="line"><ProductTag id={x.line.productId} /><span className="grow" /><span className="xs">còn <b>{x.remaining.toLocaleString('vi-VN')}</b> / {x.line.qty.toLocaleString('vi-VN')} L</span></div>
      ))}
      {o.noteForDispatch && <div className="xs mt4 warn-text">⚑ {o.noteForDispatch}</div>}
      {o.approvalCondition && <div className="xs mt4" style={{ color: 'var(--violet-fg)' }}>Điều kiện duyệt: {o.approvalCondition} <span className="rule">DUY-R4</span></div>}
      {canAct && <div className="row mt8"><Button size="sm" variant="primary" icon={<Plus size={13} />} onClick={onMake}>Lập LXK</Button></div>}
    </div>
  );
}

function ReleaseCard({ s, r, inPlan, comp, canAct, onAdd, onRemove, onCancel }: {
  s: ErpState; r: ReleaseOrder; inPlan: boolean; comp: CompMap; canAct: boolean; onAdd(): void; onRemove(): void; onCancel(): void;
}) {
  const c = customer(s, r.customerId);
  const loc = locationOf(s, r.customerId, r.locationId);
  const pickup = !!r.customerVehicle;
  const w = byId(s.warehouses, r.warehouseId)!;
  return (
    <div className={`ops-card${inPlan ? ' inplan' : ''}`}>
      <div className="row between"><span className="mono strong small">{r.no}</span><SlaBadge sla={releaseSla(s, r)} /></div>
      <div className="small strong mt4">{c.short}</div>
      <div className="xs muted">{w.code} · xuất {fmtTime(r.plannedOut)} {fmtDate(r.plannedOut).slice(0, 5)} → {pickup ? 'khách nhận tại kho' : loc?.name}</div>
      {r.lines.map(l => {
        const a = sumComp(comp, l.id);
        return (
          <div key={l.id} className={`line${a === l.qty ? ' done' : ''}`} draggable={canAct && !pickup}
            onDragStart={e => { e.dataTransfer.setData('text/plain', JSON.stringify({ rid: r.id, lid: l.id })); e.dataTransfer.effectAllowed = 'move'; }}>
            {!pickup && <GripVertical size={12} className="faint" />}
            <ProductTag id={l.productId} /><span className="grow" />
            <span className="xs">{inPlan ? `${a.toLocaleString('vi-VN')}/` : ''}{l.qty.toLocaleString('vi-VN')} L</span>
          </div>
        );
      })}
      {pickup ? (
        <div className="xs mt8 muted row gap4"><Truck size={12} />Khách tự chở – thủ kho xuất trực tiếp, không gán xe <span className="rule">LX-R10</span></div>
      ) : canAct && (
        <div className="row mt8 gap4">
          {inPlan ? <Button size="sm" onClick={onRemove}>Bỏ khỏi chuyến</Button> : <Button size="sm" icon={<Plus size={13} />} onClick={onAdd}>Thêm vào chuyến</Button>}
          <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={onCancel}>Hủy</Button>
        </div>
      )}
    </div>
  );
}

function tripSpan(s: ErpState, t: Trip, now: string) {
  const start = hourOf(t.plannedOut);
  let end: number;
  if (t.status === 'Kết thúc') end = hourOf(t.history[t.history.length - 1]?.at ?? t.plannedOut);
  else if (t.status === 'Đang chạy') end = Math.max(hourOf(now) + 0.5, start + 3);
  else end = start + 3.5 + 0.75 * Math.max(0, t.releaseIds.length - 1);
  void s;
  return { start: Math.max(H0, start), end: Math.min(H1, Math.max(end, start + 0.5)) };
}

function VehicleTimeline({ s, selected, onSelect }: { s: ErpState; selected: string; onSelect(id: string): void }) {
  const now = nowISO();
  const pct = (h: number) => ((h - H0) / (H1 - H0)) * 100;
  const nowH = hourOf(now);
  const todays = s.trips.filter(t => t.status !== 'Đã hủy' && (isSameDay(t.plannedOut, now) || t.status === 'Đang chạy'));
  return (
    <div>
      <table className="vtl">
        <tbody>
          <tr><td /><td><div className="hours">{Array.from({ length: (H1 - H0) / 3 + 1 }, (_, i) => <span key={i}>{String(H0 + i * 3).padStart(2, '0')}h</span>)}</div></td></tr>
          {s.vehicles.map(v => {
            const iss = vehicleIssues(s, v);
            const block = iss.find(i => i.level === 'block');
            const warn = iss.find(i => i.level === 'warn');
            const trips = todays.filter(t => t.vehicleId === v.id);
            return (
              <tr key={v.id} className={`click${v.id === selected ? ' sel' : ''}`} onClick={() => onSelect(v.id)}>
                <td style={{ width: 132 }}>
                  <div className="row gap4 strong nowrap">{v.plate}{block ? <span title={block.text}><OctagonX size={13} className="danger-text" /></span> : warn ? <span title={warn.text}><AlertTriangle size={13} className="warn-text" /></span> : null}</div>
                  <div className="xs muted">{v.compartments.map(c => c.capacity / 1000).join('+')} m³</div>
                </td>
                <td>
                  <div className="track">
                    {nowH >= H0 && nowH <= H1 && <span className="now" style={{ left: `${pct(nowH)}%` }} />}
                    {trips.map(t => {
                      const sp = tripSpan(s, t, now);
                      const cls = t.status === 'Kế hoạch' ? 'plan' : t.status === 'Đang chạy' ? 'run' : 'end';
                      const d = byId(s.drivers, t.driverId);
                      return (
                        <span key={t.id} className={`blk ${cls}`} style={{ left: `${pct(sp.start)}%`, width: `${pct(sp.end) - pct(sp.start)}%` }}
                          title={`${t.no} · ${t.status} · ${d?.name} · xuất ${fmtTime(t.plannedOut)} · ${t.releaseIds.length} LXK`}>
                          {t.no.slice(-5)} · {d?.name.split(' ').pop()}
                        </span>
                      );
                    })}
                  </div>
                  {block && <div className="xs danger-text mt4">{block.text}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="row gap12 xs muted mt8">
        <span className="row gap4"><span className="dot" style={{ background: 'var(--amber-fg)' }} />Kế hoạch</span>
        <span className="row gap4"><span className="dot" style={{ background: 'var(--blue-fg)' }} />Đang chạy</span>
        <span className="row gap4"><span className="dot" style={{ background: 'var(--green-fg)' }} />Kết thúc</span>
        <span className="row gap4"><span className="dot" style={{ background: 'var(--red-fg)' }} />Bây giờ {fmtTime(now)}</span>
      </div>
    </div>
  );
}

function DriverRoster({ s }: { s: ErpState }) {
  return (
    <table className="t" style={{ fontSize: 12.5 }}>
      <thead><tr><th>Tài xế</th><th>Trạng thái</th><th>Chứng chỉ</th></tr></thead>
      <tbody>
        {s.drivers.map(d => {
          const running = s.trips.find(t => t.driverId === d.id && t.status === 'Đang chạy');
          const planned = s.trips.filter(t => t.driverId === d.id && t.status === 'Kế hoạch');
          const iss = driverIssues(s, d).filter(i => !/Đang chạy chuyến/.test(i.text));
          return (
            <tr key={d.id}>
              <td><div className="strong nowrap">{d.name}</div><div className="xs muted">{d.code} · {d.phone}</div></td>
              <td className="small">
                {!d.onShift ? <Pill tone="gray" size="sm">Nghỉ ca</Pill> : running ? <Pill status="Đang chạy" size="sm">{running.no.slice(-5)}</Pill> : <Pill tone="green" size="sm">Rảnh</Pill>}
                {planned.map(t => <div key={t.id} className="xs muted mt4">KH {t.no.slice(-5)} · {fmtTime(t.plannedOut)}</div>)}
              </td>
              <td className="small">
                {iss.length === 0 ? <span className="ok-text xs">Còn hạn đủ</span> : iss.map((i, k) => (
                  <div key={k} className={`xs row gap4 ${i.level === 'block' ? 'danger-text' : 'warn-text'}`}>{i.level === 'block' ? <OctagonX size={11} /> : <AlertTriangle size={11} />}{i.text}</div>
                ))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Lập LXK – chọn kho, giờ xuất, số lượng; tách được sang nhiều kho (BR-BH-13, AC-07) */
function CreateReleaseDialog({ order, onClose, onDone }: { order: Order; onClose(): void; onDone(): void }) {
  const { state, act } = useStore();
  const c = customer(state, order.customerId);
  const loc = locationOf(state, order.customerId, order.locationId);
  const rem = remainingLines(state, order);
  const dayOff = calendarDays(at(0, '00:00'), order.deliveryDate);
  const defTime = (whId: string) => {
    const w = byId(state.warehouses, whId)!;
    const travel = order.receiveMode === 'Nhận tại kho' ? 0 : loc && loc.region === w.region ? 60 : 100;
    const h = hourOf(order.deliveryDate) - travel / 60;
    const hh = Math.max(4, Math.floor(h)), mm = Math.max(0, Math.round((h - Math.floor(h)) * 60 / 5) * 5) % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  };
  const sug = order.suggestedWarehouseId ?? state.warehouses[0].id;
  const [qty, setQty] = useState<Record<string, Record<string, number>>>(() => {
    const q: Record<string, Record<string, number>> = {};
    for (const w of state.warehouses) q[w.id] = Object.fromEntries(rem.map(x => [x.line.id, w.id === sug ? x.remaining : 0]));
    return q;
  });
  const [time, setTime] = useState<Record<string, string>>(() => Object.fromEntries(state.warehouses.map(w => [w.id, defTime(w.id)])));

  const setQ = (wid: string, lid: string, v: number) => setQty(q => ({ ...q, [wid]: { ...q[wid], [lid]: v } }));
  const splitExcess = (wid: string, lid: string, productId: string) => {
    const avail = Math.max(0, availableStock(state, wid, productId));
    const cur = qty[wid][lid];
    if (cur <= avail) return;
    const other = state.warehouses.find(w => w.id !== wid)!;
    setQty(q => ({ ...q, [wid]: { ...q[wid], [lid]: avail }, [other.id]: { ...q[other.id], [lid]: (q[other.id][lid] ?? 0) + cur - avail } }));
  };
  const totals = rem.map(x => ({ ...x, planned: state.warehouses.reduce((a, w) => a + (qty[w.id][x.line.id] ?? 0), 0) }));
  const anyQty = state.warehouses.some(w => rem.some(x => qty[w.id][x.line.id] > 0));

  const submit = async () => {
    // Mỗi kho một lệnh (BR-BH-13): gọi lần lượt; lệnh nào lỗi thì dừng, lệnh đã lập vẫn giữ.
    const made = await act(async () => {
      const out: ReleaseOrder[] = [];
      for (const w of state.warehouses) {
        const lines = rem.map(x => ({ orderLineId: x.line.id, qty: qty[w.id][x.line.id] ?? 0 })).filter(l => l.qty > 0);
        if (lines.length) out.push(await bo.post<ReleaseOrder>(`/orders/${order.id}/releases`, { warehouseId: w.id, plannedOut: at(dayOff, time[w.id]), lines }));
      }
      return out;
    }, out => `Đã lập ${out.map(r => r.no).join(' + ')}${out.some(r => r.status !== 'Mới') ? ' · có lệnh bị tạm giữ công nợ' : ''}`);
    if (made) onDone();
  };

  return (
    <Modal wide title={`Lập lệnh xuất kho · ${order.no}`} sub={`${c.name} · ${order.receiveMode === 'Nhận tại kho' ? 'Khách nhận tại kho' : loc?.name} · giao ${fmtDate(order.deliveryDate)} ${order.deliveryWindow}`}
      onClose={onClose} footer={<><Button onClick={onClose}>Hủy</Button><Button variant="primary" disabled={!anyQty} onClick={submit}>Lập lệnh</Button></>}>
      <div className="col gap12">
        {order.noteForDispatch && <Callout kind="warn">{order.noteForDispatch}</Callout>}
        {order.approvalCondition && <Callout kind="violet" title="Điều kiện duyệt (DUY-R4)">{order.approvalCondition}</Callout>}
        <table className="t">
          <thead>
            <tr><th>Kho xuất</th><th>Giờ xuất dự kiến</th>{rem.map(x => <th key={x.line.id} className="num"><ProductTag id={x.line.productId} /></th>)}</tr>
          </thead>
          <tbody>
            {state.warehouses.map(w => (
              <tr key={w.id}>
                <td><div className="strong">{w.code} · {w.name}</div><div className="xs muted">{w.region === (loc?.region ?? w.region) ? 'Cùng vùng giao' : 'Khác vùng'}{w.id === sug ? ' · kho đề xuất' : ''}</div></td>
                <td><input type="time" className="input sm" style={{ width: 110 }} value={time[w.id]} onChange={e => setTime(t => ({ ...t, [w.id]: e.target.value }))} /></td>
                {rem.map(x => {
                  const avail = availableStock(state, w.id, x.line.productId);
                  const v = qty[w.id][x.line.id] ?? 0;
                  const short = v > avail;
                  return (
                    <td key={x.line.id} className="num" style={{ minWidth: 170 }}>
                      <NumInput value={v} onChange={n => setQ(w.id, x.line.id, n)} className={`sm${short ? ' err' : ''}`} aria-label="Số lượng lệnh" />
                      <div className={`xs mt4 ${short ? 'danger-text' : 'muted'}`}>Khả dụng {avail.toLocaleString('vi-VN')} L15 <span className="rule">LX-R1</span></div>
                      {short && <button className="btn ghost sm mt4" onClick={() => splitExcess(w.id, x.line.id, x.line.productId)}><Split size={12} />Tách phần thiếu sang kho khác</button>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={2}>Tổng lệnh / còn phải lên lệnh</td>
              {totals.map(x => <td key={x.line.id} className={`num ${x.planned > x.remaining * 1.02 ? 'danger-text' : ''}`}>{x.planned.toLocaleString('vi-VN')} / {x.remaining.toLocaleString('vi-VN')}</td>)}
            </tr>
          </tfoot>
        </table>
        <div className="xs muted">Mỗi kho có số lượng sẽ tạo một LXK riêng. Khi phát lệnh, hệ thống kiểm tra lại công nợ (HM-R2); vi phạm thì LXK chuyển Tạm giữ – công nợ.</div>
        <div className="xs muted">Tổng lệnh của một dòng không vượt số lượng đặt × (1 + 2%) <span className="rule">DH-R4</span>. Tồn khả dụng = tồn sổ sách L15 − số đã giữ cho LXK chưa xuất.</div>
        <div className="xs"><Link to={`/orders/${order.id}`}>Xem chi tiết đơn →</Link></div>
      </div>
    </Modal>
  );
}
