// SCR-01 · Danh sách báo giá / đơn của tôi
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FilePlus2, PackagePlus, Repeat, Search, Send, Clock } from 'lucide-react';
import {
  byId, customer, docAmount, fmtDateShort, fmtTime, nowISO, minutesBetween, duration, orderSla, upcomingPeriod, vndShort, weekday,
  type Order, type Quote,
} from '@shared';
import { useStore, useTick } from '../../store';
import { useSession, useVisibleCustomerIds } from '../../session';
import { PageHead } from '../../ui/PageHead';
import { Button, Card, Empty, Pill, Stat, Tabs } from '../../ui/kit';
import { OrderProgressChips, ProductTag, SlaBadge, TimeInStatus } from '../../ui/domain';
import { litersByProduct, orderHolder, quoteHolder } from './_a/common';
import './_a/sales-a.css';

type TabKey = 'orders' | 'quotes';

const ORDER_GROUPS: { key: string; label: string; statuses: Order['status'][] }[] = [
  { key: 'all', label: 'Tất cả', statuses: [] },
  { key: 'draft', label: 'Nháp / trả lại', statuses: ['Nháp', 'Bị trả lại'] },
  { key: 'pending', label: 'Chờ duyệt', statuses: ['Chờ duyệt'] },
  { key: 'running', label: 'Đang thực hiện', statuses: ['Đã duyệt', 'Đang thực hiện'] },
  { key: 'hold', label: 'Tạm giữ', statuses: ['Tạm giữ'] },
  { key: 'done', label: 'Đã giao / hoàn tất', statuses: ['Đã giao đủ', 'Đóng thiếu', 'Hoàn tất'] },
  { key: 'cancel', label: 'Đã hủy', statuses: ['Đã hủy'] },
];
const QUOTE_GROUPS: { key: string; label: string; statuses: Quote['status'][] }[] = [
  { key: 'all', label: 'Tất cả', statuses: [] },
  { key: 'draft', label: 'Nháp', statuses: ['Nháp'] },
  { key: 'pending', label: 'Chờ duyệt', statuses: ['Chờ duyệt'] },
  { key: 'open', label: 'Đã duyệt / đã gửi', statuses: ['Đã duyệt', 'Đã gửi'] },
  { key: 'won', label: 'Đã chốt', statuses: ['Đã chốt'] },
  { key: 'closed', label: 'Từ chối / hết hạn / hủy', statuses: ['Khách từ chối', 'Hết hiệu lực', 'Đã hủy'] },
];

