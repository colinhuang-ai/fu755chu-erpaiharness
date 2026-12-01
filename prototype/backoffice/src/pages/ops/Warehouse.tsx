// SCR-08 – Xuất kho (máy tính bảng, thủ kho): quét QR lệnh, nhập số đo theo ngăn, tính L15, niêm chì, ký hai bên
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Droplets, QrCode, ScanLine, ShieldCheck, Truck, UserCheck } from 'lucide-react';
import {
  byId, customer, fmtDateTime, fmtTime, isSameDay, locationOf, nowISO, num4, product, readingFor,
  PARAMS, type ErpState, type ReleaseOrder,
} from '@shared';
import { bo } from '../../api';
import { useStore } from '../../store';
import { useSession } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Empty, Field, NumInput, Pill, Seg } from '../../ui/kit';
import { DocLink, HistoryTimeline, ProductTag } from '../../ui/domain';
import { PhotoTile, SignPad } from './opsUi';
import './ops.css';

const lxkNum = (no: string) => no.slice(-3);

export default function Warehouse() {
  const { state, tick } = useStore();
  void tick;
  const { user, can } = useSession();
  const { id } = useParams();
  const nav = useNavigate();
  const [whId, setWhId] = useState(user.warehouseId ?? 'w1');
  useEffect(() => { if (user.warehouseId) setWhId(user.warehouseId); }, [user.warehouseId]);
  const [scan, setScan] = useState('');
  const [scanErr, setScanErr] = useState('');
  const now = nowISO();

  const mine = state.releases.filter(r => r.warehouseId === whId);
  const pickup = (r: ReleaseOrder) => !!r.customerVehicle;
  const ready = mine.filter(r => r.status === 'Tài xế đã nhận' || (pickup(r) && r.status === 'Mới'));
  const exporting = mine.filter(r => r.status === 'Đang xuất');
  const waiting = mine.filter(r => r.status === 'Đã gán xe' || r.status === 'Tạm giữ – công nợ' || (!pickup(r) && r.status === 'Mới'));
  const done = mine.filter(r => r.exportedAt && isSameDay(r.exportedAt, now)).sort((a, b) => b.exportedAt!.localeCompare(a.exportedAt!));
  const sel = id ? byId(state.releases, id) : undefined;

  const doScan = () => {
    const q = scan.trim().toUpperCase();
    const r = state.releases.find(x => x.no === q || x.no.endsWith(q));
    if (!r) { setScanErr('Không tìm thấy lệnh xuất kho'); return; }
    if (r.warehouseId !== whId) { setScanErr(`${r.no} thuộc ${byId(state.warehouses, r.warehouseId)?.code}, không xuất ở kho này`); return; }
    setScanErr(''); setScan(''); nav(`/warehouse/${r.id}`);
  };

  const group = (title: string, list: ReleaseOrder[], hint?: string) => list.length > 0 && (
    <div className="mt12">
      <div className="ops-sec">{title} ({list.length})</div>
      {hint && <div className="xs muted" style={{ margin: '-2px 2px 6px' }}>{hint}</div>}
      {list.map(r => <QueueItem key={r.id} s={state} r={r} on={r.id === id} onClick={() => nav(`/warehouse/${r.id}`)} />)}
    </div>
  );

  return (
    <div className="content">
      <PageHead scr="SCR-08 · Máy tính bảng" title="Xuất kho" sub={`${byId(state.warehouses, whId)?.name} · ${can('warehouse.export') ? user.name : 'Chế độ xem'}`}
        actions={!user.warehouseId && <Seg options={state.warehouses.map(w => ({ key: w.id, label: w.code }))} value={whId} onChange={setWhId} />} />
      <div className="wh-layout">
        <div>
          <Card>
            <div className="row gap8">
              <div className="search grow">
                <QrCode size={16} />
                <input className="input" list="lxk-list" value={scan} onChange={e => setScan(e.target.value)} onKeyDown={e => e.key === 'Enter' && doScan()} placeholder="Quét QR hoặc nhập số LXK…" />
                <datalist id="lxk-list">{mine.filter(r => !['Đã giao', 'Đã hủy'].includes(r.status)).map(r => <option key={r.id} value={r.no} />)}</datalist>
              </div>
              <Button variant="primary" icon={<ScanLine size={15} />} onClick={doScan}>Quét</Button>
            </div>
            {scanErr && <div className="xs danger-text mt8">{scanErr}</div>}
          </Card>
          {group('Sẵn sàng xuất', ready, 'Tài xế đã nhận lệnh, hoặc khách tự chở nhận tại kho')}
          {group('Đang xuất', exporting)}
          {group('Chờ / tạm giữ', waiting, 'Chưa xuất được: chờ tài xế nhận, chưa gán xe hoặc tạm giữ công nợ')}
          {group('Đã xuất hôm nay', done)}
          {mine.length === 0 && <Empty title="Không có lệnh ở kho này" />}
        </div>
        <div>
          {!sel ? <Card><Empty icon={<QrCode size={32} />} title="Quét QR lệnh để bắt đầu">Chọn một lệnh ở danh sách bên trái hoặc quét mã trên app tài xế.</Empty></Card>
            : <ReleaseDetail key={sel.id} r={sel} />}
        </div>
      </div>
    </div>
  );
}

