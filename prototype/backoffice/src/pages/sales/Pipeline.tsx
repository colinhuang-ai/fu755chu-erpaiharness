// SCR-14 – Pipeline đơn hàng (TP KD, GĐ): số đơn & lít theo trạng thái, việc quá thời hạn, thời gian mỗi bước.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlarmClock, Gauge, Timer, Trophy } from 'lucide-react';
import {
  customer, docAmount, docLiters, duration, fmtDate, minutesBetween, nowISO, num, vnd, vndShort, type ErpState, type Order,
} from '@shared';
import { useStore } from '../../store';
import { PageHead } from '../../ui/PageHead';
import { Card, Empty, Pill, Seg, Stat } from '../../ui/kit';
import { OrderProgressChips, SlaBadge, UserChip } from '../../ui/domain';
import { firstAt, paymentsForInvoice, slaItems } from './_b/common';
import './_b/sales-b.css';

interface Stage { key: string; label: string; bar: string; match(o: Order): boolean; hint: string }
const monthOf = (iso: string) => fmtDate(iso).slice(3);
const STAGES: Stage[] = [
  { key: 'wait', label: 'Chờ duyệt', bar: 'bar-amber', match: o => o.status === 'Chờ duyệt', hint: 'TP KD / GĐ' },
  { key: 'appr', label: 'Đã duyệt – chờ lệnh', bar: 'bar-teal', match: o => o.status === 'Đã duyệt', hint: 'Điều độ' },
  { key: 'run', label: 'Đang thực hiện', bar: 'bar-blue', match: o => o.status === 'Đang thực hiện', hint: 'Điều độ' },
  { key: 'hold', label: 'Tạm giữ', bar: 'bar-violet', match: o => o.status === 'Tạm giữ', hint: 'NV KD + người duyệt' },
  { key: 'bill', label: 'Đã giao – chờ HĐ / thu', bar: 'bar-gray', match: o => o.status === 'Đã giao đủ' || o.status === 'Đóng thiếu', hint: 'KT bán hàng, KT công nợ' },
  { key: 'done', label: 'Hoàn tất (tháng này)', bar: 'bar-green', match: o => o.status === 'Hoàn tất' && monthOf(o.date) === monthOf(nowISO()), hint: 'Đã giao, HĐ, thu đủ' },
];

interface StepStat { label: string; target: string; samples: number[] }
function stepTimes(s: ErpState): StepStat[] {
  const appr: number[] = [], lxk: number[] = [], ship: number[] = [], bill: number[] = [], pay: number[] = [];
  for (const o of s.orders) {
    const a0 = firstAt(o.history, 'Nháp'), a1 = firstAt(o.history, 'Đã duyệt');
    if (a0 && a1) appr.push(minutesBetween(a0, a1));
    const rels = s.releases.filter(r => r.orderId === o.id && r.history[0]);
    if (a1 && rels.length) lxk.push(minutesBetween(a1, rels.map(r => r.history[0].at).sort()[0]));
  }
  for (const r of s.releases) {
    const x = firstAt(r.history, 'Đã xuất kho'), g = firstAt(r.history, 'Đã giao');
    if (x && g) ship.push(minutesBetween(x, g));
  }
  for (const i of s.invoices) {
    const issued = firstAt(i.history, 'Đã cấp mã');
    if (!issued) continue;
    const d = s.deliveries.find(x => i.deliveryIds.includes(x.id));
    const conf = d && firstAt(d.history, 'Đã xác nhận');
    if (conf) bill.push(Math.max(0, minutesBetween(conf, issued)));
    if (i.total > 0 && i.paid >= i.total) {
      const ps = paymentsForInvoice(s, i.id);
      if (ps.length) pay.push(minutesBetween(issued, ps[ps.length - 1].at));
    }
  }
  return [
    { label: 'Gửi đơn → đã duyệt', target: '30 phút nếu cần duyệt', samples: appr },
    { label: 'Đã duyệt → lên lệnh xuất', target: 'Trước 16:00 ngày trước ngày giao', samples: lxk },
    { label: 'Xuất kho → giao xong', target: 'Theo cự ly', samples: ship },
    { label: 'Giao xong → HĐ cấp mã', target: '2 giờ, trong ngày giao', samples: bill },
    { label: 'HĐ cấp mã → thu đủ', target: 'Theo kỳ hạn thanh toán', samples: pay },
  ];
}
const avg = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

