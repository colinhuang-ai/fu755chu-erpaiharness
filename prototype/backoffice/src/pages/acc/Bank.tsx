// SCR-12 – Khớp sao kê & thu tiền (KT công nợ; Thủ quỹ lập phiếu thu tiền mặt)
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, Ban, Check, HelpCircle, Landmark, PencilLine, RefreshCcw, Search, Undo2, Wand2 } from 'lucide-react';
import {
  byId, customer, fmtDate, fmtDateTime, invBalance, isOverdue,
  openInvoices, PARAMS, suggestAllocation, vnd, isSameDay, nowISO,
  type Allocation, type BankTxn, type ErpState,
} from '@shared';

/** Kết quả khớp / xác nhận giao dịch từ backend; `released` = các LXK được giải phóng khỏi tạm giữ */
interface SyncItem { txn: BankTxn; released: string[] }
const plain = (xs: Allocation[]) => xs.map(a => ({ invoiceId: a.invoiceId, amount: a.amount }));
import { bo } from '../../api';
import { useStore } from '../../store';
import { useSession } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Callout, Card, Drawer, Empty, Field, NumInput, Pill, ReasonDialog, Stat, Tabs } from '../../ui/kit';
import { UserChip, When } from '../../ui/domain';
import './acc.css';

type Tab = 'suggest' | 'unknown' | 'matched' | 'nonsales' | 'cash';

const RULES: Record<number, { label: string; level: string }> = {
  1: { label: 'Số HĐ / số đơn trong nội dung', level: 'Tự khớp' },
  2: { label: 'Tài khoản định danh của khách', level: 'Tự khớp' },
  3: { label: 'STK người chuyển đã ghi nhận', level: 'Gợi ý' },
  4: { label: 'MST / mã khách trong nội dung', level: 'Gợi ý' },
};

function Highlight({ text }: { text: string }) {
  const { state } = useStore();
  const parts = text.split(/(DH-\d{4}-\d{5}|\b\d{7}\b|\b\d{10}\b|KH\d{4})/g);
  const known = (p: string) => state.invoices.some(i => i.number === p) || state.orders.some(o => o.no === p) || state.customers.some(c => c.taxCode === p || c.code === p);
  return <span className="acc-content">{parts.map((p, i) => (i % 2 && known(p) ? <mark key={i} className="acc-mark">{p}</mark> : <span key={i}>{p}</span>))}</span>;
}

function RuleCell({ t }: { t: BankTxn }) {
  if (!t.matchRule) return <span className="small muted">{t.status === 'Mới' ? 'Chưa chạy' : 'Không quy tắc nào khớp'}</span>;
  const r = RULES[t.matchRule];
  return (
    <span className="acc-rule">
      <span className="row gap4"><span className="tag">QT {t.matchRule}</span><Pill tone={r.level === 'Tự khớp' ? 'blue' : 'amber'} size="sm">{r.level}</Pill></span>
      <span className="xs muted">{r.label}</span>
    </span>
  );
}

function Allocs({ t }: { t: BankTxn }) {
  const { state } = useStore();
  if (!t.allocations.length && !(t.overpay ?? 0)) return <span className="faint">—</span>;
  return (
    <div className="acc-allocs">
      {t.allocations.map(a => {
        const inv = byId(state.invoices, a.invoiceId);
        return <span key={a.invoiceId} className="row gap4"><span className="mono">HĐ {inv?.number}</span><span className="muted">·</span><span>{vnd(a.amount)}</span>{inv && invBalance(inv) - (t.status === 'Đã hạch toán' ? 0 : a.amount) <= 0 && <Pill tone="green" size="sm">đủ</Pill>}</span>;
      })}
      {(t.overpay ?? 0) > 0 && <span className="row gap4"><Pill tone="violet" size="sm">Trả trước</Pill><span>{vnd(t.overpay!)}</span></span>}
    </div>
  );
}

/** LXK được giải phóng nhờ khoản tiền này (HM-R5) */
function releasedBy(s: ErpState, t: BankTxn) {
  if (!t.customerId || t.status !== 'Đã hạch toán') return [];
  return s.releases.filter(r => r.customerId === t.customerId && r.history.some(h => h.note?.includes('HM-R5') && h.at >= t.at)).map(r => r.no);
}

