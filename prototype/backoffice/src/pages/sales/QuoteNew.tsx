// SCR-02 · Tạo báo giá nhanh: chọn khách → mặt hàng → chiết khấu → kiểm tra duyệt → lưu / gửi duyệt
import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Save, Send, UserPlus } from 'lucide-react';
import {
  addDays, byId, checkQuote, customer as getCustomer, discountFor, fmtDateTime, nowISO, upcomingPeriod,
  type Quote, type Region,
} from '@shared';
import { useStore } from '../../store';
import { bo } from '../../api';
import { useSession, useVisibleCustomerIds } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Empty, Field, Pill } from '../../ui/kit';
import { LineEditor, PAYMENT_TERMS, defaultTerm, dtLocal, fromDtLocal, newKey, priced, ymd, type DraftLine } from './_a/common';
import './_a/sales-a.css';

/** Hiệu lực mặc định: trước giờ hiệu lực kỳ giá kế tiếp (nếu biết), hoặc cuối ngày + 2 ngày (BG-R3) */
function defaultValidUntil(nextFrom?: string) {
  const eod2 = `${ymd(addDays(nowISO(), 2))}T23:59:00+07:00`;
  if (nextFrom && nextFrom < eod2) return nextFrom;
  return eod2;
}

export default function QuoteNew() {
  const { state, act } = useStore();
  const { actor, user, can } = useSession();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { editQuoteId?: string; customerId?: string } };
  const visible = useVisibleCustomerIds();
  const editing = loc.state?.editQuoteId ? byId(state.quotes, loc.state.editQuoteId) : undefined;
  const next = upcomingPeriod(state);

  const [customerId, setCustomerId] = useState(editing?.customerId ?? loc.state?.customerId ?? '');
  const c = customerId ? getCustomer(state, customerId) : undefined;
  const [receiveMode, setReceiveMode] = useState<Quote['receiveMode']>(editing?.receiveMode ?? 'Giao tận nơi');
  const [locationId, setLocationId] = useState(editing?.locationId ?? c?.locations[0]?.id ?? '');
  const [warehouseId, setWarehouseId] = useState(editing?.warehouseId ?? 'w1');
  const [paymentTerm, setPaymentTerm] = useState(editing?.paymentTerm ?? (c ? defaultTerm(c) : 'Trả chậm 15 ngày'));
  const [validUntil, setValidUntil] = useState(editing?.validUntil ?? defaultValidUntil(next?.effectiveFrom));
  const [note, setNote] = useState(editing?.note ?? '');
  const [salesRepId, setSalesRepId] = useState(editing?.salesRepId ?? (user.role === 'NVKD' ? user.id : c?.salesRepId ?? user.id));
  const [lines, setLines] = useState<DraftLine[]>(() => editing
    ? editing.lines.map(l => ({ key: newKey(), productId: l.productId, qty: l.qty, discount: l.discount }))
    : [{ key: newKey(), productId: 'p-do', qty: 10_000, discount: c ? discountFor(c, 'p-do').value : 0 }]);

  const chooseCustomer = (id: string) => {
    const nc = getCustomer(state, id);
    setCustomerId(id);
    setLocationId(nc.locations[0]?.id ?? '');
    setPaymentTerm(defaultTerm(nc));
    setWarehouseId(nc.locations[0]?.region === 'V2' ? 'w2' : 'w1');
    if (user.role !== 'NVKD') setSalesRepId(nc.salesRepId);
    setLines(ls => ls.map(l => ({ ...l, discount: discountFor(nc, l.productId).value })));
  };

  const location = c?.locations.find(l => l.id === locationId);
  const wh = byId(state.warehouses, warehouseId);
  const region: Region = receiveMode === 'Giao tận nơi' ? location?.region ?? 'V1' : wh?.region ?? 'V1';
  const pricedLines = priced(state, lines, region);
  const valid = !!c && pricedLines.length > 0 && pricedLines.every(l => l.qty > 0) && (receiveMode === 'Nhận tại kho' || !!locationId) && validUntil > nowISO();

  const draft: Quote | undefined = useMemo(() => c ? ({
    id: editing?.id ?? '__draft__', no: '', customerId: c.id, salesRepId, createdBy: actor.id, date: nowISO(), validUntil, receiveMode,
    locationId: receiveMode === 'Giao tận nơi' ? locationId : undefined, warehouseId, paymentTerm, lines: pricedLines, status: 'Nháp', orderIds: [], history: [], note,
  }) : undefined, [c, editing, salesRepId, actor.id, validUntil, receiveMode, locationId, warehouseId, paymentTerm, pricedLines, note]);
  const check = draft ? checkQuote(state, draft, actor.role) : undefined;

  if (!can('sales.edit')) return <div className="content"><PageHead scr="SCR-02" title="Tạo báo giá" /><Empty title="Vai trò hiện tại không được tạo báo giá" /></div>;
  if (editing && editing.status !== 'Nháp') return <div className="content"><PageHead scr="SCR-02" title={`Sửa ${editing.no}`} /><Empty title="Chỉ sửa được báo giá Nháp" /></div>;

  const save = async (submit: boolean) => {
    if (!draft) return;
    const data = {
      customerId: draft.customerId, salesRepId, validUntil, receiveMode, locationId: draft.locationId, warehouseId, paymentTerm,
      lines: pricedLines, note: note || undefined,
    };
    const body = { ...data, lines: pricedLines.map(l => ({ productId: l.productId, qty: l.qty, discount: l.discount })) };
    const r = await act(async () => {
      const q = editing
        ? await bo.patch<{ id: string; no: string }>(`/quotes/${editing.id}`, { ...body, customerId: undefined, version: editing.version })
        : await bo.post<{ id: string; no: string }>('/quotes', body);
      const res = submit ? (await bo.post<{ check: { auto: boolean; finalLevel?: string } }>(`/quotes/${q.id}/submit`)).check : undefined;
      return { id: q.id, no: q.no, auto: res?.auto, level: res?.finalLevel };
    }, x => !submit ? `Đã lưu nháp ${x.no}` : x.auto ? `${x.no} đã duyệt – có thể gửi khách` : `${x.no} đã gửi ${x.level === 'GD' ? 'Giám đốc' : 'TP KD'} duyệt`);
    if (r) nav(`/quotes/${r.id}`);
  };

  const custs = state.customers.filter(x => visible.has(x.id));
  const reps = state.users.filter(u => u.role === 'NVKD' || u.role === 'TPKD');

  return (
    <div className="content">
      <PageHead scr="SCR-02" title={editing ? `Sửa báo giá ${editing.no}` : 'Tạo báo giá nhanh'}
        crumbs={[{ to: '/sales?tab=quotes', label: 'Báo giá & đơn' }]}
        sub="Giá cơ sở tự lấy theo kỳ điều hành và vùng giao; NV KD chỉ sửa chiết khấu và số lượng (BG-R1)" />

      <div className="sa-layout">
        <div className="col gap16">
          <Card title="1. Khách hàng" icon={<UserPlus size={16} />}>
            <div className="grid c2">
              <Field label="Khách hàng" required help={c?.isProspect ? 'Khách tiềm năng: phải hoàn thiện hồ sơ (MST, địa chỉ xuất HĐ) trước khi chuyển thành đơn' : c ? `${c.type} · MST ${c.taxCode}` : undefined}>
                <select className="select" value={customerId} onChange={e => chooseCustomer(e.target.value)}>
                  <option value="" disabled>— Chọn khách —</option>
                  {custs.map(x => <option key={x.id} value={x.id}>{x.short}{x.isProspect ? ' (tiềm năng)' : ''} – {x.code}</option>)}
                </select>
              </Field>
              <Field label="NV kinh doanh phụ trách" required help={user.role === 'NVKD' ? 'Mặc định người tạo; TP KD đổi được' : undefined}>
                <select className="select" value={salesRepId} disabled={user.role === 'NVKD'} onChange={e => setSalesRepId(e.target.value)}>
                  {reps.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </Field>
            </div>
            {c?.contractId && <div className="small muted mt8">Có hợp đồng nguyên tắc {byId(state.contracts, c.contractId)?.code} – khách có hợp đồng được tạo đơn thẳng, không bắt buộc báo giá.</div>}
          </Card>

          <Card title="2. Mặt hàng, số lượng, chiết khấu">
            {c ? <LineEditor lines={lines} onChange={setLines} region={region} warehouseId={warehouseId} customer={c} />
              : <div className="muted small">Chọn khách để tính giá và chiết khấu mặc định.</div>}
          </Card>

          <Card title="3. Điều kiện bán">
            <div className="grid c2">
              <Field label="Hình thức nhận hàng" required>
                <div className="seg">
                  {(['Giao tận nơi', 'Nhận tại kho'] as const).map(m => <button key={m} className={receiveMode === m ? 'on' : ''} onClick={() => setReceiveMode(m)}>{m}</button>)}
                </div>
              </Field>
              <Field label="Điều kiện thanh toán" required>
                <select className="select" value={paymentTerm} onChange={e => setPaymentTerm(e.target.value)}>
                  {[...new Set([paymentTerm, ...PAYMENT_TERMS])].map(t => <option key={t}>{t}</option>)}
                </select>
              </Field>
              {receiveMode === 'Giao tận nơi' && (
                <Field label="Địa điểm giao" required help={location ? `${location.address} · vùng giá ${location.region}` : undefined}>
                  <select className="select" value={locationId} onChange={e => setLocationId(e.target.value)} disabled={!c}>
                    {c?.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Kho xuất dự kiến" required help={receiveMode === 'Giao tận nơi' ? 'Chỉ để tham khảo – vùng giá theo địa điểm giao' : `Vùng giá theo kho: ${wh?.region}`}>
                <select className="select" value={warehouseId} onChange={e => setWarehouseId(e.target.value)}>
                  {state.warehouses.map(w => <option key={w.id} value={w.id}>{w.code} – {w.name}</option>)}
                </select>
              </Field>
              <Field label="Hiệu lực đến" required help={next && next.effectiveFrom <= validUntil ? `Kỳ giá ${next.code} hiệu lực ${fmtDateTime(next.effectiveFrom)} – báo giá tự hết hiệu lực lúc đó (BG-R3)` : 'Mặc định cuối ngày + 2 ngày'}>
                <input type="datetime-local" className="input" value={dtLocal(validUntil)} onChange={e => e.target.value && setValidUntil(fromDtLocal(e.target.value))} />
              </Field>
              <Field label="Ghi chú (in trên PDF)">
                <textarea className="textarea" style={{ minHeight: 34 }} value={note} onChange={e => setNote(e.target.value)} placeholder="Ví dụ: giá tạm tính, giá chính thức theo kỳ tại thời điểm xuất kho" />
              </Field>
            </div>
          </Card>
        </div>

        <div className="sa-side">
          <Card title={<span className="row gap8"><span className="strong">Kiểm tra trước khi gửi</span><span className="rule">BG-R2</span></span>}>
            {!check ? <div className="small muted">Chọn khách để kiểm tra.</div> : check.auto ? (
              <Callout kind="ok" title="Không cần duyệt">Bấm Hoàn tất để chuyển <Pill status="Đã duyệt" size="sm" /> rồi gửi khách qua Zalo / email.</Callout>
            ) : (
              <Callout kind="warn" title={`Cần ${check.finalLevel === 'GD' ? 'Giám đốc' : 'TP kinh doanh'} duyệt`}>
                <ul>{check.violations.map((v, i) => <li key={i}><b>{v.label}</b>: {v.detail} <span className="xs">({v.level === 'GD' ? 'GĐ' : 'TP KD'})</span></li>)}</ul>
                {check.escalatedSelf && <div className="small mt4">TP KD tự lập: yêu cầu duyệt chuyển thẳng Giám đốc (DUY-R3).</div>}
                <div className="small mt4">Chưa duyệt thì chưa xuất PDF, chưa gửi khách.</div>
              </Callout>
            )}
            {c?.isProspect && <div className="mt12"><Callout kind="info">Khách tiềm năng: báo giá gửi được, nhưng phải hoàn thiện hồ sơ trước khi tạo đơn (BR-BH-30).</Callout></div>}
          </Card>
        </div>
      </div>

      <div className="sa-footer">
        <span className="small muted grow">{pricedLines.length} mặt hàng · {pricedLines.reduce((a, l) => a + l.qty, 0).toLocaleString('vi-VN')} L · hiệu lực đến {fmtDateTime(validUntil)}</span>
        <Button onClick={() => nav(-1)}>Hủy</Button>
        <Button icon={<Save size={15} />} disabled={!valid} onClick={() => save(false)}>Lưu nháp</Button>
        <Button variant="primary" icon={<Send size={15} />} disabled={!valid} onClick={() => save(true)}>{check && !check.auto ? 'Gửi duyệt' : 'Hoàn tất'}</Button>
      </div>
    </div>
  );
}