function QueueItem({ s, r, on, onClick }: { s: ErpState; r: ReleaseOrder; on: boolean; onClick(): void }) {
  const t = r.tripId ? byId(s.trips, r.tripId) : undefined;
  const d = t ? byId(s.drivers, t.driverId) : undefined;
  return (
    <div className={`wh-q${on ? ' on' : ''}`} onClick={onClick}>
      <div className="row between"><b className="mono small">{r.no}</b><Pill status={r.status} size="sm" /></div>
      <div className="small strong mt4">{customer(s, r.customerId).short}</div>
      <div className="xs muted">
        {r.customerVehicle ? <>Khách nhận tại kho · {r.customerVehicle.plate || 'chưa có biển số'}</> : <>{byId(s.vehicles, t?.vehicleId)?.plate ?? 'chưa gán xe'} · {d?.name ?? '—'}</>}
        {' · '}dự kiến {fmtTime(r.plannedOut)}
      </div>
      <div className="row gap8 mt4 wrap">{r.lines.map(l => <ProductTag key={l.id} id={l.productId} qty={l.qty} />)}</div>
      {r.holdReason && r.status === 'Tạm giữ – công nợ' && <div className="xs mt4" style={{ color: 'var(--violet-fg)' }}>{r.holdReason}</div>}
    </div>
  );
}

