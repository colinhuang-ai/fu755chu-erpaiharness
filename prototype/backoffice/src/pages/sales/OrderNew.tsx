// SCR-03 · Tạo đơn (3 bước – DH-R8): chọn khách (thấy công nợ) → mặt hàng & giao hàng → xác nhận (kiểm tra DH-R1)
import { useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, FileSignature, Lock, Save, Search, Send, Truck, Warehouse as WarehouseIcon } from 'lucide-react';
import {
  addDays, availableStock, byId, checkOrder, customer as getCustomer, discountFor, docAmount, exposure, fmtDate, fmtDateTime,
  nowISO, overdueInvoices, product, vnd, vndShort, weekday,
  type Order, type Region,
} from '@shared';
import { useStore } from '../../store';
import { bo } from '../../api';
import { useSession, useVisibleCustomerIds } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Empty, Field, Meter, Pill } from '../../ui/kit';
import { CreditPanel, ProductTag } from '../../ui/domain';
import { LineEditor, WINDOWS, isoOf, newKey, priced, ymd, type DraftLine } from './_a/common';
import './_a/sales-a.css';

type Step = 1 | 2 | 3;
interface NavState { repeatOrderId?: string; orderId?: string; customerId?: string }

export default function OrderNew() {
  const { state, act } = useStore();
  const { actor, user, can } = useSession();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const ns = ((useLocation().state ?? {}) as NavState);
  const visible = useVisibleCustomerIds();

  const editing = ns.orderId ? byId(state.orders, ns.orderId) : undefined;
  const source = editing ?? (ns.repeatOrderId ? byId(state.orders, ns.repeatOrderId) : undefined);
  const initCust = source?.customerId ?? ns.customerId ?? params.get('customer') ?? '';

  const [step, setStep] = useState<Step>(initCust ? 2 : 1);
  const [customerId, setCustomerId] = useState(initCust);
  const c = customerId ? byId(state.customers, customerId) : undefined;
  const [lines, setLines] = useState<DraftLine[]>(() => source
    ? source.lines.map(l => ({ key: newKey(), productId: l.productId, qty: l.qty, discount: editing ? l.discount : discountFor(getCustomer(state, source.customerId), l.productId).value }))
    : [{ key: newKey(), productId: 'p-do', qty: 6000, discount: c ? discountFor(c, 'p-do').value : 0 }]);
  const [date, setDate] = useState(editing ? ymd(editing.deliveryDate) : ymd(addDays(nowISO(), 1)));
  const [win, setWin] = useState(source?.deliveryWindow ?? '08:00–11:00');
  const [receiveMode, setReceiveMode] = useState<Order['receiveMode']>(source?.receiveMode ?? 'Giao tận nơi');
  const [locationId, setLocationId] = useState(source?.locationId ?? c?.locations[0]?.id ?? '');
  const [warehouseId, setWarehouseId] = useState(source?.suggestedWarehouseId ?? 'w1');
  const [note, setNote] = useState(source?.noteForDispatch ?? '');
  const [receiver, setReceiver] = useState<{ name: string; phone: string } | null>(null);
  const [q, setQ] = useState('');

  const chooseCustomer = (id: string) => {
    const nc = getCustomer(state, id);
    setCustomerId(id);
    setLocationId(nc.locations[0]?.id ?? '');
    setWarehouseId(nc.locations[0]?.region === 'V2' ? 'w2' : 'w1');
    setLines(ls => ls.map(l => ({ ...l, discount: discountFor(nc, l.productId).value })));
    setReceiver(null);
    setStep(2);
  };

  const location = c?.locations.find(l => l.id === locationId);
  const wh = byId(state.warehouses, warehouseId);
  const region: Region = receiveMode === 'Giao tận nơi' ? location?.region ?? 'V1' : wh?.region ?? 'V1';
  const pricedLines = priced(state, lines, region);
  const value = docAmount(pricedLines);
  const startIso = isoOf(date, win.slice(0, 5));
  const dateErr = startIso < nowISO() ? 'Ngày giờ giao không được trước thời điểm hiện tại' : undefined;
  const linesOk = pricedLines.length > 0 && pricedLines.every(l => l.qty > 0);
  const step2Ok = linesOk && !dateErr && (receiveMode === 'Nhận tại kho' || !!locationId);
  const rcv = receiver ?? (location ? { name: location.receiver, phone: location.phone } : { name: '', phone: '' });

  const draft: Order | undefined = useMemo(() => c ? {
    id: editing?.id ?? '__draft__', no: editing?.no ?? '(chưa cấp số)', customerId: c.id, contractId: c.contractId, salesRepId: editing?.salesRepId ?? c.salesRepId,
    createdBy: editing?.createdBy ?? actor.id, date: nowISO(), deliveryDate: startIso, deliveryWindow: win, receiveMode,
    locationId: receiveMode === 'Giao tận nơi' ? locationId : undefined, suggestedWarehouseId: warehouseId,
    paymentTerm: c.prepaid ? 'Trả trước' : `Trả chậm ${c.paymentTermDays} ngày`, pricingBasis: c.pricingBasis, billingBasis: c.billingBasis,
    lines: pricedLines, noteForDispatch: note, status: 'Nháp', history: [],
  } : undefined, [c, editing, actor.id, startIso, win, receiveMode, locationId, warehouseId, pricedLines, note]);
  const check = draft && step === 3 ? checkOrder(state, draft, actor.role) : undefined;

  if (!can('sales.edit')) return <div className="content"><PageHead scr="SCR-03" title="Tạo đơn" /><Empty title="Vai trò hiện tại không được tạo đơn" /></div>;
  if (editing && !['Nháp', 'Bị trả lại'].includes(editing.status)) return <div className="content"><PageHead scr="SCR-03" title={`Sửa ${editing.no}`} /><Empty title="Chỉ sửa được đơn Nháp hoặc Bị trả lại" /></div>;

  const save = async (submit: boolean) => {
    if (!draft || !c) return;
    const receiverNote = receiver && location && (receiver.name !== location.receiver || receiver.phone !== location.phone) ? `Người nhận: ${receiver.name} – ${receiver.phone}` : '';
    // Backend tự suy ra điều khoản thanh toán, cơ sở tính giá / xuất HĐ, hợp đồng và giá từng dòng (GIA-R1).
    const known = new Set(editing?.lines.map(l => l.id));
    const body = {
      salesRepId: draft.salesRepId, deliveryDate: startIso, deliveryWindow: win, receiveMode,
      locationId: draft.locationId, suggestedWarehouseId: warehouseId,
      noteForDispatch: [note, receiverNote].filter(Boolean).join(' · ') || undefined,
      lines: pricedLines.map(l => ({ id: known.has(l.id) ? l.id : undefined, productId: l.productId, qty: l.qty, discount: l.discount })),
    };
    const r = await act(async () => {
      const o = editing
        ? await bo.patch<{ id: string; no: string }>(`/orders/${editing.id}`, { ...body, version: editing.version })
        : await bo.post<{ id: string; no: string }>('/orders', { ...body, customerId: c.id, lines: body.lines.map(({ id: _id, ...l }) => l) });
      const res = submit ? (await bo.post<{ check: { auto: boolean; finalLevel?: string } }>(`/orders/${o.id}/submit`)).check : undefined;
      return { id: o.id, no: o.no, auto: res?.auto, level: res?.finalLevel };
    }, x => !submit ? `Đã lưu nháp ${x.no}` : x.auto ? `${x.no} đã duyệt tự động – đã báo điều độ` : `${x.no} chờ ${x.level === 'GD' ? 'Giám đốc' : 'TP KD'} duyệt`);
    if (r) nav(`/orders/${r.id}`);
  };

  const custs = state.customers.filter(x => visible.has(x.id))
    .filter(x => !q.trim() || `${x.name} ${x.short} ${x.code} ${x.taxCode}`.toLowerCase().includes(q.trim().toLowerCase()));
  const contract = c?.contractId ? byId(state.contracts, c.contractId) : undefined;

  const stepBtn = (n: Step, label: string, enabled: boolean) => (
    <button className={`sa-step${step === n ? ' on' : step > n ? ' done' : ''}`} disabled={!enabled} onClick={() => setStep(n)}>
      <span className="n">{step > n ? <Check size={13} /> : n}</span><span className="lbl ellipsis">{label}</span>
    </button>
  );

  return (
    <div className="content">
      <PageHead scr="SCR-03" crumbs={[{ to: '/sales', label: 'Báo giá & đơn' }]}
        title={editing ? `Sửa đơn ${editing.no}` : ns.repeatOrderId && source ? `Lặp lại ${source.no}` : 'Tạo đơn hàng'}
        sub={editing?.status === 'Bị trả lại' ? <span className="warn-text">Đơn bị trả lại: {[...editing.history].reverse().find(h => h.to === 'Bị trả lại')?.note}</span> : 'Tối đa 3 màn hình: chọn khách → mặt hàng → xác nhận (DH-R8)'} />

      <div className="sa-steps">
        {stepBtn(1, 'Chọn khách', !editing)}
        {stepBtn(2, 'Mặt hàng & giao hàng', !!c)}
        {stepBtn(3, 'Xác nhận', !!c && step2Ok)}
      </div>

      {c && step > 1 && (
        <Card className="mt8" title={<span className="row wrap gap8"><span className="strong">{c.name}</span><span className="tag">{c.type}</span>{c.salesLock && <Pill tone="red" size="sm"><Lock size={11} />Khóa bán</Pill>}{c.prepaid && <Pill tone="blue" size="sm">Trả trước</Pill>}</span>}
          actions={!editing && <Button size="sm" variant="ghost" onClick={() => setStep(1)}>Đổi khách</Button>}>
          <div className="grid c2">
            <CreditPanel customerId={c.id} compact extra={step === 3 ? value : 0} excludeOrderId={editing?.id} />
            {contract ? (
              <div className="col gap4 small">
                <div className="row gap8"><FileSignature size={15} /><b>{contract.code}</b><span className="muted">đến {fmtDate(contract.to)}</span></div>
                <div className="muted">{contract.formula}</div>
                <div className="row between mt4"><span>Thực hiện hợp đồng</span><b>{Math.round(contract.deliveredLiters / contract.committedLiters * 100)}%</b></div>
                <Meter value={contract.deliveredLiters} max={contract.committedLiters} />
                <div className="xs muted">{contract.deliveredLiters.toLocaleString('vi-VN')} / {contract.committedLiters.toLocaleString('vi-VN')} L (DH-R7)</div>
              </div>
            ) : (
              <div className="small muted">Không có hợp đồng nguyên tắc. Chiết khấu theo: <b>{c.discountPolicy.source}</b> (GIA-R2).</div>
            )}
          </div>
        </Card>
      )}

      <div className="mt16">
        {step === 1 && (
          <Card title="Bước 1 · Chọn khách hàng" actions={<div className="search" style={{ width: 260, maxWidth: '50vw' }}><Search size={15} /><input className="input sm" placeholder="Tên, mã, MST…" value={q} onChange={e => setQ(e.target.value)} /></div>}>
            <div className="sa-cust-grid">
              {custs.map(x => {
                const ex = exposure(state, x.id);
                const od = overdueInvoices(state, x.id);
                return (
                  <button key={x.id} className={`sa-cust${x.id === customerId ? ' on' : ''}`} disabled={x.isProspect} onClick={() => chooseCustomer(x.id)}>
                    <div className="row between top"><span className="strong">{x.short}</span><span className="xs muted">{x.code}</span></div>
                    <div className="xs muted">{x.type}{x.contractId ? ' · có HĐ nguyên tắc' : ''}</div>
                    {x.isProspect ? <span className="xs warn-text">Khách tiềm năng – chưa đủ hồ sơ để tạo đơn</span>
                      : x.prepaid ? <span className="small">Trả trước · số dư {vndShort(x.prepaidBalance)}</span>
                        : <>
                          <div className="row between small"><span className="muted">Hạn mức {vndShort(ex.limit)}</span><span className={ex.over > 0 ? 'danger-text strong' : 'ok-text strong'}>{ex.over > 0 ? `vượt ${vndShort(ex.over)}` : `còn ${vndShort(ex.available)}`}</span></div>
                          <Meter value={ex.projected} max={Math.max(ex.limit, ex.projected)} tone={ex.over > 0 ? 'danger' : ex.available < ex.limit * 0.15 ? 'warn' : undefined} />
                        </>}
                    <div className="row wrap gap4">
                      {x.salesLock && <Pill tone="red" size="sm">Khóa bán</Pill>}
                      {od.length > 0 && <Pill tone="red" size="sm">{od.length} HĐ quá hạn</Pill>}
                    </div>
                  </button>
                );
              })}
            </div>
            {!custs.length && <Empty title="Không có khách phù hợp" />}
          </Card>
        )}

        {step === 2 && c && (
          <div className="col gap16">
            <Card title="Bước 2 · Mặt hàng & số lượng">
              <LineEditor lines={lines} onChange={setLines} region={region} warehouseId={warehouseId} customer={c}
                extraInfo={pid => <>Khả dụng {wh?.code}: <b>{availableStock(state, warehouseId, pid).toLocaleString('vi-VN')}</b> L15</>} />
              <div className="small muted mt8">Giá là <b>tạm tính</b>. Cơ sở chốt giá: <b>{c.pricingBasis === 'Xuất kho' ? 'theo thời điểm xuất kho' : 'theo thời điểm duyệt đơn'}</b> (GIA-R4) · tính tiền theo <b>{c.billingBasis}</b> (SL-R2).</div>
            </Card>
            <Card title="Giao hàng">
              <div className="grid c2">
                <Field label="Hình thức nhận hàng" required>
                  <div className="seg">
                    <button className={receiveMode === 'Giao tận nơi' ? 'on' : ''} onClick={() => setReceiveMode('Giao tận nơi')}><Truck size={13} style={{ verticalAlign: -2 }} /> Giao tận nơi</button>
                    <button className={receiveMode === 'Nhận tại kho' ? 'on' : ''} onClick={() => setReceiveMode('Nhận tại kho')}><WarehouseIcon size={13} style={{ verticalAlign: -2 }} /> Khách nhận tại kho</button>
                  </div>
                </Field>
                <div className="grid c2" style={{ gap: 8 }}>
                  <Field label="Ngày giao yêu cầu" required help={dateErr && <span className="danger-text">{dateErr}</span>}>
                    <input type="date" className={`input${dateErr ? ' err' : ''}`} value={date} min={ymd(nowISO())} onChange={e => e.target.value && setDate(e.target.value)} />
                  </Field>
                  <Field label="Khung giờ" required>
                    <select className="select" value={win} onChange={e => setWin(e.target.value)}>{WINDOWS.map(w => <option key={w}>{w}</option>)}</select>
                  </Field>
                </div>
                {receiveMode === 'Giao tận nơi' ? <>
                  <Field label="Địa điểm giao" required help={location ? `${location.address} · vùng giá ${location.region}${location.tankNote ? ' · ' + location.tankNote : ''}` : undefined}>
                    <select className="select" value={locationId} onChange={e => { setLocationId(e.target.value); setReceiver(null); }}>
                      {c.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </Field>
                  <div className="grid c2" style={{ gap: 8 }}>
                    <Field label="Người nhận tại khách" required><input className="input" value={rcv.name} onChange={e => setReceiver({ ...rcv, name: e.target.value })} /></Field>
                    <Field label="SĐT người nhận" required><input className="input" inputMode="tel" value={rcv.phone} onChange={e => setReceiver({ ...rcv, phone: e.target.value })} /></Field>
                  </div>
                </> : <Callout kind="info">Khách tự chở: thủ kho kiểm tra phương tiện, giấy tờ người nhận trước khi xuất (LX-R10). Vùng giá theo kho xuất.</Callout>}
                <Field label="Kho xuất đề xuất" help="Hệ thống gợi ý theo tồn khả dụng; điều độ quyết định ở bước lệnh xuất kho">
                  <div className="col gap4">
                    {state.warehouses.map(w => (
                      <label key={w.id} className="check" style={{ alignItems: 'flex-start' }}>
                        <input type="radio" name="wh" checked={warehouseId === w.id} onChange={() => setWarehouseId(w.id)} />
                        <span><b>{w.code}</b> {w.name}
                          <span className="xs muted" style={{ display: 'block' }}>
                            {pricedLines.map(l => {
                              const av = availableStock(state, w.id, l.productId);
                              return <span key={l.id} className={av < l.qty ? 'danger-text' : ''} style={{ marginRight: 10 }}>{product(state, l.productId).short}: {av.toLocaleString('vi-VN')}</span>;
                            })}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </Field>
                <Field label="Ghi chú cho điều độ" help="Ví dụ: đường cấm tải giờ cao điểm, bồn khách chỉ nhận 8.000 lít">
                  <textarea className="textarea" value={note} onChange={e => setNote(e.target.value)} />
                </Field>
                <Field label="Điều kiện thanh toán · cơ sở chốt giá · tính tiền" help="Mặc định từ hợp đồng / hồ sơ khách; đổi phải TP KD duyệt">
                  <div className="locked small"><Lock size={12} />{c.prepaid ? 'Trả trước' : `Trả chậm ${c.paymentTermDays} ngày`} · chốt giá {c.pricingBasis === 'Xuất kho' ? 'khi xuất kho' : 'khi duyệt'} · {c.billingBasis}</div>
                </Field>
              </div>
            </Card>
          </div>
        )}

        {step === 3 && c && draft && check && (
          <div className="sa-layout">
            <div className="col gap16">
              <Card title={<span className="row gap8"><span className="strong">Bước 3 · Kết quả kiểm tra trước khi gửi</span><span className="rule">DH-R1</span></span>}>
                {check.auto ? (
                  <Callout kind="ok" title="Trong hạn mức, đơn sẽ được duyệt tự động">
                    {c.prepaid ? 'Khách trả trước – không xét hạn mức (HM-R3). Sau khi duyệt, hệ thống gửi đề nghị thanh toán có mã đơn để tự khớp sao kê (DH-R9).' : 'Không vi phạm hạn mức, nợ quá hạn, chiết khấu hay giá vốn. Điều độ được báo ngay để lên lệnh (DH-R2).'}
                  </Callout>
                ) : (
                  <Callout kind="warn" title={`Đơn sẽ chuyển Chờ duyệt · cấp cuối: ${check.finalLevel === 'GD' ? 'Giám đốc' : 'TP kinh doanh'}`}>
                    <div className="small">Một yêu cầu duyệt duy nhất gom mọi lý do (DUY-R1):</div>
                    <ul>{check.violations.map((v, i) => <li key={i}><b>{v.label}</b> – {v.detail} <Pill tone={v.level === 'GD' ? 'red' : 'amber'} size="sm">{v.level === 'GD' ? 'GĐ' : 'TP KD'}</Pill></li>)}</ul>
                    {check.escalatedSelf && <div className="small mt4">Bạn là TP KD tự lập đơn: yêu cầu duyệt chuyển thẳng Giám đốc (DUY-R3).</div>}
                    {check.finalLevel === 'GD' && !check.escalatedSelf && <div className="small mt4">Duyệt tuần tự: TP KD duyệt trước rồi chuyển Giám đốc; Giám đốc được duyệt thẳng (DUY-R2).</div>}
                  </Callout>
                )}
              </Card>
              <Card title="Tóm tắt đơn" tight>
                <div className="tw">
                  <table className="t">
                    <thead><tr><th>Mặt hàng</th><th className="num">Số lượng</th><th className="num">Giá cơ sở</th><th className="num">CK</th><th className="num">Giá tạm tính</th><th className="num">Thành tiền</th></tr></thead>
                    <tbody>{pricedLines.map(l => (
                      <tr key={l.id}><td><ProductTag id={l.productId} /></td><td className="num">{l.qty.toLocaleString('vi-VN')} L</td><td className="num">{l.basePrice.toLocaleString('vi-VN')}</td><td className="num">{l.discount}</td><td className="num strong">{l.price.toLocaleString('vi-VN')}</td><td className="num">{vnd(l.qty * l.price)}</td></tr>
                    ))}</tbody>
                    <tfoot><tr><td colSpan={5}>Tổng tạm tính ({pricedLines[0]?.periodCode})</td><td className="num">{vnd(value)}</td></tr></tfoot>
                  </table>
                </div>
                <div className="card-b">
                  <dl className="kv">
                    <dt>Giao</dt><dd>{weekday(startIso)} {fmtDate(startIso)} · {win} · {receiveMode}</dd>
                    {receiveMode === 'Giao tận nơi' && location && <><dt>Địa điểm</dt><dd>{location.name} – {location.address}<div className="small muted">Người nhận: {rcv.name} · {rcv.phone}</div></dd></>}
                    <dt>Kho đề xuất</dt><dd>{wh?.code} – {wh?.name}</dd>
                    {note && <><dt>Ghi chú điều độ</dt><dd>{note}</dd></>}
                    <dt>Lập lúc</dt><dd>{fmtDateTime(nowISO())} · {user.name}</dd>
                  </dl>
                </div>
              </Card>
            </div>
            <div className="sa-side">
              <Card title="Công nợ sau đơn này (HM-R4)"><CreditPanel customerId={c.id} extra={value} excludeOrderId={editing?.id} /></Card>
            </div>
          </div>
        )}
      </div>

      {step > 1 && (
        <div className="sa-footer">
          <span className="small muted grow">{c?.short} · {pricedLines.reduce((a, l) => a + l.qty, 0).toLocaleString('vi-VN')} L · <b>{vnd(value)}</b></span>
          <Button icon={<ArrowLeft size={15} />} onClick={() => setStep((step - 1) as Step)} disabled={step === 2 && !!editing}>Quay lại</Button>
          <Button icon={<Save size={15} />} disabled={!step2Ok} onClick={() => save(false)}>Lưu nháp</Button>
          {step === 2
            ? <Button variant="primary" disabled={!step2Ok} onClick={() => setStep(3)}>Tiếp: kiểm tra<ArrowRight size={15} /></Button>
            : <Button variant="primary" icon={<Send size={15} />} disabled={!step2Ok} onClick={() => save(true)}>{check?.auto ? 'Gửi – duyệt tự động' : 'Gửi duyệt'}</Button>}
        </div>
      )}
    </div>
  );
}