export default function SalesList() {
  const { state } = useStore();
  useTick();
  const { user, can } = useSession();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as TabKey) ?? 'orders';
  const setTab = (t: TabKey) => { const p = new URLSearchParams(params); p.set('tab', t); setParams(p, { replace: true }); setGroup('all'); };
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('all');
  const [cust, setCust] = useState('');
  const visible = useVisibleCustomerIds();

  const text = q.trim().toLowerCase();
  const matchCust = (id: string) => {
    const c = byId(state.customers, id);
    return !text || (c && (c.name.toLowerCase().includes(text) || c.short.toLowerCase().includes(text) || c.code.toLowerCase().includes(text)));
  };

  const orders = useMemo(() => state.orders.filter(o => visible.has(o.customerId)), [state.orders, visible]);
  const quotes = useMemo(() => state.quotes.filter(x => visible.has(x.customerId)), [state.quotes, visible]);

  const filteredOrders = orders.filter(o => {
    const g = ORDER_GROUPS.find(x => x.key === group);
    if (tab === 'orders' && g && g.statuses.length && !g.statuses.includes(o.status)) return false;
    if (cust && o.customerId !== cust) return false;
    return !text || o.no.toLowerCase().includes(text) || matchCust(o.customerId);
  }).sort((a, b) => b.date.localeCompare(a.date));
  const filteredQuotes = quotes.filter(x => {
    const g = QUOTE_GROUPS.find(y => y.key === group);
    if (tab === 'quotes' && g && g.statuses.length && !g.statuses.includes(x.status)) return false;
    if (cust && x.customerId !== cust) return false;
    return !text || x.no.toLowerCase().includes(text) || matchCust(x.customerId);
  }).sort((a, b) => b.date.localeCompare(a.date));

  const groups = tab === 'orders' ? ORDER_GROUPS : QUOTE_GROUPS;
  const countIn = (statuses: string[]) => tab === 'orders'
    ? orders.filter(o => !statuses.length || statuses.includes(o.status)).length
    : quotes.filter(x => !statuses.length || statuses.includes(x.status)).length;

  const lastOrder = [...state.orders].filter(o => (o.createdBy === user.id || o.salesRepId === user.id) && o.status !== 'Đã hủy')
    .sort((a, b) => b.date.localeCompare(a.date))[0];

  const today = nowISO().slice(0, 10);
  const stats = {
    todayOrders: orders.filter(o => o.date.slice(0, 10) === today).length,
    pending: orders.filter(o => o.status === 'Chờ duyệt').length + quotes.filter(x => x.status === 'Chờ duyệt').length,
    running: orders.filter(o => ['Đã duyệt', 'Đang thực hiện'].includes(o.status)),
    hold: orders.filter(o => o.status === 'Tạm giữ' || o.status === 'Bị trả lại').length,
  };
  const runningLiters = stats.running.reduce((a, o) => a + o.lines.reduce((b, l) => b + l.qty, 0), 0);
  const custOptions = state.customers.filter(c => visible.has(c.id));

  return (
    <div className="content">
      <PageHead scr="SCR-01" title={user.role === 'NVKD' ? 'Báo giá & đơn của tôi' : 'Báo giá & đơn hàng'}
        sub={user.role === 'NVKD' ? `Khách do ${user.name} phụ trách · ${visible.size} khách` : user.role === 'TPKD' ? 'Toàn phòng kinh doanh' : 'Chỉ xem'}
        actions={can('sales.edit') && <>
          {lastOrder && <Button icon={<Repeat size={15} />} onClick={() => nav('/orders/new', { state: { repeatOrderId: lastOrder.id } })} title={`Lặp lại ${lastOrder.no} – ${customer(state, lastOrder.customerId).short}`}>Lặp lại đơn gần nhất</Button>}
          <Button icon={<FilePlus2 size={15} />} onClick={() => nav('/quotes/new')}>Tạo báo giá</Button>
          <Button variant="primary" icon={<PackagePlus size={15} />} onClick={() => nav('/orders/new')}>Tạo đơn</Button>
        </>} />

      <div className="sa-stats">
        <Stat label="Đơn tạo hôm nay" value={stats.todayOrders} />
        <Stat label="Chờ duyệt" value={stats.pending} tone={stats.pending ? 'warn' : undefined} hint="đơn + báo giá" />
        <Stat label="Đang thực hiện" value={stats.running.length} hint={`${runningLiters.toLocaleString('vi-VN')} L`} />
        <Stat label="Tạm giữ / bị trả lại" value={stats.hold} tone={stats.hold ? 'danger' : undefined} hint="cần NV KD xử lý" />
      </div>

      <Tabs<TabKey> value={tab} onChange={setTab} tabs={[
        { key: 'orders', label: 'Đơn hàng', count: orders.length },
        { key: 'quotes', label: 'Báo giá', count: quotes.length },
      ]} />

      <div className="sa-toolbar">
        <div className="search">
          <Search size={15} />
          <input className="input" placeholder="Tìm theo số chứng từ, tên / mã khách…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <select className="select" style={{ width: 'auto', maxWidth: 260 }} value={cust} onChange={e => setCust(e.target.value)} aria-label="Lọc theo khách">
          <option value="">Tất cả khách hàng</option>
          {custOptions.map(c => <option key={c.id} value={c.id}>{c.short}</option>)}
        </select>
      </div>
      <div className="sa-chips">
        {groups.map(g => (
          <button key={g.key} className={`sa-chip${group === g.key ? ' on' : ''}`} onClick={() => setGroup(g.key)}>
            {g.label} <b>{countIn(g.statuses)}</b>
          </button>
        ))}
      </div>

      {tab === 'orders'
        ? <OrderList orders={filteredOrders} onOpen={o => nav(`/orders/${o.id}`)} />
        : <QuoteList quotes={filteredQuotes} onOpen={x => nav(`/quotes/${x.id}`)} />}
    </div>
  );
}