function ReleaseDetail({ r }: { r: ReleaseOrder }) {
  const { state } = useStore();
  const t = r.tripId ? byId(state.trips, r.tripId) : undefined;
  const d = t ? byId(state.drivers, t.driverId) : undefined;
  const v = t ? byId(state.vehicles, t.vehicleId) : undefined;
  const o = byId(state.orders, r.orderId)!;
  const loc = locationOf(state, r.customerId, r.locationId);
  const g = state.deliveries.find(x => x.releaseId === r.id);
  return (
    <div className="col gap16">
      <Card title={<div><div className="row gap8"><b className="mono">{r.no}</b><Pill status={r.status} /></div><div className="xs muted mt4">Đơn <DocLink to={`/orders/${o.id}`}>{o.no}</DocLink> · {customer(state, r.customerId).name}</div></div>}>
        <dl className="kv">
          <dt>Hình thức</dt><dd>{r.customerVehicle ? 'Khách tự chở – nhận tại kho' : `Giao tận nơi → ${loc?.name}`}</dd>
          {t && <><dt>Chuyến</dt><dd><span className="mono">{t.no}</span> · <b>{v?.plate}</b> · {d?.name} ({d?.code}){t.assistant ? ` · phụ xe ${t.assistant}` : ''}</dd></>}
          <dt>Giờ xuất dự kiến</dt><dd>{fmtDateTime(r.plannedOut)}</dd>
          <dt>Dòng lệnh</dt><dd className="row wrap gap8">{r.lines.map(l => <span key={l.id}><ProductTag id={l.productId} qty={l.qty} />{l.compartments.length > 0 && <span className="xs muted"> → ngăn {l.compartments.map(c => `${c.no} (${c.qty.toLocaleString('vi-VN')})`).join(', ')}</span>}</span>)}</dd>
          {r.exportedAt && <><dt>Đã xuất kho</dt><dd>{fmtDateTime(r.exportedAt)} · chốt giá <b>{r.exportPeriodCode}</b> <span className="rule">GIA-R4</span></dd></>}
          {g && <><dt>Phiếu giao nhận</dt><dd><span className="mono">{g.no}</span> <Pill status={g.status} size="sm" /></dd></>}
        </dl>
      </Card>

      {r.status === 'Tài xế đã nhận' && <VerifyTrip r={r} />}
      {r.customerVehicle && r.status === 'Mới' && <PickupCheck r={r} />}
      {r.status === 'Đang xuất' && <ExportForm r={r} />}
      {r.status === 'Đã gán xe' && <Callout kind="warn" title="Tài xế chưa nhận lệnh">Chờ {d?.name} bấm “Nhận lệnh” trên app tài xế trước khi vào kho.</Callout>}
      {r.status === 'Tạm giữ – công nợ' && <Callout kind="violet" title="Lệnh đang tạm giữ – công nợ (HM-R2)">{r.holdReason}</Callout>}
      {r.status === 'Mới' && !r.customerVehicle && <Callout kind="info">Lệnh chưa được gán xe. Điều độ gán chuyến trên Bảng điều độ.</Callout>}
      {r.readings && <ExportedSummary r={r} />}
      {r.customerVehicle && g?.status === 'Chờ giao' && <SignAtWarehouse r={r} />}

      <Card title="Nhật ký lệnh"><HistoryTimeline history={r.history} /></Card>
    </div>
  );
}

/** Tài xế đến kho: quét QR lệnh trên app tài xế, đối chiếu đúng xe đúng tài xế */
function VerifyTrip({ r }: { r: ReleaseOrder }) {
  const { state, act } = useStore();
  const { can } = useSession();
  const t = byId(state.trips, r.tripId)!;
  const v = byId(state.vehicles, t.vehicleId)!;
  const d = byId(state.drivers, t.driverId)!;
  const [okVeh, setOkVeh] = useState(false);
  const [okDrv, setOkDrv] = useState(false);
  return (
    <Card title="Đối chiếu xe & tài xế" icon={<ShieldCheck size={16} />}>
      <div className="col gap8">
        <label className="check"><input type="checkbox" checked={okVeh} onChange={e => setOkVeh(e.target.checked)} />Biển số thực tế khớp lệnh: <b>{v.plate}</b></label>
        <label className="check"><input type="checkbox" checked={okDrv} onChange={e => setOkDrv(e.target.checked)} />Tài xế khớp lệnh: <b>{d.name}</b> ({d.code}) – đã quét QR trên app</label>
        <div className="row mt8">
          <Button variant="primary" icon={<Droplets size={15} />} disabled={!can('warehouse.export') || !okVeh || !okDrv}
            onClick={() => act(() => bo.post(`/releases/${r.id}/start-export`), `${r.no} chuyển Đang xuất`)}>Bắt đầu xuất</Button>
          <span className="xs muted">Sai xe hoặc sai tài xế thì không xuất, báo điều độ.</span>
        </div>
      </div>
    </Card>
  );
}

