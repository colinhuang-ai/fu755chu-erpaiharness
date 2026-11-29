// Bút toán tự động (mục 12)
import { useState } from 'react';
import { BookOpenText, Info, Search } from 'lucide-react';
import { fmtDateTime, vnd } from '@shared';
import { useStore } from '../../store';
import { PageHead } from '../../ui/PageHead';
import { Card, Empty, Stat } from '../../ui/kit';
import './acc.css';

const MAPPING: [string, string, string, string][] = [
  ['LXK Đã xuất kho (giao bằng xe công ty)', '157 Hàng gửi đi bán', '156 Hàng hóa (kho xuất)', 'L15 thực xuất × giá vốn bình quân'],
  ['PGN Đã xác nhận', '632 Giá vốn hàng bán', '157', 'L15 giao × giá vốn bình quân'],
  ['Hao hụt vận chuyển trong định mức', '632', '157', 'L15 hao hụt × giá vốn'],
  ['Hao hụt vượt định mức, lỗi cá nhân (biên bản đã duyệt)', '1388 Phải thu khác (người lao động)', '157', 'Theo biên bản'],
  ['Hao hụt vượt định mức, không xác định lỗi', '632 hoặc 811 theo quy chế', '157', 'Theo biên bản'],
  ['Hàng quay về kho (E04)', '156', '157', 'L15 nhập lại × giá vốn lúc xuất'],
  ['Khách nhận tại kho, PGN Đã xác nhận', '632', '156', 'L15 xuất × giá vốn'],
  ['Hóa đơn Đã cấp mã', '131 Phải thu khách hàng', '511 Doanh thu; 33311 Thuế GTGT đầu ra', 'Theo hóa đơn'],
  ['Hóa đơn điều chỉnh giảm', '511; 33311', '131', 'Theo hóa đơn điều chỉnh'],
  ['Thu chuyển khoản', '112 Tiền gửi ngân hàng', '131', 'Theo phân bổ'],
  ['Thu tiền mặt', '111 Tiền mặt', '131', 'Theo phiếu thu'],
  ['Khách trả trước, tiền thừa', '111 / 112', '131 (số dư Có chi tiết khách)', 'Phần chưa phân bổ'],
];

const accounts = (s: string) => s.split(/[;,]/).map(x => x.trim().split(/[\s(]/)[0]).filter(Boolean);

export default function Journal() {
  const { state } = useStore();
  const [event, setEvent] = useState('');
  const [acc, setAcc] = useState('');
  const [q, setQ] = useState('');
  const events = [...new Set(state.journal.map(j => j.event))].sort();
  const allAcc = [...new Set(state.journal.flatMap(j => [...accounts(j.debit), ...accounts(j.credit)]))].sort();
  const rows = [...state.journal]
    .filter(j => !event || j.event === event)
    .filter(j => !acc || accounts(j.debit).includes(acc) || accounts(j.credit).includes(acc))
    .filter(j => !q.trim() || j.docNo.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => b.at.localeCompare(a.at));
  const total = rows.reduce((a, j) => a + j.amount, 0);
  const debitAcc = acc ? rows.filter(j => accounts(j.debit).includes(acc)).reduce((a, j) => a + j.amount, 0) : 0;
  const creditAcc = acc ? rows.filter(j => accounts(j.credit).includes(acc)).reduce((a, j) => a + j.amount, 0) : 0;

  return (
    <div className="content">
      <PageHead scr="Mục 12" title="Bút toán tự động" sub="Xuất kho, giao hàng, hóa đơn, thu tiền đều tự sinh bút toán – kế toán không nhập lại chứng từ (BR-TC-03)." />
      <div className="grid c4">
        <Stat label="Số bút toán" value={rows.length} icon={<BookOpenText size={14} />} hint={event || acc ? 'Theo bộ lọc' : 'Toàn bộ'} />
        <Stat label="Tổng giá trị" value={vnd(total)} />
        <Stat label={acc ? `Phát sinh Nợ TK ${acc}` : 'Phát sinh Nợ'} value={acc ? vnd(debitAcc) : '—'} hint={acc ? undefined : 'Chọn tài khoản để xem'} />
        <Stat label={acc ? `Phát sinh Có TK ${acc}` : 'Phát sinh Có'} value={acc ? vnd(creditAcc) : '—'} />
      </div>

      <div className="row wrap gap8 mt16" style={{ marginBottom: 12 }}>
        <select className="select" style={{ width: 280 }} value={event} onChange={e => setEvent(e.target.value)} aria-label="Lọc theo sự kiện">
          <option value="">Mọi sự kiện</option>
          {events.map(e => <option key={e}>{e}</option>)}
        </select>
        <select className="select" style={{ width: 180 }} value={acc} onChange={e => setAcc(e.target.value)} aria-label="Lọc theo tài khoản">
          <option value="">Mọi tài khoản</option>
          {allAcc.map(a => <option key={a} value={a}>TK {a}</option>)}
        </select>
        <div className="search" style={{ width: 260 }}><Search size={15} /><input className="input" placeholder="Tìm số chứng từ…" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>

      <Card tight>
        {rows.length === 0 ? <Empty title="Không có bút toán" /> : (
          <div className="tw" style={{ maxHeight: 520 }}>
            <table className="t">
              <thead><tr><th>Thời điểm</th><th>Sự kiện</th><th>Chứng từ</th><th>Nợ</th><th>Có</th><th className="num">Số tiền</th></tr></thead>
              <tbody>
                {rows.map(j => (
                  <tr key={j.id}>
                    <td className="nowrap small">{fmtDateTime(j.at)}</td>
                    <td>{j.event}</td>
                    <td className="mono small">{j.docNo}</td>
                    <td className="mono">{j.debit}</td>
                    <td className="mono">{j.credit}</td>
                    <td className={`num ${j.amount < 0 ? 'danger-text' : ''}`}>{vnd(j.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={5}>Cộng</td><td className="num">{vnd(total)}</td></tr></tfoot>
            </table>
          </div>
        )}
      </Card>

      <div className="mt16">
        <Card title="Bảng quy tắc hạch toán (đề xuất)" icon={<Info size={16} />}>
          <div className="small muted" style={{ marginBottom: 10 }}>
            Tài khoản dưới đây là đề xuất để thảo luận; Kế toán trưởng xác nhận lại theo chế độ kế toán đang áp dụng. Mọi bút toán chi tiết theo đơn vị hạch toán, kho, mặt hàng, khách hàng (BR-TC-02). Không ghi vào kỳ đã khóa sổ (<span className="rule">NK-R4</span>).
          </div>
          <div className="tw">
            <table className="t">
              <thead><tr><th>Sự kiện</th><th>Nợ</th><th>Có</th><th>Giá trị</th></tr></thead>
              <tbody>{MAPPING.map(m => <tr key={m[0]}><td>{m[0]}</td><td className="mono small">{m[1]}</td><td className="mono small">{m[2]}</td><td className="small muted">{m[3]}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