export default function Pipeline() {
  const { state, tick } = useStore();
  void tick;
  const nav = useNavigate();
  const [stage, setStage] = useState<string>('wait');
  const [onlyOver, setOnlyOver] = useState<'over' | 'all'>('all');

  const stats = STAGES.map(st => {
    const os = state.orders.filter(st.match);
    return { st, orders: os, count: os.length, liters: os.reduce((a, o) => a + docLiters(o.lines), 0), value: os.reduce((a, o) => a + docAmount(o.lines), 0) };
  });
  const maxL = Math.max(1, ...stats.map(x => x.liters));
  const open = stats.filter(x => x.st.key !== 'done');
  const openCount = open.reduce((a, x) => a + x.count, 0);
  const openLiters = open.reduce((a, x) => a + x.liters, 0);
  const openValue = open.reduce((a, x) => a + x.value, 0);
  const sla = slaItems(state);
  const overdue = sla.filter(x => x.sla.overdue);
  const shownSla = onlyOver === 'over' ? overdue : sla;
  const steps = stepTimes(state);
  const maxStep = Math.max(1, ...steps.map(x => avg(x.samples)));
  const sel = stats.find(x => x.st.key === stage)!;

  const month = monthOf(nowISO());
  const byCust = new Map<string, { value: number; liters: number; orders: number }>();
  for (const o of state.orders) {
    if (monthOf(o.date) !== month || ['Nháp', 'Đã hủy'].includes(o.status)) continue;
    const e = byCust.get(o.customerId) ?? { value: 0, liters: 0, orders: 0 };
    e.value += docAmount(o.lines); e.liters += docLiters(o.lines); e.orders += 1;
    byCust.set(o.customerId, e);
  }
  const top = [...byCust].sort((a, b) => b[1].value - a[1].value).slice(0, 6);
  const maxTop = Math.max(1, ...top.map(t => t[1].value));

  return (
    <div className="content">
      <PageHead scr="SCR-14" title="Pipeline đơn hàng" sub={`Toàn bộ đơn bán buôn · tháng ${month}`} />
      <div className="grid c4" style={{ marginBottom: 16 }}>
        <Stat icon={<Gauge size={14} />} label="Đơn đang mở" value={openCount} unit="đơn" hint={`${num(openLiters)} L`} />
        <Stat label="Giá trị đang mở" value={vndShort(openValue)} hint="Tạm tính theo giá trên đơn" />
        <Stat icon={<AlarmClock size={14} />} label="Quá thời hạn xử lý" value={overdue.length} unit="việc" tone={overdue.length ? 'danger' : 'ok'} hint={`${sla.length} việc đang chờ có thời hạn`} />
        <Stat label="Hoàn tất tháng này" value={stats[5].count} unit="đơn" tone="ok" hint={`${num(stats[5].liters)} L · ${vndShort(stats[5].value)}`} />
      </div>

      <div className="od-grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) 400px' }}>
        <div className="col">
          <Card title="Số đơn và lít theo trạng thái" actions={<span className="xs muted">Bấm một dòng để xem đơn</span>}>
            {stats.map(x => (
              <div key={x.st.key} className="funnel-row click" onClick={() => setStage(x.st.key)} style={stage === x.st.key ? { background: 'var(--accent-soft)' } : undefined}>
                <div><div className="strong small">{x.st.label}</div><div className="xs muted">{x.st.hint}</div></div>
                <div className="funnel-bar" title={`${num(x.liters)} L`}><span className={x.st.bar} style={{ width: `${(x.liters / maxL) * 100}%` }} /></div>
                <div className="small" style={{ textAlign: 'right' }}><b>{x.count} đơn</b> · {num(x.liters)} L<div className="xs muted">{vndShort(x.value)}</div></div>
              </div>
            ))}
          </Card>

          <Card title={`${sel.st.label} (${sel.count})`} tight>
            {sel.orders.length === 0 ? <Empty title="Không có đơn" /> : (
              <div className="tw">
                <table className="t">
                  <thead><tr><th>Số đơn</th><th>Khách</th><th>NV KD</th><th>Giao</th><th className="num">Lít</th><th className="num">Giá trị</th><th>Tiến độ</th></tr></thead>
                  <tbody>{sel.orders.map(o => (
                    <tr key={o.id} className="click" onClick={() => nav(`/orders/${o.id}`)}>
                      <td><Link to={`/orders/${o.id}`} className="mono strong">{o.no}</Link></td>
                      <td>{customer(state, o.customerId).short}</td>
                      <td><UserChip id={o.salesRepId} /></td>
                      <td className="nowrap small">{fmtDate(o.deliveryDate)} {o.deliveryWindow}</td>
                      <td className="num">{num(docLiters(o.lines))}</td>
                      <td className="num">{vnd(docAmount(o.lines))}</td>
                      <td><OrderProgressChips order={o} compact /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Việc đang chờ có thời hạn xử lý" icon={<AlarmClock size={16} />} tight
            actions={<Seg<'over' | 'all'> value={onlyOver} onChange={setOnlyOver} options={[{ key: 'all', label: `Tất cả (${sla.length})` }, { key: 'over', label: `Quá hạn (${overdue.length})` }]} />}>
            {shownSla.length === 0 ? <Empty title="Không có việc quá hạn" /> : (
              <div className="tw">
                <table className="t">
                  <thead><tr><th>Điểm chờ</th><th>Chứng từ</th><th>Khách</th><th>Người giữ</th><th>Thời hạn</th><th>Báo lên</th></tr></thead>
                  <tbody>{shownSla.map(x => (
                    <tr key={x.key + x.kind} className="click" onClick={() => nav(x.link)}>
                      <td className="small">{x.kind}</td>
                      <td><span className="mono small strong">{x.doc}</span></td>
                      <td className="small">{x.customer ?? '—'}</td>
                      <td className="small">{x.sla.holder}</td>
                      <td><SlaBadge sla={x.sla} /></td>
                      <td className="small">{x.sla.overdue ? (x.sla.escalated ? <Pill tone="red" size="sm">Đã báo {x.escalateTo}</Pill> : <span className="warn-text">Đã nhắc người giữ</span>) : <span className="muted">{x.escalateTo}</span>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            <div className="card-b xs muted">Quá thời hạn thì nhắc người giữ; quá gấp đôi thời hạn thì báo cấp trên <span className="rule">4.5</span></div>
          </Card>
        </div>

        <div className="col">
          <Card title="Thời gian trung bình mỗi bước" icon={<Timer size={16} />}>
            <div className="col gap12">
              {steps.map(x => {
                const a = avg(x.samples);
                return (
                  <div key={x.label}>
                    <div className="row between small"><span className="strong">{x.label}</span><span className="num">{x.samples.length ? duration(a) : '—'}</span></div>
                    <div className="hbar mt4"><span style={{ width: `${(a / maxStep) * 100}%` }} /></div>
                    <div className="xs muted mt4">Mục tiêu: {x.target} · {x.samples.length} mẫu</div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card title={`Khách lớn tháng ${month}`} icon={<Trophy size={16} />}>
            {top.length === 0 ? <Empty title="Chưa có đơn trong tháng" /> : (
              <div className="col gap12">
                {top.map(([cid, v]) => (
                  <div key={cid}>
                    <div className="row between small"><Link to={`/debts/${cid}`} className="strong">{customer(state, cid).short}</Link><span>{vndShort(v.value)}</span></div>
                    <div className="hbar mt4"><span style={{ width: `${(v.value / maxTop) * 100}%` }} /></div>
                    <div className="xs muted mt4">{v.orders} đơn · {num(v.liters)} L</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
