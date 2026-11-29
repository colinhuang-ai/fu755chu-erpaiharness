// SCR-09 – Giao hàng & phiếu giao nhận (mục 8, GN-R1..R8, BR-BH-14)
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Camera, CircleAlert, CircleCheck, CloudOff, Gauge, MapPin, Navigation, ScanLine, ShieldAlert, ShieldCheck, X,
} from 'lucide-react';
import {
  byId, fmtTime, lossCalc, nowISO, PARAMS, product, submitDelivery, toL15, vcf,
  type DeliveryInput, type DeliveryReading,
} from '@shared';
import { useStore } from '../store';
import { useNet } from '../net';
import { Alert, Cell, NumField, Page, Section, Segmented, Switch } from '../ui/ios';
import { SignaturePad } from '../ui/SignaturePad';
import { ACTOR, mapsUrl, stopName } from '../lib';

const STEPS = ['Check-in', 'Niêm chì', 'Số liệu giao', 'Khách xác nhận', 'Chữ ký'];
const PHOTO_KINDS = ['Đồng hồ xe sau giao', 'Bồn khách sau giao', 'Phiếu giấy đã ký'];

interface SealState { no: number; expected: string; actual: string; intact: boolean; photo: boolean }
interface ReadingState { no: number; productId: string; liters: number; tempC: number; density15: number; method: DeliveryReading['method']; customerTank: string }