/** LX-R10: khách tự chở – kiểm tra phương tiện, giấy tờ người nhận */
function PickupCheck({ r }: { r: ReleaseOrder }) {
  const { act } = useStore();
  const { can } = useSession();
  const [cv, setCv] = useState(r.customerVehicle!);
  const [chk, setChk] = useState<boolean[]>([false, false, false, false, false]);
  const items = ['Biển số xe khớp giấy giới thiệu', 'CCCD tài xế khớp thông tin', 'Giấy phép vận chuyển hàng nguy hiểm còn hạn', 'Xe có bình chữa cháy, tiếp địa, biển cảnh báo', 'Bồn xe sạch, không lẫn mặt hàng khác'];
  const filled = cv.plate && cv.driver && cv.idNo && cv.permit && cv.letter;
  const set = (k: keyof typeof cv) => (e: React.ChangeEvent<HTMLInputElement>) => setCv({ ...cv, [k]: e.target.value });
  return (
    <Card title="Kiểm tra phương tiện của khách" icon={<Truck size={16} />} actions={<span className="rule">LX-R10</span>}>
      <div className="grid c2" style={{ gap: 10 }}>
        <Field label="Biển số xe" required><input className="input" value={cv.plate} onChange={set('plate')} /></Field>
        <Field label="Tên tài xế" required><input className="input" value={cv.driver} onChange={set('driver')} /></Field>
        <Field label="Số CCCD" required><input className="input" value={cv.idNo} onChange={set('idNo')} /></Field>
        <Field label="GP vận chuyển hàng nguy hiểm" required><input className="input" value={cv.permit} onChange={set('permit')} /></Field>
        <Field label="Giấy giới thiệu của khách" required><input className="input" value={cv.letter} onChange={set('letter')} /></Field>
      </div>
      <div className="chk-list mt12">
        {items.map((x, i) => <label key={i} className="check"><input type="checkbox" checked={chk[i]} onChange={e => setChk(c => c.map((y, j) => (j === i ? e.target.checked : y)))} />{x}</label>)}
      </div>
      <div className="row mt12">
        <Button variant="primary" icon={<Droplets size={15} />} disabled={!can('warehouse.export') || !filled || chk.some(x => !x)}
          onClick={() => act(async () => { await bo.patch(`/releases/${r.id}/customer-vehicle`, cv); await bo.post(`/releases/${r.id}/start-export`); }, `${r.no} chuyển Đang xuất`)}>Lưu & bắt đầu xuất</Button>
      </div>
    </Card>
  );
}

interface Row { no: number; productId: string; planned: number; lineId: string; tankId: string; meterStart: number; meterEnd: number; temp: number; density: number; seal: string }

