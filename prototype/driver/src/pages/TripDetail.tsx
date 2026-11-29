// SCR-09 – Chi tiết chuyến: nhận / từ chối lệnh (LX-R6), QR cho thủ kho, khởi hành, giao từng điểm.
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Navigation, Phone, QrCode, Truck, Warehouse as WIcon, StickyNote, PackageCheck, Hourglass, Timer, CircleCheck } from 'lucide-react';
import {
  acceptTrip, byId, depart, duration, fmtDateTime, fmtTime, minutesBetween, nowISO, product, rejectTrip, toneOf, userName,
  type ReleaseOrder,
} from '@shared';
import { useStore } from '../store';
import { Alert, Cell, FakeQR, Page, Pill, Section, Sheet } from '../ui/ios';
import { TankDiagram } from '../ui/trip';
import { ACTOR, mapsUrl, releasesOf, stageOf, STAGE_TONE, stopName, telUrl } from '../lib';

const REJECT_REASONS = ['Xe hỏng / chưa đạt kiểm tra trước chuyến', 'Không kịp giờ xuất', 'Đang ốm / không đủ sức khỏe', 'Trùng lịch chuyến khác', 'Khác'];
const TONE_VAR: Record<string, string> = { gray: 'var(--gray)', amber: 'var(--orange)', blue: 'var(--blue)', green: 'var(--green)', red: 'var(--red)', violet: 'var(--purple)' };