function OrderList({ orders, onOpen }: { orders: Order[]; onOpen(o: Order): void }) {
  const { state } = useStore();
  if (!orders.length) return <Card><Empty title="Không có đơn phù hợp" /></Card>;
  return (
    <>
      <Card tight className="hide-sm">
        <div className="tw">
          <table className="t">
            <thead><tr>
              <th>Số đơn / khách</th><th>Giao</th><th>Mặt hàng</th><th className="num">Giá trị tạm tính</th><th>Trạng thái</th><th>Tiến độ</th><th>Người đang giữ</th>
            </tr></thead>
            <tbody>
              {orders.map(o => {
                const c = customer(state, o.customerId);
                return (
                  <tr key={o.id} className="click" onClick={() => onOpen(o)}>
                    <td><div className="mono strong">{o.no}</div><div className="small">{c.short}{c.salesLock && <span className="danger-text"> · khóa bán</span>}</div></td>
                    <td className="nowrap"><div>{weekday(o.deliveryDate)} {fmtDateShort(o.deliveryDate)}</div><div className="small muted">{o.deliveryWindow}{o.receiveMode === 'Nhận tại kho' ? ' · tại kho' : ''}</div></td>
                    <td><div className="col gap4">{litersByProduct(o.lines).map(([pid, qty]) => <ProductTag key={pid} id={pid} qty={qty} />)}</div></td>
                    <td className="num">{vndShort(docAmount(o.lines))}</td>
                    <td><div className="col gap4" style={{ alignItems: 'flex-start' }}><Pill status={o.status} /><TimeInStatus history={o.history} /></div></td>
                    <td><OrderProgressChips order={o} compact /></td>
                    <td><div className="small">{orderHolder(state, o)}</div><SlaBadge sla={orderSla(o)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="sa-cards show-sm">
        {orders.map(o => {
          const c = customer(state, o.customerId);
          return (
            <div key={o.id} className="sa-card" onClick={() => onOpen(o)} role="button" tabIndex={0}>
              <div className="top">
                <div className="grow"><div className="cust">{c.short}</div><div className="mono small muted">{o.no}</div></div>
                <Pill status={o.status} />
              </div>
              <div className="sa-prods">{litersByProduct(o.lines).map(([pid, qty]) => <ProductTag key={pid} id={pid} qty={qty} />)}</div>
              <div className="row between small">
                <span className="muted">Giao {weekday(o.deliveryDate)} {fmtDateShort(o.deliveryDate)} · {o.deliveryWindow}</span>
                <span className="strong">{vndShort(docAmount(o.lines))}</span>
              </div>
              <OrderProgressChips order={o} compact />
              <div className="row between xs muted"><span>Đang giữ: {orderHolder(state, o)}</span><SlaBadge sla={orderSla(o)} /></div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Đếm ngược hiệu lực báo giá (BG-R3) */
function Validity({ qt }: { qt: Quote }) {
  const { state } = useStore();
  if (!['Nháp', 'Chờ duyệt', 'Đã duyệt', 'Đã gửi', 'Đã chốt'].includes(qt.status)) return <span className="small muted">Hiệu lực đến {fmtTime(qt.validUntil)} {fmtDateShort(qt.validUntil)}</span>;
  const left = minutesBetween(nowISO(), qt.validUntil);
  const next = upcomingPeriod(state);
  const cut = next && next.effectiveFrom <= qt.validUntil ? next : undefined;
  return (
    <span className="col gap4" style={{ alignItems: 'flex-start' }}>
      <span className={`sla ${left < 0 ? 'over' : left < 120 ? 'soon' : 'ok'}`}><Clock size={12} />{left < 0 ? 'Đã quá hạn' : `Còn ${duration(left)}`}</span>
      {cut && <span className="xs warn-text">Kỳ giá {cut.code} hiệu lực {fmtTime(cut.effectiveFrom)} → hết hiệu lực</span>}
    </span>
  );
}

function QuoteList({ quotes, onOpen }: { quotes: Quote[]; onOpen(q: Quote): void }) {
  const { state } = useStore();
  if (!quotes.length) return <Card><Empty title="Không có báo giá phù hợp" /></Card>;
  const custName = (x: Quote) => customer(state, x.customerId);
  return (
    <>
      <Card tight className="hide-sm">
        <div className="tw">
          <table className="t">
            <thead><tr><th>Số báo giá / khách</th><th>Mặt hàng</th><th className="num">Giá trị</th><th>Hiệu lực</th><th>Gửi khách</th><th>Trạng thái</th><th>Người đang giữ</th></tr></thead>
            <tbody>
              {quotes.map(x => {
                const c = custName(x);
                return (
                  <tr key={x.id} className="click" onClick={() => onOpen(x)}>
                    <td><div className="mono strong">{x.no}</div><div className="small">{c.short}{c.isProspect && <span className="tag" style={{ marginLeft: 6 }}>tiềm năng</span>}</div></td>
                    <td><div className="col gap4">{litersByProduct(x.lines).map(([pid, qty]) => <ProductTag key={pid} id={pid} qty={qty} />)}</div></td>
                    <td className="num">{vndShort(docAmount(x.lines))}</td>
                    <td><Validity qt={x} /></td>
                    <td className="small">{x.sentVia ? <span className="row gap4"><Send size={12} />{x.sentVia} · {fmtTime(x.sentAt)} {fmtDateShort(x.sentAt)}</span> : <span className="faint">Chưa gửi</span>}</td>
                    <td><Pill status={x.status} />{x.rejectReason && <div className="xs muted mt4">{x.rejectReason}</div>}</td>
                    <td className="small">{quoteHolder(state, x)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="sa-cards show-sm">
        {quotes.map(x => {
          const c = custName(x);
          return (
            <div key={x.id} className="sa-card" onClick={() => onOpen(x)} role="button" tabIndex={0}>
              <div className="top">
                <div className="grow"><div className="cust">{c.short}</div><div className="mono small muted">{x.no}</div></div>
                <Pill status={x.status} />
              </div>
              <div className="sa-prods">{litersByProduct(x.lines).map(([pid, qty]) => <ProductTag key={pid} id={pid} qty={qty} />)}</div>
              <div className="row between small"><Validity qt={x} /><span className="strong">{vndShort(docAmount(x.lines))}</span></div>
              <div className="xs muted">{x.sentVia ? `Đã gửi qua ${x.sentVia} lúc ${fmtTime(x.sentAt)}` : 'Chưa gửi khách'} · Đang giữ: {quoteHolder(state, x)}</div>
            </div>
          );
        })}
      </div>
    </>
  );
}