function ExportForm({ r }: { r: ReleaseOrder }) {
  const { state, act } = useStore();
  const { user, can } = useSession();
  const w = byId(state.warehouses, r.warehouseId)!;
  const t = r.tripId ? byId(state.trips, r.tripId) : undefined;
  const d = t ? byId(state.drivers, t.driverId) : undefined;
  const [rows, setRows] = useState<Row[]>(() => {
    const base = r.tripId
      ? r.lines.flatMap(l => l.compartments.map(c => ({ no: c.no, productId: l.productId, planned: c.qty, lineId: l.id, tankId: l.tankId ?? '' })))
      : r.lines.map((l, i) => ({ no: i + 1, productId: l.productId, planned: l.qty, lineId: l.id, tankId: l.tankId ?? '' }));
    return base.sort((a, b) => a.no - b.no).map((x, i) => {
      const ms = 120_000 + Number(lxkNum(r.no)) * 37 + i * 9_731;
      return { ...x, meterStart: ms, meterEnd: ms + x.planned, temp: 29, density: product(state, x.productId).density15, seal: '' };
    });
  });
  const [valve, setValve] = useState('');
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [sigKeeper, setSigKeeper] = useState(false);
  const [sigDriver, setSigDriver] = useState(false);
  const upd = (i: number, p: Partial<Row>) => setRows(rs => rs.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const readings = useMemo(() => rows.map(x => readingFor(state, x.productId, x.no, Math.max(0, x.meterEnd - x.meterStart), x.temp, x.density, x.seal, x.meterStart)), [rows, state]);
  const tol = PARAMS.qtyTolerancePct / 100;
  const off = r.lines.map(l => {
    const got = readings.filter(x => x.productId === l.productId).reduce((a, x) => a + x.liters, 0);
    return { l, got, bad: Math.abs(got - l.qty) > l.qty * tol };
  });
  const anyOff = off.some(x => x.bad);
  const sealsOk = rows.every(x => x.seal) && (!r.tripId || !!valve);
  const receiverName = d?.name ?? r.customerVehicle?.driver ?? 'Tài xế';
  const ready = can('warehouse.export') && sealsOk && (!anyOff || reason.trim()) && sigKeeper && sigDriver;

  // Backend tự tính VCF/L15 (LX-R8) nên chỉ gửi số đo; bể đổi thì gửi kèm tankId.
  const submit = () => act(() => bo.post<{ delivery: { no: string } }>(`/releases/${r.id}/finish-export`, {
    readings: readings.map((x, i) => ({
      no: x.no, productId: x.productId, meterStart: x.meterStart, meterEnd: x.meterEnd, liters: x.liters, tempC: x.tempC,
      density15: x.density15, seal: x.seal, tankId: rows[i].tankId || undefined,
    })),
    valveSeal: valve || undefined, reasonIfOff: anyOff ? reason.trim() : undefined,
  }), res => `Đã xuất kho ${r.no} · trừ tồn, ghi bút toán, tạo ${res.delivery.no}`);

  return (
    <Card title="Nhập số liệu thực xuất" icon={<Droplets size={16} />} actions={<span className="rule">LX-R7 · SL-R3</span>}>
      <div className="tw">
        <table className="xin">
          <thead><tr><th>{r.tripId ? 'Ngăn' : 'Dòng'}</th><th>Mặt hàng · bể</th><th>Đồng hồ đầu</th><th>Đồng hồ cuối</th><th className="num">Lít TT</th><th>Nhiệt độ °C</th><th>Tỷ trọng 15</th><th className="num">VCF</th><th className="num">L15</th><th>Niêm chì</th></tr></thead>
          <tbody>
            {rows.map((x, i) => {
              const rd = readings[i];
              return (
                <tr key={i}>
                  <td className="strong">{x.no}<div className="xs muted">lệnh {x.planned.toLocaleString('vi-VN')}</div></td>
                  <td>
                    <ProductTag id={x.productId} />
                    <select className="select sm mt4" style={{ width: 90 }} value={x.tankId} onChange={e => upd(i, { tankId: e.target.value })}>
                      {w.tanks.filter(tk => tk.productId === x.productId).map(tk => <option key={tk.id} value={tk.id}>Bể {tk.code}</option>)}
                    </select>
                  </td>
                  <td><NumInput value={x.meterStart} onChange={v => upd(i, { meterStart: v })} aria-label="Chỉ số đầu" /></td>
                  <td><NumInput value={x.meterEnd} onChange={v => upd(i, { meterEnd: v })} aria-label="Chỉ số cuối" /></td>
                  <td className="calc">{rd.liters.toLocaleString('vi-VN')}</td>
                  <td><NumInput value={x.temp} decimals={1} onChange={v => upd(i, { temp: v })} aria-label="Nhiệt độ" /></td>
                  <td><NumInput value={x.density} decimals={1} onChange={v => upd(i, { density: v })} aria-label="Tỷ trọng 15°C" /></td>
                  <td className="calc">{num4(rd.vcf)}</td>
                  <td className="calc">{rd.l15.toLocaleString('vi-VN')}</td>
                  <td>
                    <div className="row gap4" style={{ minWidth: 150 }}>
                      <input className="input sm mono" value={x.seal} onChange={e => upd(i, { seal: e.target.value.toUpperCase() })} placeholder="Số niêm chì" />
                      <Button size="sm" icon={<ScanLine size={13} />} onClick={() => upd(i, { seal: `NC${lxkNum(r.no)}${x.no}${Math.floor(Math.random() * 90 + 10)}` })} aria-label="Quét niêm chì" />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><td colSpan={4} className="strong">Tổng</td><td className="calc">{readings.reduce((a, x) => a + x.liters, 0).toLocaleString('vi-VN')}</td><td colSpan={3} /><td className="calc">{readings.reduce((a, x) => a + x.l15, 0).toLocaleString('vi-VN')}</td><td /></tr></tfoot>
        </table>
      </div>
      <div className="xs muted mt8">L15 = Lít thực tế × VCF; VCF tra theo nhiệt độ và tỷ trọng 15°C (ASTM D1250, bảng 54B). Hệ thống lưu VCF đã dùng.</div>

      <div className="grid c2 mt16">
        {r.tripId && (
          <Field label="Niêm chì van xả" required>
            <div className="row gap4"><input className="input mono" value={valve} onChange={e => setValve(e.target.value.toUpperCase())} /><Button icon={<ScanLine size={14} />} onClick={() => setValve(`NV${lxkNum(r.no)}${Math.floor(Math.random() * 90 + 10)}`)}>Quét</Button></div>
          </Field>
        )}
        <Field label="Ảnh niêm chì / đồng hồ">
          <div className="row gap8 wrap">
            {photos.map(p => <PhotoTile key={p} name={p} />)}
            <PhotoTile onClick={() => setPhotos(ps => [...ps, `anh-${ps.length + 1}.jpg`])} />
          </div>
        </Field>
      </div>

      {anyOff && (
        <div className="mt12">
          <Callout kind="warn" title={`Thực xuất lệch lệnh quá ±${PARAMS.qtyTolerancePct}% – bắt buộc ghi lý do`}>
            <ul>{off.filter(x => x.bad).map(x => <li key={x.l.id}>{product(state, x.l.productId).short}: thực xuất {x.got.toLocaleString('vi-VN')} L, lệnh {x.l.qty.toLocaleString('vi-VN')} L</li>)}</ul>
          </Callout>
          <textarea className="textarea mt8" value={reason} onChange={e => setReason(e.target.value)} placeholder="Lý do lệch (ví dụ: bồn xe đầy sớm, đồng hồ bơm dừng…)" />
        </div>
      )}

      <div className="grid c2 mt16">
        <SignPad label={`Thủ kho: ${user.name}`} signed={sigKeeper} onChange={setSigKeeper} />
        <SignPad label={`${r.tripId ? 'Tài xế' : 'Người nhận của khách'}: ${receiverName} – xác nhận nhận hàng`} signed={sigDriver} onChange={setSigDriver} />
      </div>
      <div className="xs muted mt4">Hai người ký trên thiết bị, không cùng một người.</div>

      <div className="row mt16">
        <Button variant="primary" size="lg" icon={<CheckCircle2 size={16} />} disabled={!ready} onClick={submit}>Chốt xuất kho</Button>
        {!sealsOk && <span className="xs warn-text">Chưa đủ số niêm chì {r.tripId ? 'các ngăn và van xả' : ''}</span>}
      </div>
      <div className="xs muted mt8">Khi chốt: trừ tồn kho, ghi Nợ {r.tripId ? '157' : '632'} / Có 156, chốt giá theo kỳ đang hiệu lực (GIA-R4), tạo phiếu giao nhận gửi sang app tài xế. Lệnh khóa sửa.</div>
    </Card>
  );
}

function ExportedSummary({ r }: { r: ReleaseOrder }) {
  const { state } = useStore();
  return (
    <Card title="Số liệu đã xuất" icon={<CheckCircle2 size={16} className="ok-text" />}>
      <table className="t">
        <thead><tr><th>{r.tripId ? 'Ngăn' : 'Dòng'}</th><th>Mặt hàng</th><th className="num">Đồng hồ</th><th className="num">Lít TT</th><th className="num">°C</th><th className="num">VCF</th><th className="num">L15</th><th>Niêm chì</th></tr></thead>
        <tbody>
          {r.readings!.map(x => (
            <tr key={x.no}><td>{x.no}</td><td><ProductTag id={x.productId} /></td><td className="num xs">{x.meterStart.toLocaleString('vi-VN')} → {x.meterEnd.toLocaleString('vi-VN')}</td><td className="num">{x.liters.toLocaleString('vi-VN')}</td><td className="num">{x.tempC.toLocaleString('vi-VN')}</td><td className="num">{num4(x.vcf)}</td><td className="num strong">{x.l15.toLocaleString('vi-VN')}</td><td className="mono xs">{x.seal}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={3}>Tổng{r.valveSeal ? ` · van xả ${r.valveSeal}` : ''}</td><td className="num">{r.readings!.reduce((a, x) => a + x.liters, 0).toLocaleString('vi-VN')}</td><td colSpan={2} /><td className="num">{r.readings!.reduce((a, x) => a + x.l15, 0).toLocaleString('vi-VN')}</td><td /></tr></tfoot>
      </table>
      <div className="xs muted mt8">Giá chính thức của lệnh này theo kỳ <b>{r.exportPeriodCode}</b> (cơ sở chốt giá: {byId(state.orders, r.orderId)?.pricingBasis.toLowerCase()}).</div>
    </Card>
  );
}

/** GN-R8: khách nhận tại kho – số giao = số thực xuất, người nhận ký tại kho */
function SignAtWarehouse({ r }: { r: ReleaseOrder }) {
  const { state, act } = useStore();
  const { can } = useSession();
  const [name, setName] = useState(r.customerVehicle?.driver ?? '');
  const [title, setTitle] = useState('Tài xế bên mua');
  const [phone, setPhone] = useState('');
  const [signed, setSigned] = useState(false);
  const g = state.deliveries.find(x => x.releaseId === r.id)!;
  // Nhận tại kho: backend lấy số thực xuất làm số giao (GN-R8) nên không gửi readings.
  const submit = () => act(async () => {
    const rd = r.readings ?? [];
    await bo.post(`/warehouse/deliveries/${g.id}/submit`, {
      arrivedAt: nowISO(), gps: { distanceM: 0 },
      seals: rd.map(y => ({ no: y.no, expected: y.seal, actual: y.seal, intact: true, photo: true })),
      receiver: { name, title, phone, signed: true }, opinion: 'Đồng ý', photos: ['pgn-ky-tai-kho.jpg'],
    });
    return g;
  }, x => `${x.no} đã xác nhận · hóa đơn ${customer(state, r.customerId).autoInvoice ? 'đã phát hành tự động' : 'nháp chờ KT bán hàng'}`);
  return (
    <Card title={`Khách ký phiếu giao nhận tại kho · ${g.no}`} icon={<UserCheck size={16} />} actions={<span className="rule">GN-R8</span>}>
      <Callout kind="info">Nhận tại kho: số giao = số thực xuất, không có hao hụt vận chuyển.</Callout>
      <div className="grid c3 mt12" style={{ gap: 10 }}>
        <Field label="Họ tên người nhận" required><input className="input" value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Chức vụ"><input className="input" value={title} onChange={e => setTitle(e.target.value)} /></Field>
        <Field label="SĐT"><input className="input" value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" /></Field>
      </div>
      <div className="mt12"><SignPad label={`Chữ ký người nhận: ${name || '—'}`} signed={signed} onChange={setSigned} /></div>
      <div className="row mt12"><Button variant="primary" icon={<CheckCircle2 size={15} />} disabled={!can('warehouse.export') || !name || !signed} onClick={submit}>Xác nhận giao nhận</Button></div>
    </Card>
  );
}