export default function TripDetail() {
  const { id } = useParams();
  const { state, run, toast } = useStore();
  const nav = useNavigate();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<null | 'accept' | 'depart'>(null);
  const [qrFor, setQrFor] = useState<ReleaseOrder | null>(null);
  const t = byId(state.trips, id);
  if (!t) return <Page title="Chuyến" back={{ label: 'Lệnh', to: '/' }}><div className="empty">Không tìm thấy chuyến</div></Page>;

  const stage = stageOf(state, t);
  const w = byId(state.warehouses, t.warehouseId)!;
  const v = byId(state.vehicles, t.vehicleId)!;
  const rels = releasesOf(state, t);
  const live = rels.filter(r => r.status !== 'Đã hủy');
  const slaLeft = stage === 'Chờ nhận' && t.assignedAt ? 30 - minutesBetween(t.assignedAt, nowISO()) : undefined;
  const reasonText = reason === 'Khác' ? note.trim() : reason + (note.trim() ? ` – ${note.trim()}` : '');

  // nhật ký gộp chuyến + LXK
  const history = [
    ...t.history.map(h => ({ ...h, doc: t.no })),
    ...rels.flatMap(r => r.history.map(h => ({ ...h, doc: r.no }))),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);

  const nextStop = live.find(r => r.status === 'Đang giao');

  let actions: React.ReactNode = null;
  if (stage === 'Chờ nhận') {
    actions = (
      <>
        {slaLeft !== undefined && <div className="action-hint" style={{ color: slaLeft < 0 ? 'var(--red)' : undefined }}>{slaLeft >= 0 ? `Cần xác nhận trong ${duration(slaLeft)}` : `Đã quá hạn nhận lệnh ${duration(-slaLeft)}`}</div>}
        <div className="btn-row">
          <button type="button" className="btn tinted-red" style={{ flex: '0 0 38%' }} onClick={() => setRejecting(true)}>Từ chối</button>
          <button type="button" className="btn primary" onClick={() => setConfirm('accept')}><CircleCheck size={19} />Nhận lệnh</button>
        </div>
      </>
    );
  } else if (stage === 'Đã nhận' || stage === 'Đang xuất') {
    actions = (
      <>
        <div className="action-hint">{stage === 'Đã nhận' ? `Vào ${w.name} trước ${fmtTime(t.plannedOut)}. Thủ kho quét QR lệnh để bắt đầu xuất.` : 'Thủ kho đang bơm hàng. Ký xác nhận nhận hàng trên máy tính bảng của kho.'}</div>
        <button type="button" className="btn tinted" onClick={() => setQrFor(live.find(r => r.status !== 'Đã xuất kho') ?? live[0])}><QrCode size={19} />Chờ thủ kho xuất hàng – đưa mã QR</button>
      </>
    );
  } else if (stage === 'Chờ khởi hành') {
    actions = (
      <>
        <div className="action-hint">Đã xuất kho, niêm chì xong. Bấm khởi hành khi xe rời kho.</div>
        <button type="button" className="btn green" onClick={() => setConfirm('depart')}><Truck size={19} />Khởi hành</button>
      </>
    );
  } else if (stage === 'Đang giao' && nextStop) {
    const g = state.deliveries.find(d => d.releaseId === nextStop.id && d.status === 'Chờ giao');
    const { title } = stopName(state, nextStop);
    actions = g ? (
      <>
        <div className="action-hint">Điểm kế tiếp: <b>{title}</b></div>
        <button type="button" className="btn primary" onClick={() => nav(`/deliver/${g.id}`)}><PackageCheck size={19} />Giao hàng · {nextStop.no.slice(-5)}</button>
      </>
    ) : <div className="action-hint">Đang chờ xử lý phiếu giao nhận của điểm này</div>;
  }

  return (
    <Page title={t.no} compact back={{ label: 'Lệnh', to: '/' }} actions={actions}
      right={<Pill tone={STAGE_TONE[stage]}>{stage}</Pill>}>
      <div style={{ padding: '6px 16px 14px' }}>
        <div className="mono" style={{ fontSize: 28, fontWeight: 700 }}>{t.no}</div>
        <div className="muted" style={{ fontSize: 15, marginTop: 2 }}>{live.length} điểm giao · {v.plate} · {v.model}</div>
      </div>

      {stage === 'Chờ nhận' && slaLeft !== undefined && (
        <div className="callout orange"><Timer size={18} color="var(--orange)" /><div>Điều độ <b>{userName(state, t.history[0]?.by)}</b> gán lệnh lúc {fmtTime(t.assignedAt)}. Nhận lệnh trong 30 phút, quá hạn hệ thống báo điều độ (mục 4.5).</div></div>
      )}
      {stage === 'Đã hủy' && <div className="callout red"><Hourglass size={18} color="var(--red)" /><div>Chuyến đã hủy: {t.history[t.history.length - 1]?.note}</div></div>}

      <Section header="Kho xuất">
        <Cell icon={<WIcon size={17} />} iconBg="var(--indigo)" title={w.name} sub={w.address} />
        <Cell title="Giờ xuất dự kiến" value={fmtDateTime(t.plannedOut)} />
        {t.departedAt && <Cell title="Rời kho lúc" value={fmtTime(t.departedAt)} />}
        <Cell href={mapsUrl(w.address)} title={<span style={{ color: 'var(--blue)' }}>Chỉ đường tới kho</span>} icon={<Navigation size={16} />} iconBg="var(--blue)" />
      </Section>

      <Section header={`Xe ${v.plate} · ngăn bồn`} footer="Mỗi ngăn một mặt hàng, không vượt dung tích kiểm định (LX-R3). Số liệu thực xuất do thủ kho nhập lúc xuất kho.">
        <div style={{ padding: 12 }}><TankDiagram s={state} t={t} /></div>
        {v.compartments.map(c => {
          const r = live.find(x => x.lines.some(l => l.compartments.some(cc => cc.no === c.no)));
          const line = r?.lines.find(l => l.compartments.some(cc => cc.no === c.no));
          const qty = line?.compartments.find(cc => cc.no === c.no)?.qty;
          const rd = r?.readings?.find(x => x.no === c.no);
          const p = line ? product(state, line.productId) : undefined;
          return (
            <Cell key={c.no}
              icon={<b style={{ fontSize: 13 }}>N{c.no}</b>} iconBg={p?.color ?? 'var(--gray)'}
              title={p ? `${p.short} · ${qty?.toLocaleString('vi-VN')} L` : 'Ngăn trống'}
              sub={<>Dung tích {c.capacity.toLocaleString('vi-VN')} L{r && <> · {stopName(state, r).customer.short}</>}{rd && <><br />Thực xuất {rd.liters.toLocaleString('vi-VN')} L · {rd.l15.toLocaleString('vi-VN')} L15 · {rd.tempC.toLocaleString('vi-VN')}°C · chì <span className="mono">{rd.seal}</span></>}</>}
            />
          );
        })}
        {live[0]?.valveSeal && <Cell title="Niêm chì van xả" value={<span className="mono">{live.map(r => r.valveSeal).filter(Boolean).join(', ')}</span>} />}
      </Section>

      {live.map((r, i) => {
        const { customer, loc } = stopName(state, r);
        const o = byId(state.orders, r.orderId)!;
        const g = state.deliveries.find(d => d.releaseId === r.id);
        return (
          <Section key={r.id} header={`Điểm ${i + 1} · ${r.no}`} right={<Pill status={r.status} />}
            footer={g ? <>PGN <span className="mono">{g.no}</span>: <b style={{ color: TONE_VAR[toneOf(g.status)] }}>{g.status}</b>{g.readings && ` · ${(g.readings.reduce((a, x) => a + x.l15, 0)).toLocaleString('vi-VN')} L15`}</> : undefined}>
            <Cell title={loc?.name ?? customer.short} sub={<>{customer.name}<br />{loc?.address}</>} />
            <Cell title="Khung giờ giao" value={`${o.deliveryWindow}`} />
            <Cell title={loc?.receiver ?? '—'} sub="Người nhận tại khách" chevron={false}>
              {loc?.phone && <a className="btn tinted sm" href={telUrl(loc.phone)} aria-label={`Gọi ${loc.receiver}`}><Phone size={16} />Gọi</a>}
            </Cell>
            {loc && <Cell href={mapsUrl(loc.address)} icon={<Navigation size={16} />} iconBg="var(--blue)" title={<span style={{ color: 'var(--blue)' }}>Chỉ đường</span>} sub={loc.address} />}
            {(o.noteForDispatch || loc?.tankNote) && <Cell icon={<StickyNote size={16} />} iconBg="var(--yellow)" title="Ghi chú" sub={[o.noteForDispatch, loc?.tankNote].filter(Boolean).join(' · ')} />}
            <Cell title="Hàng giao" sub={r.lines.map(l => `${product(state, l.productId).short} ${l.qty.toLocaleString('vi-VN')} L (ngăn ${l.compartments.map(c => c.no).join(', ') || '—'})`).join(' · ')} />
            {['Tài xế đã nhận', 'Đang xuất'].includes(r.status) && <Cell icon={<QrCode size={16} />} iconBg="var(--indigo)" title="Mã QR lệnh cho thủ kho" chevron onClick={() => setQrFor(r)} />}
            {g?.status === 'Chờ giao' && r.status === 'Đang giao' && <Cell icon={<PackageCheck size={16} />} iconBg="var(--green)" title={<span style={{ color: 'var(--blue)', fontWeight: 600 }}>Giao hàng điểm này</span>} chevron onClick={() => nav(`/deliver/${g.id}`)} />}
          </Section>
        );
      })}

      <Section header="Nhật ký">
        <ul className="timeline">
          {history.map((h, i) => (
            <li key={i}><i style={{ background: TONE_VAR[toneOf(h.to)] }} />
              <span className="mono" style={{ fontSize: 13 }}>{h.doc.replace('LXK-KHO1-2611-', 'LXK ').replace('LXK-KHO2-2611-', 'LXK ')}</span> · <b>{h.to}</b>
              <small>{fmtDateTime(h.at)} · {userName(state, h.by)}{h.note ? ` · ${h.note}` : ''}</small>
            </li>
          ))}
        </ul>
      </Section>

      {confirm === 'accept' && (
        <Alert title="Nhận lệnh?" message={`${t.no} · xuất ${fmtTime(t.plannedOut)} tại ${w.name}, ${live.length} điểm giao.`} onClose={() => setConfirm(null)}
          actions={[{ label: 'Hủy', style: 'cancel' }, { label: 'Nhận lệnh', onPress: () => run(s => acceptTrip(s, ACTOR, t.id), `Đã nhận ${t.no}. Điều độ đã được báo.`) }]} />
      )}
      {confirm === 'depart' && (
        <Alert title="Khởi hành?" message="Hệ thống gửi Zalo dự kiến giờ đến cho người nhận tại khách và NV kinh doanh." onClose={() => setConfirm(null)}
          actions={[{ label: 'Chưa', style: 'cancel' }, { label: 'Khởi hành', onPress: () => run(s => depart(s, ACTOR, t.id), 'Đã khởi hành – chúc thượng lộ bình an') }]} />
      )}
      {rejecting && (
        <Sheet title="Từ chối lệnh" half onCancel={() => setRejecting(false)} doneLabel="Gửi" doneDisabled={!reasonText}
          onDone={() => { const ok = run(s => { rejectTrip(s, ACTOR, t.id, reasonText); return true; }); if (ok) { setRejecting(false); toast('Đã từ chối lệnh – lệnh quay về điều độ', 'info'); nav('/'); } }}>
          <Section header="Lý do (bắt buộc)" footer="Lệnh quay về điều độ để gán xe hoặc tài xế khác (LX-R6).">
            {REJECT_REASONS.map(o => (
              <Cell key={o} title={o} onClick={() => setReason(o)}><span className={`radio${reason === o ? ' on' : ''}`}>{reason === o && '✓'}</span></Cell>
            ))}
          </Section>
          <Section header={reason === 'Khác' ? 'Mô tả lý do' : 'Ghi chú thêm'}>
            <div className="cell"><textarea className="note" value={note} onChange={e => setNote(e.target.value)} placeholder="Ví dụ: lốp sau bên phải bị xì, đang chờ thay" /></div>
          </Section>
        </Sheet>
      )}
      {qrFor && (
        <Sheet title="Mã lệnh xuất kho" half onCancel={() => setQrFor(null)} onDone={() => setQrFor(null)}>
          <div className="center" style={{ padding: '4px 16px 16px' }}>
            <div className="qr"><FakeQR text={`${qrFor.no}|${t.no}|${v.plate}|TX-0127`} /></div>
            <div className="mono" style={{ fontSize: 20, fontWeight: 700, marginTop: 12 }}>{qrFor.no}</div>
            <div className="muted" style={{ fontSize: 15, marginTop: 4 }}>{v.plate} · Nguyễn Văn Hải · TX-0127</div>
            <div className="callout blue" style={{ margin: '16px 0 0', textAlign: 'left' }}><QrCode size={18} color="var(--blue)" /><div>Thủ kho quét mã để xác nhận <b>đúng xe, đúng tài xế</b> trước khi bơm (mục 7.3). Tăng độ sáng màn hình nếu khó quét.</div></div>
          </div>
        </Sheet>
      )}
    </Page>
  );
}