export default function Bank() {
  const { state, act, toast } = useStore();
  const { can } = useSession();
  const canAlloc = can('cash.allocate');
  const canCash = can('cash.receipt');
  const [tab, setTab] = useState<Tab>(canAlloc ? 'suggest' : 'cash');
  const [edit, setEdit] = useState<string | null>(null);
  const [nonSales, setNonSales] = useState<string | null>(null);
  const [undo, setUndo] = useState<string | null>(null);
  const [saveAcc, setSaveAcc] = useState<Record<string, boolean>>({});

  const by = (st: BankTxn['status'][]) => state.bankTxns.filter(t => st.includes(t.status)).sort((a, b) => b.at.localeCompare(a.at));
  const fresh = by(['Mới']);
  const suggest = by(['Gợi ý']);
  const unknown = by(['Chưa xác định']);
  const matched = by(['Đã hạch toán', 'Tự khớp']);
  const non = by(['Không thuộc bán hàng']);
  const todayMatched = matched.filter(t => isSameDay(t.at, nowISO()));

  const sync = async () => {
    const r = (await act(() => bo.post<{ items: SyncItem[] }>('/bank-txns/sync')))?.items;
    if (!r) return;
    if (!r.length) { toast('Không có giao dịch mới từ ngân hàng', 'info'); return; }
    const auto = r.filter(x => x.txn.status === 'Đã hạch toán').length;
    const rel = r.flatMap(x => x.released);
    toast(`Đồng bộ ${r.length} giao dịch: ${auto} tự khớp & hạch toán, ${r.filter(x => x.txn.status === 'Gợi ý').length} gợi ý, ${r.filter(x => x.txn.status === 'Chưa xác định').length} chưa xác định${rel.length ? ` · giải phóng ${rel.join(', ')}` : ''}`, 'success');
  };

  const confirmOne = async (t: BankTxn) => {
    const c = customer(state, t.customerId!);
    const known = c.bankAccounts.includes(t.fromAccount);
    const save = !known && (saveAcc[t.id] ?? true);
    const rel = (await act(() => bo.post<SyncItem>(`/bank-txns/${t.id}/confirm`, { customerId: t.customerId, allocations: plain(t.allocations), saveAccount: save })))?.released;
    if (rel !== undefined) toast(`Đã hạch toán ${vnd(t.amount)} cho ${c.short}${save ? ' · đã lưu STK' : ''}${rel.length ? ` · giải phóng ${rel.join(', ')}` : ''}`, 'success');
  };

  const askSales = (t: BankTxn) => act(() => bo.post(`/bank-txns/${t.id}/ask-sales`), 'Đã gửi câu hỏi cho NV kinh doanh');

  const head = (
    <PageHead scr="SCR-12" title="Khớp sao kê & thu tiền" sub="Sao kê lấy tự động mỗi 15 phút. Quy tắc 1–2 hạch toán ngay; quy tắc 3–4 chờ KT công nợ xác nhận một chạm (TT-R2)."
      actions={canAlloc ? <Button variant="primary" icon={<RefreshCcw size={15} />} onClick={sync}>Đồng bộ sao kê{fresh.length ? ` (${fresh.length} mới)` : ''}</Button> : undefined} />
  );

  return (
    <div className="content">
      {head}
      <div className="grid c4">
        <Stat label="Chờ xác nhận (gợi ý)" value={suggest.length} unit="GD" hint={vnd(suggest.reduce((a, t) => a + t.amount, 0))} tone={suggest.length ? 'warn' : undefined} icon={<Wand2 size={14} />} />
        <Stat label="Chưa xác định" value={unknown.length} unit="GD" hint={`${vnd(unknown.reduce((a, t) => a + t.amount, 0))} · hạn 1 ngày làm việc`} tone={unknown.length ? 'danger' : undefined} icon={<HelpCircle size={14} />} />
        <Stat label="Đã khớp hôm nay" value={todayMatched.length} unit="GD" hint={vnd(todayMatched.reduce((a, t) => a + t.amount, 0))} tone="ok" icon={<Check size={14} />} />
        <Stat label="Mới, chưa đồng bộ" value={fresh.length} unit="GD" hint="Lấy từ kết nối ngân hàng" icon={<Landmark size={14} />} />
      </div>

      {fresh.length > 0 && canAlloc && (
        <div className="mt16">
          <Callout kind="info" title={`${fresh.length} giao dịch mới từ sao kê chưa chạy tự khớp`}>
            <div className="row between wrap gap8 mt4">
              <span>{fresh.map(t => `${vnd(t.amount)} – ${t.fromName}`).join(' · ')}</span>
              <Button size="sm" variant="primary" icon={<RefreshCcw size={13} />} onClick={sync}>Chạy tự khớp ngay</Button>
            </div>
          </Callout>
        </div>
      )}

      <div className="mt16">
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[
          ...(canAlloc ? [
            { key: 'suggest' as Tab, label: 'Gợi ý', count: suggest.length },
            { key: 'unknown' as Tab, label: 'Chưa xác định', count: unknown.length },
            { key: 'matched' as Tab, label: 'Đã khớp', count: matched.length },
            { key: 'nonsales' as Tab, label: 'Không thuộc bán hàng', count: non.length },
          ] : []),
          { key: 'cash', label: 'Phiếu thu tiền mặt', count: state.receipts.length },
        ]} />
      </div>

      {tab !== 'cash' && (
        <Card tight>
          {(() => {
            const list = tab === 'suggest' ? suggest : tab === 'unknown' ? unknown : tab === 'matched' ? matched : non;
            if (!list.length) return <Empty title={tab === 'suggest' ? 'Không có giao dịch chờ xác nhận' : tab === 'unknown' ? 'Không còn giao dịch chưa xác định' : 'Không có giao dịch'} />;
            return (
              <div className="tw">
                <table className="t">
                  <thead>
                    <tr>
                      <th>Thời gian</th><th className="num">Số tiền</th><th>Người chuyển</th><th>Nội dung</th>
                      {tab !== 'nonsales' && <th>Quy tắc khớp</th>}
                      <th>Khách</th>
                      {tab !== 'unknown' && tab !== 'nonsales' && <th>Phân bổ</th>}
                      {tab === 'nonsales' && <th>Ghi chú</th>}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {list.map(t => {
                      const c = t.customerId ? byId(state.customers, t.customerId) : undefined;
                      const known = c?.bankAccounts.includes(t.fromAccount);
                      const rel = tab === 'matched' ? releasedBy(state, t) : [];
                      return (
                        <tr key={t.id}>
                          <td><When iso={t.at} /><div className="xs muted mono">{t.bankRef}</div></td>
                          <td className="num strong">{vnd(t.amount)}</td>
                          <td style={{ maxWidth: 220 }}><div className="small">{t.fromName}</div><div className="xs muted mono">STK {t.fromAccount}</div></td>
                          <td style={{ maxWidth: 240 }}><Highlight text={t.content} />{t.note && tab === 'unknown' && <div className="xs muted mt4">{t.note}</div>}</td>
                          {tab !== 'nonsales' && <td><RuleCell t={t} /></td>}
                          <td>
                            {c ? <><div>{c.short}</div><div className="xs muted">{c.code}</div></> : <span className="faint">—</span>}
                          </td>
                          {tab !== 'unknown' && tab !== 'nonsales' && (
                            <td>
                              <Allocs t={t} />
                              {rel.length > 0 && <div className="xs ok-text mt4">Đã giải phóng {rel.join(', ')} (HM-R5)</div>}
                              {tab === 'matched' && <div className="xs muted mt4">{t.confirmedBy === 'system' ? 'Tự khớp · hạch toán ngay' : <>Xác nhận: <UserChip id={t.confirmedBy} /></>}</div>}
                            </td>
                          )}
                          {tab === 'nonsales' && <td className="small">{t.note}</td>}
                          <td>
                            {tab === 'suggest' && (
                              <div className="col gap4" style={{ alignItems: 'flex-end' }}>
                                <div className="btn-group" style={{ flexWrap: 'nowrap' }}>
                                  <Button size="sm" icon={<PencilLine size={13} />} onClick={() => setEdit(t.id)}>Sửa phân bổ</Button>
                                  <Button size="sm" variant="primary" icon={<Check size={13} />} onClick={() => confirmOne(t)}>Xác nhận</Button>
                                </div>
                                {c && !known && (
                                  <label className="check xs"><input type="checkbox" checked={saveAcc[t.id] ?? true} onChange={e => setSaveAcc({ ...saveAcc, [t.id]: e.target.checked })} />Lưu STK này cho {c.short}</label>
                                )}
                              </div>
                            )}
                            {tab === 'unknown' && (
                              <div className="btn-group" style={{ flexWrap: 'nowrap' }}>
                                <Button size="sm" variant="primary" icon={<Search size={13} />} onClick={() => setEdit(t.id)}>Chọn khách & phân bổ</Button>
                                <Button size="sm" icon={<HelpCircle size={13} />} onClick={() => askSales(t)} title="Hỏi NV kinh doanh">Hỏi NV KD</Button>
                                <Button size="sm" variant="ghost" icon={<Ban size={13} />} onClick={() => setNonSales(t.id)} title="Không thuộc bán hàng (TT-R4)" />
                              </div>
                            )}
                            {tab === 'matched' && <Button size="sm" variant="danger-ghost" icon={<Undo2 size={13} />} onClick={() => setUndo(t.id)}>Hủy phân bổ</Button>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </Card>
      )}

      {tab === 'cash' && <CashReceipts editable={canCash} />}

      {tab !== 'cash' && (
        <div className="mt16 small muted">
          Thứ tự xác định khách: <span className="rule">QT1</span> số HĐ/số đơn trong nội dung → <span className="rule">QT2</span> tài khoản định danh → <span className="rule">QT3</span> STK đã lưu → <span className="rule">QT4</span> MST/mã khách.
          Phân bổ (<span className="rule">TT-R1</span>): HĐ ghi trong nội dung → HĐ có số dư bằng đúng số tiền → hạn cũ nhất trước (FIFO). Tiền thừa ghi thành số dư trả trước (<span className="rule">TT-R3</span>).
        </div>
      )}

      {edit && <AllocDrawer txn={byId(state.bankTxns, edit)!} onClose={() => setEdit(null)} />}
      {nonSales && (
        <ReasonDialog title="Đánh dấu không thuộc bán hàng" sub="Giao dịch sẽ chuyển KT ngân hàng xử lý (TT-R4)." label="Loại giao dịch"
          options={['Lãi tiền gửi', 'Hoàn tiền nhà cung cấp', 'Chuyển nội bộ', 'Khác']} confirmText="Chuyển KT ngân hàng"
          onClose={() => setNonSales(null)}
          onSubmit={async r => { const ok = await act(() => bo.post(`/bank-txns/${nonSales}/non-sales`, { note: r }), 'Đã chuyển KT ngân hàng xử lý'); if (ok !== undefined) setNonSales(null); }} />
      )}
      {undo && (
        <ReasonDialog title="Hủy phân bổ" danger confirmText="Hủy phân bổ"
          sub="Chỉ KT công nợ được hủy hoặc sửa phân bổ sai khách. Kỳ đã khóa sổ thì ghi điều chỉnh vào kỳ hiện tại (TT-R7, NK-R4)."
          onClose={() => setUndo(null)}
          onSubmit={async r => { const ok = await act(() => bo.post(`/bank-txns/${undo}/unallocate`, { reason: r }), 'Đã hủy phân bổ – giao dịch quay về Chưa xác định'); if (ok !== undefined) { setUndo(null); setTab('unknown'); } }} />
      )}
    </div>
  );
}

function CustomerPicker({ value, onChange }: { value: string; onChange(id: string): void }) {
  const { state } = useStore();
  const [q, setQ] = useState('');
  const list = state.customers.filter(c => !c.isProspect && (`${c.name} ${c.short} ${c.code} ${c.taxCode}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="col gap4">
      <div className="search"><Search size={15} /><input className="input" placeholder="Tìm tên, mã khách, MST…" value={q} onChange={e => setQ(e.target.value)} /></div>
      <select className="select" value={value} onChange={e => onChange(e.target.value)} size={Math.min(6, Math.max(2, list.length))} style={{ height: 'auto' }}>
        {list.map(c => <option key={c.id} value={c.id}>{c.code} · {c.name} · MST {c.taxCode}</option>)}
      </select>
    </div>
  );
}

/** Bảng phân bổ vào HĐ mở (FIFO theo hạn) */
function AllocTable({ customerId, amounts, setAmounts }: { customerId: string; amounts: Record<string, number>; setAmounts(a: Record<string, number>): void }) {
  const { state } = useStore();
  const open = openInvoices(state, customerId);
  if (!open.length) return <Callout kind="info">Khách không có hóa đơn còn nợ – toàn bộ số tiền ghi thành số dư trả trước.</Callout>;
  return (
    <table className="t">
      <thead><tr><th>Số HĐ</th><th>Ngày HĐ</th><th>Đến hạn</th><th className="num">Số dư</th><th className="num" style={{ width: 170 }}>Phân bổ</th></tr></thead>
      <tbody>
        {open.map(i => (
          <tr key={i.id}>
            <td className="mono">{i.number}</td>
            <td>{fmtDate(i.date)}</td>
            <td className={isOverdue(i) ? 'danger-text strong' : ''}>{fmtDate(i.dueDate)}{isOverdue(i) && ' · quá hạn'}</td>
            <td className="num">{vnd(invBalance(i))}</td>
            <td><NumInput className="sm" value={amounts[i.id] ?? 0} onChange={v => setAmounts({ ...amounts, [i.id]: Math.max(0, v) })} aria-label={`Phân bổ HĐ ${i.number}`} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const toMap = (al: Allocation[]) => Object.fromEntries(al.map(a => [a.invoiceId, a.amount]));
const toList = (m: Record<string, number>) => Object.entries(m).filter(([, v]) => v > 0).map(([invoiceId, amount]) => ({ invoiceId, amount }));

function AllocDrawer({ txn, onClose }: { txn: BankTxn; onClose(): void }) {
  const { state, act, toast } = useStore();
  const [cust, setCust] = useState(txn.customerId ?? '');
  const [amounts, setAmounts] = useState<Record<string, number>>(() =>
    txn.customerId ? (txn.allocations.length ? toMap(txn.allocations) : toMap(suggestAllocation(state, txn.customerId, txn.amount).allocations)) : {});
  const [save, setSave] = useState(true);
  const c = cust ? byId(state.customers, cust) : undefined;
  const known = c?.bankAccounts.includes(txn.fromAccount);
  const sum = Object.values(amounts).reduce((a, v) => a + v, 0);
  const over = txn.amount - sum;
  const pickCustomer = (id: string) => { setCust(id); setAmounts(toMap(suggestAllocation(state, id, txn.amount).allocations)); };
  const submit = async () => {
    const rel = (await act(() => bo.post<SyncItem>(`/bank-txns/${txn.id}/confirm`, { customerId: cust, allocations: toList(amounts), saveAccount: !known && save })))?.released;
    if (rel !== undefined) { toast(`Đã hạch toán ${vnd(txn.amount)} cho ${c!.short}${rel.length ? ` · giải phóng ${rel.join(', ')}` : ''}`, 'success'); onClose(); }
  };
  return (
    <Drawer wide title="Phân bổ giao dịch" sub={`${txn.bankRef} · ${fmtDateTime(txn.at)}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Hủy</Button><Button variant="primary" icon={<Check size={14} />} disabled={!cust || over < 0} onClick={submit}>Xác nhận & hạch toán</Button></>}>
      <div className="col gap16">
        <Card>
          <div className="row between wrap gap12">
            <div><div className="xs muted">Số tiền</div><div className="strong" style={{ fontSize: 20 }}>{vnd(txn.amount)}</div></div>
            <div className="grow"><div className="xs muted">Người chuyển</div><div>{txn.fromName}</div><div className="xs muted mono">STK {txn.fromAccount}</div></div>
            <div className="grow"><div className="xs muted">Nội dung</div><Highlight text={txn.content} /></div>
          </div>
          {txn.note && <div className="small muted mt8">{txn.note}</div>}
        </Card>
        <Field label="Khách hàng" required>
          <CustomerPicker value={cust} onChange={pickCustomer} />
        </Field>
        {c && (
          <>
            <div className="row between">
              <h3>Hóa đơn còn nợ của {c.short}</h3>
              <Button size="sm" icon={<Wand2 size={13} />} onClick={() => setAmounts(toMap(suggestAllocation(state, c.id, txn.amount).allocations))}>Gợi ý FIFO</Button>
            </div>
            <AllocTable customerId={c.id} amounts={amounts} setAmounts={setAmounts} />
            <div className="grid c3">
              <div><div className="xs muted">Tổng phân bổ</div><div className="strong">{vnd(sum)}</div></div>
              <div><div className="xs muted">{over >= 0 ? 'Tiền thừa → trả trước (TT-R3)' : 'Vượt số tiền giao dịch'}</div><div className={`strong ${over < 0 ? 'danger-text' : over > 0 ? 'warn-text' : ''}`}>{vnd(Math.abs(over))}</div></div>
              <div><div className="xs muted">Số dư trả trước hiện tại</div><div className="strong">{vnd(c.prepaidBalance)}</div></div>
            </div>
            {!known && (
              <label className="check"><input type="checkbox" checked={save} onChange={e => setSave(e.target.checked)} />Lưu STK {txn.fromAccount} cho {c.short} để lần sau tự gợi ý (TT-R2)</label>
            )}
            {c.prepaid && <Callout kind="info">Khách trả trước: sau khi hạch toán, hệ thống tự kiểm tra lại các lệnh xuất kho đang tạm giữ (HM-R5).</Callout>}
          </>
        )}
      </div>
    </Drawer>
  );
}

function CashReceipts({ editable }: { editable: boolean }) {
  const { state, act } = useStore();
  const [cust, setCust] = useState('');
  const [amount, setAmount] = useState(0);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const sum = Object.values(amounts).reduce((a, v) => a + v, 0);
  const c = cust ? byId(state.customers, cust) : undefined;
  const submit = async () => {
    const r = await act(() => bo.post<{ receipt: { no: string; amount: number } }>('/cash-receipts', { customerId: cust, amount, allocations: toList(amounts) }),
      x => `Đã lập và hạch toán ${x.receipt.no} · ${vnd(x.receipt.amount)}`);
    if (r) { setAmount(0); setAmounts({}); }
  };
  return (
    <div className="grid c2" style={{ alignItems: 'start' }}>
      <Card title="Lập phiếu thu tiền mặt" icon={<Banknote size={16} />}>
        {!editable ? <Callout kind="info">Chỉ thủ quỹ lập phiếu thu tiền mặt (mục 14). Đăng nhập vai trò Thủ quỹ để thao tác.</Callout> : (
          <div className="col gap12">
            <Field label="Khách hàng" required><CustomerPicker value={cust} onChange={id => { setCust(id); setAmounts({}); }} /></Field>
            <Field label="Số tiền thu" required>
              <NumInput value={amount || ''} onChange={setAmount} />
            </Field>
            {amount > PARAMS.cashLimit && (
              <Callout kind="warn" title={`Số tiền vượt ${vnd(PARAMS.cashLimit)} (TT-R5)`}>Giao dịch từ 20 triệu đồng phải thanh toán không dùng tiền mặt để được khấu trừ thuế GTGT. Kiểm tra lại trước khi thu.</Callout>
            )}
            {c && (
              <>
                <div className="row between"><span className="strong small">Phân bổ vào hóa đơn</span><Button size="sm" icon={<Wand2 size={13} />} disabled={!amount} onClick={() => setAmounts(toMap(suggestAllocation(state, c.id, amount).allocations))}>Gợi ý FIFO</Button></div>
                <AllocTable customerId={c.id} amounts={amounts} setAmounts={setAmounts} />
                <div className="small">Phân bổ {vnd(sum)}{amount - sum > 0 && <> · còn {vnd(amount - sum)} ghi trả trước</>}{sum > amount && <span className="danger-text"> · vượt số tiền thu</span>}</div>
              </>
            )}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <Button variant="primary" icon={<Check size={14} />} disabled={!cust || amount <= 0 || sum > amount} onClick={submit}>Thu tiền & hạch toán</Button>
            </div>
          </div>
        )}
      </Card>
      <Card title="Phiếu thu đã lập" tight>
        {state.receipts.length === 0 ? <Empty title="Chưa có phiếu thu" /> : (
          <table className="t">
            <thead><tr><th>Số PT</th><th>Thời gian</th><th>Khách</th><th className="num">Số tiền</th><th>Vào HĐ</th><th>Người lập</th></tr></thead>
            <tbody>
              {state.receipts.map(r => (
                <tr key={r.id}>
                  <td className="mono strong">{r.no}</td>
                  <td><When iso={r.at} /></td>
                  <td><Link to={`/debts/${r.customerId}`}>{customer(state, r.customerId).short}</Link></td>
                  <td className="num">{vnd(r.amount)}</td>
                  <td className="xs mono">{r.allocations.map(a => byId(state.invoices, a.invoiceId)?.number).join(', ') || 'Trả trước'}</td>
                  <td><UserChip id={r.by} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