export default function Delivery() {
  const { id } = useParams();
  const { state, run, toast } = useStore();
  const { online } = useNet();
  const nav = useNavigate();
  const g = byId(state.deliveries, id);
  const r = g ? byId(state.releases, g.releaseId) : undefined;
  const info = r ? stopName(state, r) : undefined;
  const exportReadings = r?.readings ?? [];

  const [step, setStep] = useState(0);
  const [arrivedAt, setArrivedAt] = useState<string>();
  const [outside, setOutside] = useState(false);
  const [checking, setChecking] = useState(false);
  const [seals, setSeals] = useState<SealState[]>(() => exportReadings.map(x => ({ no: x.no, expected: x.seal, actual: '', intact: true, photo: false })));
  const [readings, setReadings] = useState<ReadingState[]>(() => exportReadings.map(x => ({
    no: x.no, productId: x.productId, liters: x.liters, tempC: Math.round((x.tempC + 1) * 2) / 2, density15: x.density15, method: 'Đồng hồ xe', customerTank: info?.loc?.tankNote ? 'Bồn chính' : 'Bồn số 1',
  })));
  const [receiver, setReceiver] = useState({ name: info?.loc?.receiver ?? '', title: 'Thủ kho', phone: info?.loc?.phone ?? '' });
  const [opinion, setOpinion] = useState<'Đồng ý' | 'Có khiếu nại'>('Đồng ý');
  const [cType, setCType] = useState<'Số lượng' | 'Chất lượng' | 'Khác'>('Số lượng');
  const [cNote, setCNote] = useState('');
  const [claimed, setClaimed] = useState(0);
  const [photos, setPhotos] = useState<string[]>([]);
  const [signed, setSigned] = useState(false);
  const [alert, setAlert] = useState<null | 'discard' | 'confirm'>(null);

  const computed = useMemo(() => readings.map(x => {
    const p = product(state, x.productId);
    const v = vcf(p, x.tempC, x.density15);
    return { ...x, vcf: v, l15: toL15(x.liters, v) };
  }), [readings, state]);
  const expL15 = exportReadings.reduce((a, x) => a + x.l15, 0);
  const delL15 = computed.reduce((a, x) => a + x.l15, 0);
  const norm = r ? product(state, r.lines[0].productId).lossNormPct : 0.3;
  const loss = lossCalc(expL15, delL15, norm);

  if (!g || !r || !info) return <Page title="Giao hàng" back={{ label: 'Lệnh', to: '/' }}><div className="empty">Không tìm thấy phiếu giao nhận</div></Page>;
  if (g.status !== 'Chờ giao') {
    return (
      <Page title={g.no} compact back={{ label: 'Chuyến', to: `/trips/${r.tripId}` }}>
        <div className="callout green" style={{ marginTop: 12 }}><CircleCheck size={18} color="var(--green)" /><div>Phiếu <b>{g.no}</b> đang ở trạng thái <b>{g.status}</b>.</div></div>
      </Page>
    );
  }

  const distance = outside ? 650 : 42;
  const flagged = distance > PARAMS.gpsRadiusM;
  const sealIssue = seals.some(x => !x.intact || (x.actual && x.actual !== x.expected));
  const photoCount = photos.length;

  const valid = [
    !!arrivedAt,
    seals.every(x => x.actual.trim() && x.photo),
    readings.every(x => x.liters > 0 && x.tempC > -10 && x.tempC < 60 && x.density15 >= 650 && x.density15 <= 1000),
    !!receiver.name.trim() && !!receiver.phone.trim() && photoCount >= 1 && (opinion === 'Đồng ý' || (!!cNote.trim() && (cType !== 'Số lượng' || claimed > 0))),
    signed,
  ];

  const doCheckIn = () => {
    setChecking(true);
    setTimeout(() => { setArrivedAt(nowISO()); setChecking(false); }, 900);
  };
  const setSeal = (no: number, patch: Partial<SealState>) => setSeals(ss => ss.map(x => (x.no === no ? { ...x, ...patch } : x)));
  const setReading = (no: number, patch: Partial<ReadingState>) => setReadings(rs => rs.map(x => (x.no === no ? { ...x, ...patch } : x)));

  const submit = () => {
    const input: DeliveryInput = {
      arrivedAt: arrivedAt!, gps: { distanceM: distance, flagged },
      seals: seals.map(x => ({ ...x, actual: x.actual.trim() })),
      readings: computed.map(x => ({ no: x.no, productId: x.productId, liters: x.liters, tempC: x.tempC, density15: x.density15, vcf: x.vcf, l15: x.l15, method: x.method, customerTank: x.customerTank })),
      receiver: { ...receiver, signed: true }, opinion,
      complaint: opinion === 'Có khiếu nại' ? { type: cType, note: cNote.trim(), claimedL15: cType === 'Số lượng' ? claimed : undefined } : undefined,
      photos: [...photos, ...seals.filter(x => x.photo).map(x => `niem-chi-N${x.no}.jpg`)],
    };
    const res = run(s => submitDelivery(s, ACTOR, g.id, input, !online));
    if (!res) return;
    if (res.status === 'Đã ký – chờ đồng bộ') toast(`${res.no} đã lưu trên máy – sẽ tự đồng bộ khi có mạng`, 'info');
    else if (res.status === 'Khách khiếu nại') toast(`${res.no}: đã ghi nhận khiếu nại số lượng, đã báo NV KD và điều độ. Chưa lập hóa đơn.`, 'warn');
    else toast(`${res.no} đã xác nhận · ${delL15.toLocaleString('vi-VN')} L15. Khách nhận PDF qua Zalo, hóa đơn nháp đã tạo.`, 'success');
    nav(`/trips/${r.tripId}`);
  };

  const last = step === STEPS.length - 1;
  const actions = (
    <div className="btn-row">
      {step > 0 && <button type="button" className="btn plain" style={{ flex: '0 0 34%' }} onClick={() => setStep(step - 1)}>Quay lại</button>}
      {last
        ? <button type="button" className="btn green" disabled={!valid.every(Boolean)} onClick={() => setAlert('confirm')}><CircleCheck size={19} />Xác nhận giao</button>
        : <button type="button" className="btn primary" disabled={!valid[step]} onClick={() => setStep(step + 1)}>Tiếp tục</button>}
    </div>
  );

  return (
    <Page title={g.no} compact back={{ label: 'Chuyến', onClick: () => (arrivedAt ? setAlert('discard') : nav(`/trips/${r.tripId}`)) }} actions={actions}
      right={!online ? <span className="sync-ind offline"><CloudOff size={14} />Ngoại tuyến</span> : undefined}>
      <div style={{ padding: '4px 16px 12px' }}>
        <div style={{ fontSize: 22, fontWeight: 700 }}>{info.title}</div>
        <div className="muted" style={{ fontSize: 14 }}>{info.customer.name}</div>
      </div>
      <div className="steps">{STEPS.map((_, i) => <span key={i} className={i < step ? 'done' : i === step ? 'on' : ''} />)}</div>
      <div className="step-label">Bước {step + 1}/{STEPS.length} · {STEPS[step]}</div>
      {!online && <div className="callout gray" style={{ marginTop: 8 }}><CloudOff size={18} /><div>Đang không có mạng. Vẫn làm bình thường – phiếu lưu trên máy và tự đồng bộ khi có sóng (GN-R1).</div></div>}

      {step === 0 && (
        <>
          <Section header="Vị trí điểm giao" footer={`Check-in trong bán kính ${PARAMS.gpsRadiusM} m của điểm giao. Ngoài bán kính vẫn giao được nhưng phiếu bị gắn cờ cảnh báo.`}>
            <Cell icon={<MapPin size={17} />} iconBg="var(--red)" title={info.loc?.name} sub={info.loc?.address} />
            <Cell href={info.loc ? mapsUrl(info.loc.address) : undefined} icon={<Navigation size={16} />} iconBg="var(--blue)" title={<span style={{ color: 'var(--blue)' }}>Mở chỉ đường</span>} />
            <Cell title="Giả lập GPS ngoài vùng (650 m)"><Switch on={outside} onChange={v => { setOutside(v); setArrivedAt(undefined); }} label="Giả lập ngoài vùng" /></Cell>
          </Section>
          {arrivedAt ? (
            <div className={`callout ${flagged ? 'orange' : 'green'}`}>
              {flagged ? <CircleAlert size={18} color="var(--orange)" /> : <CircleCheck size={18} color="var(--green)" />}
              <div><b>Đã check-in lúc {fmtTime(arrivedAt)}</b> · cách điểm giao {distance} m{flagged ? '. Ngoài bán kính cho phép – phiếu sẽ gắn cờ để điều độ kiểm tra.' : ', trong vùng cho phép.'}</div>
            </div>
          ) : (
            <div style={{ padding: '0 16px 16px' }}>
              <button type="button" className="btn tinted" onClick={doCheckIn} disabled={checking}><MapPin size={19} />{checking ? 'Đang lấy vị trí GPS…' : 'Check-in tại điểm giao'}</button>
            </div>
          )}
        </>
      )}

      {step === 1 && (
        <>
          {seals.map(x => {
            const mismatch = !!x.actual && x.actual.trim() !== x.expected;
            return (
              <Section key={x.no} header={`Ngăn ${x.no} · số chì lúc xuất ${x.expected}`}>
                <Cell title="Số niêm chì">
                  <input className="field-input mono" value={x.actual} placeholder="Nhập hoặc quét" onChange={e => setSeal(x.no, { actual: e.target.value.toUpperCase() })} aria-label={`Số niêm chì ngăn ${x.no}`} />
                  <button type="button" className="btn tinted sm" onClick={() => setSeal(x.no, { actual: x.expected })}><ScanLine size={16} />Quét</button>
                </Cell>
                <Cell title="Tình trạng">
                  <div style={{ width: 210 }}><Segmented inset value={x.intact ? 'ok' : 'bad'} onChange={k => setSeal(x.no, { intact: k === 'ok' })} options={[{ key: 'ok', label: 'Nguyên vẹn' }, { key: 'bad', label: 'Không' }]} /></div>
                </Cell>
                <Cell icon={x.photo ? <CircleCheck size={16} /> : <Camera size={16} />} iconBg={x.photo ? 'var(--green)' : 'var(--gray)'}
                  title={x.photo ? 'Đã chụp ảnh niêm chì' : 'Chụp ảnh niêm chì'} sub={x.photo ? `niem-chi-N${x.no}.jpg` : 'Bắt buộc'} chevron={!x.photo}
                  onClick={() => { setSeal(x.no, { photo: true }); toast(`Đã chụp ảnh niêm chì ngăn ${x.no}`, 'success'); }} />
                {mismatch && <Cell title={<span style={{ color: 'var(--red)', fontSize: 15 }}>Số chì không khớp lúc xuất ({x.expected})</span>} />}
              </Section>
            );
          })}
          {sealIssue && <div className="callout red"><ShieldAlert size={18} color="var(--red)" /><div><b>Niêm chì bất thường.</b> Vẫn tiếp tục giao, hệ thống sẽ tự mở biên bản hao hụt và báo trưởng kho, điều độ, giám đốc dù số lượng khớp (GN-R3).</div></div>}
          {!sealIssue && seals.every(x => x.actual) && <div className="callout green"><ShieldCheck size={18} color="var(--green)" /><div>Niêm chì khớp số lúc xuất kho.</div></div>}
        </>
      )}

      {step === 2 && (
        <>
          {computed.map(x => {
            const p = product(state, x.productId);
            const ex = exportReadings.find(e => e.no === x.no)!;
            return (
              <Section key={x.no} header={<span className="row" style={{ gap: 6 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: p.color, display: 'inline-block' }} />Ngăn {x.no} · {p.short}</span>}
                footer={`Lúc xuất: ${ex.liters.toLocaleString('vi-VN')} L · ${ex.tempC.toLocaleString('vi-VN')}°C · ${ex.l15.toLocaleString('vi-VN')} L15. Số đề xuất lấy từ phiếu xuất – đo lại tại điểm giao.`}>
                <Cell title="Phương pháp đo"><div style={{ width: 220 }}><Segmented inset value={x.method} onChange={k => setReading(x.no, { method: k })} options={[{ key: 'Đồng hồ xe', label: 'Đồng hồ xe' }, { key: 'Barem bồn khách', label: 'Barem bồn' }]} /></div></Cell>
                <Cell title="Lít thực tế"><NumField value={x.liters} onChange={v => setReading(x.no, { liters: v })} suffix="L" ariaLabel="Lít thực tế" /></Cell>
                <Cell title="Nhiệt độ"><NumField value={x.tempC} decimals={1} onChange={v => setReading(x.no, { tempC: v })} suffix="°C" ariaLabel="Nhiệt độ" /></Cell>
                <Cell title="Tỷ trọng 15°C"><NumField value={x.density15} decimals={1} onChange={v => setReading(x.no, { density15: v })} suffix="kg/m³" ariaLabel="Tỷ trọng" /></Cell>
                <Cell title="Bồn nhận của khách"><input className="field-input" value={x.customerTank} onChange={e => setReading(x.no, { customerTank: e.target.value })} aria-label="Bồn nhận" /></Cell>
                <div className="kv-grid">
                  <div>VCF<b>{x.vcf.toLocaleString('vi-VN', { minimumFractionDigits: 4 })}</b></div>
                  <div>L15 giao<b>{x.l15.toLocaleString('vi-VN')}</b></div>
                  <div>Chênh lệch<b style={{ color: ex.l15 - x.l15 > ex.l15 * norm / 100 ? 'var(--orange)' : undefined }}>{(x.l15 - ex.l15).toLocaleString('vi-VN')}</b></div>
                </div>
              </Section>
            );
          })}
          <Section header="Hao hụt vận chuyển" footer="L15 = Lít thực tế × VCF (ASTM D1250 bảng 54B). Hao hụt là việc nội bộ, không chặn hóa đơn (GN-R4).">
            <div className="kv-grid">
              <div>L15 xuất<b>{expL15.toLocaleString('vi-VN')}</b></div>
              <div>L15 giao<b>{delL15.toLocaleString('vi-VN')}</b></div>
              <div>Hao hụt<b style={{ color: loss.over ? 'var(--orange)' : 'var(--green)' }}>{loss.loss.toLocaleString('vi-VN')} ({loss.lossPct.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%)</b></div>
            </div>
          </Section>
          {loss.over && <div className="callout orange"><Gauge size={18} color="var(--orange)" /><div>Vượt định mức {norm.toLocaleString('vi-VN')}% ({loss.normL15.toLocaleString('vi-VN')} L15). Hệ thống sẽ mở biên bản hao hụt và báo trưởng kho, điều độ, giám đốc (GN-R2). Vẫn tiếp tục giao bình thường.</div></div>}
        </>
      )}

      {step === 3 && (
        <>
          <Section header="Người nhận">
            <Cell title="Họ tên"><input className="field-input" value={receiver.name} onChange={e => setReceiver({ ...receiver, name: e.target.value })} aria-label="Họ tên người nhận" /></Cell>
            <Cell title="Chức vụ"><input className="field-input" value={receiver.title} onChange={e => setReceiver({ ...receiver, title: e.target.value })} aria-label="Chức vụ" /></Cell>
            <Cell title="Điện thoại"><input className="field-input" inputMode="tel" value={receiver.phone} onChange={e => setReceiver({ ...receiver, phone: e.target.value })} aria-label="Điện thoại" /></Cell>
          </Section>
          <Section header="Ý kiến khách">
            <div style={{ padding: 12 }}><Segmented inset value={opinion} onChange={setOpinion} options={[{ key: 'Đồng ý', label: 'Đồng ý số lượng' }, { key: 'Có khiếu nại', label: 'Có khiếu nại' }]} /></div>
            {opinion === 'Có khiếu nại' && (
              <>
                <Cell title="Loại"><div style={{ width: 230 }}><Segmented inset value={cType} onChange={setCType} options={[{ key: 'Số lượng', label: 'Số lượng' }, { key: 'Chất lượng', label: 'Chất lượng' }, { key: 'Khác', label: 'Khác' }]} /></div></Cell>
                {cType === 'Số lượng' && <Cell title="Khách ghi nhận"><NumField value={claimed} onChange={setClaimed} suffix="L15" placeholder="0" ariaLabel="Số khách ghi nhận" /></Cell>}
                <div className="cell"><textarea className="note" value={cNote} onChange={e => setCNote(e.target.value)} placeholder="Mô tả khiếu nại (bắt buộc), ví dụ: barem bồn chỉ tăng 5.900 L" /></div>
              </>
            )}
          </Section>
          {opinion === 'Có khiếu nại' && cType === 'Số lượng' && (
            <div className="callout orange"><CircleAlert size={18} color="var(--orange)" /><div>Phiếu sẽ chuyển <b>Khách khiếu nại</b> và chặn hóa đơn cho đến khi NV kinh doanh và điều độ chốt số với khách (GN-R4, E05).</div></div>
          )}
          <Section header={`Ảnh chứng từ (${photoCount})`} footer="Tối thiểu 1 ảnh đồng hồ hoặc bồn sau giao; ảnh phiếu đã ký nếu có bản giấy.">
            <div className="photo-grid">
              {photos.map(ph => (
                <div key={ph} className="photo"><Camera size={20} />{ph.replace(/\s\d\d:\d\d\.jpg$/, '')}<span style={{ opacity: .7 }}>{ph.match(/\d\d:\d\d/)?.[0]}</span>
                  <button type="button" className="x" onClick={() => setPhotos(ps => ps.filter(x => x !== ph))} aria-label="Xóa ảnh"><X size={13} /></button>
                </div>
              ))}
              {PHOTO_KINDS.filter(k => !photos.some(p => p.startsWith(k))).map(k => (
                <button key={k} type="button" className="photo add" onClick={() => setPhotos(ps => [...ps, `${k} ${fmtTime(nowISO())}.jpg`])}><Camera size={22} />{k}</button>
              ))}
            </div>
          </Section>
        </>
      )}

      {step === 4 && (
        <>
          <Section header="Tóm tắt phiếu giao nhận">
            <Cell title="Tổng giao" value={<b className="num" style={{ color: 'var(--label)' }}>{delL15.toLocaleString('vi-VN')} L15</b>} />
            <Cell title="Lít thực tế" value={`${computed.reduce((a, x) => a + x.liters, 0).toLocaleString('vi-VN')} L`} />
            <Cell title="Check-in" value={`${fmtTime(arrivedAt)} · ${distance} m${flagged ? ' ⚑' : ''}`} />
            <Cell title="Niêm chì" value={sealIssue ? 'Bất thường' : 'Nguyên vẹn'} />
            <Cell title="Ý kiến khách" value={opinion === 'Đồng ý' ? 'Đồng ý' : `Khiếu nại ${cType.toLowerCase()}`} />
          </Section>
          <div className="step-label" style={{ paddingTop: 4 }}>Chữ ký {receiver.name}</div>
          <SignaturePad signer={receiver.name || 'Người nhận'} onChange={setSigned} />
          <div className="section-f" style={{ margin: '4px 16px 16px' }}>Ký xác nhận đã nhận đúng số lượng ghi trên phiếu. Lưu giờ thiết bị lúc ký và giờ máy chủ lúc nhận (GN-R1).</div>
        </>
      )}

      {alert === 'discard' && (
        <Alert title="Bỏ phiếu đang nhập?" message="Số liệu đã nhập cho điểm giao này sẽ không được lưu." onClose={() => setAlert(null)}
          actions={[{ label: 'Tiếp tục nhập', style: 'cancel' }, { label: 'Bỏ phiếu', style: 'destructive', onPress: () => nav(`/trips/${r.tripId}`) }]} />
      )}
      {alert === 'confirm' && (
        <Alert title="Xác nhận giao hàng?" onClose={() => setAlert(null)}
          message={<>{info.customer.short} nhận <b>{delL15.toLocaleString('vi-VN')} L15</b>.{!online && <><br />Không có mạng: phiếu lưu trên máy, tự đồng bộ khi có sóng.</>}{opinion === 'Có khiếu nại' && <><br />Phiếu có khiếu nại {cType.toLowerCase()}.</>}</>}
          actions={[{ label: 'Hủy', style: 'cancel' }, { label: 'Xác nhận', onPress: submit }]} />
      )}
    </Page>
  );
}
