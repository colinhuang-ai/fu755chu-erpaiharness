// Tiện ích dùng chung cho SCR-01/02/03.
import { Lock, Trash2, Plus } from 'lucide-react';
import {
  belowCost, byId, discountFor, fmtDate, fmtTime, priceLine, PARAMS, product, userName,
  type Customer, type ErpState, type Order, type PricedLine, type Quote, type Region,
} from '@shared';
import { useStore } from '../../../store';
import { Button, NumInput } from '../../../ui/kit';

// ---------- Ngày giờ cho input ----------
/** ISO → 'YYYY-MM-DD' (giờ VN) */
export function ymd(iso: string) { const [d, m, y] = fmtDate(iso).split('/'); return `${y}-${m}-${d}`; }
/** 'YYYY-MM-DD' + 'HH:mm' → ISO +07:00 */
export function isoOf(date: string, hhmm: string) { return `${date}T${hhmm}:00+07:00`; }
/** ISO → giá trị cho <input type="datetime-local"> */
export function dtLocal(iso: string) { return `${ymd(iso)}T${fmtTime(iso)}`; }
export function fromDtLocal(v: string) { return `${v}:00+07:00`; }

export const WINDOWS = ['06:00–09:00', '07:00–11:00', '08:00–11:00', '11:00–14:00', '13:00–16:00', '14:00–17:00'];
export const PAYMENT_TERMS = ['Trả trước', 'Trả chậm 7 ngày', 'Trả chậm 15 ngày', 'Trả chậm 30 ngày'];
export const defaultTerm = (c: Customer) => (c.prepaid ? 'Trả trước' : `Trả chậm ${c.paymentTermDays} ngày`);

// ---------- Người đang giữ (bảng trạng thái §5.3, §6.3) ----------
export function orderHolder(s: ErpState, o: Order): string {
  switch (o.status) {
    case 'Nháp': case 'Bị trả lại': return userName(s, o.salesRepId);
    case 'Chờ duyệt': {
      const ap = o.approvalId ? byId(s.approvals, o.approvalId) : undefined;
      return ap?.currentLevel === 'GD' ? 'Giám đốc' : 'TP kinh doanh';
    }
    case 'Đã duyệt': case 'Đang thực hiện': return 'Điều độ';
    case 'Tạm giữ': return `${userName(s, o.salesRepId)} + người duyệt`;
    case 'Đã giao đủ': case 'Đóng thiếu': return 'KT bán hàng / KT công nợ';
    default: return '–';
  }
}
export function quoteHolder(s: ErpState, q: Quote): string {
  switch (q.status) {
    case 'Chờ duyệt': {
      const ap = s.approvals.find(a => a.docId === q.id && a.status === 'Chờ duyệt');
      return ap?.currentLevel === 'GD' ? 'Giám đốc' : 'TP kinh doanh';
    }
    case 'Nháp': case 'Đã duyệt': case 'Đã gửi': case 'Đã chốt': return userName(s, q.salesRepId);
    default: return '–';
  }
}

/** Gộp số lượng theo mặt hàng */
export function litersByProduct(lines: { productId: string; qty: number }[]) {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
  return [...m];
}

// ---------- Soạn dòng hàng ----------
export interface DraftLine { key: string; productId: string; qty: number; discount: number }
let k = 0;
export const newKey = () => `dl${Date.now().toString(36)}${k++}`;

export function priced(s: ErpState, lines: DraftLine[], region: Region): PricedLine[] {
  return lines.filter(l => l.productId).map(l => ({ id: l.key, ...priceLine(s, l.productId, region, l.discount, l.qty) }));
}

/** Bảng dòng hàng: giá cơ sở khóa (GIA-R1), CK sửa được với nguồn mặc định (GIA-R2), giá bán, thành tiền, thuế */
export function LineEditor({ lines, onChange, region, warehouseId, customer, extraInfo }: {
  lines: DraftLine[]; onChange(l: DraftLine[]): void; region: Region; warehouseId?: string; customer?: Customer;
  extraInfo?: (productId: string) => React.ReactNode;
}) {
  const { state } = useStore();
  const rows = priced(state, lines, region);
  const set = (key: string, patch: Partial<DraftLine>) => onChange(lines.map(l => (l.key === key ? { ...l, ...patch } : l)));
  const used = new Set(lines.map(l => l.productId));
  const total = rows.reduce((a, r) => a + r.qty * r.price, 0);
  const vat = rows.reduce((a, r) => { const p = product(state, r.productId); return a + (r.qty * r.price - (r.qty * r.price) / (1 + p.vatRate)); }, 0);
  return (
    <div className="sa-lines">
      <div className="sa-line head">
        <span>Mặt hàng</span><span className="num">Số lượng (L)</span><span className="num">Giá cơ sở</span><span className="num">Chiết khấu đ/L</span><span className="num">Giá bán</span><span className="num">Thành tiền</span><span />
      </div>
      {lines.map(l => {
        const r = rows.find(x => x.id === l.key);
        const def = customer ? discountFor(customer, l.productId) : undefined;
        const over = l.discount > PARAMS.discountLimit.NVKD;
        const below = r && warehouseId ? belowCost(state, r, warehouseId) : false;
        return (
          <div className="sa-line" key={l.key}>
            <div className="c-prod">
              <span className="cell-label">Mặt hàng</span>
              <select className="select" value={l.productId} onChange={e => {
                const pid = e.target.value;
                set(l.key, { productId: pid, discount: customer ? discountFor(customer, pid).value : 0 });
              }}>
                {state.products.map(p => <option key={p.id} value={p.id} disabled={p.id !== l.productId && used.has(p.id)}>{p.name}</option>)}
              </select>
              {extraInfo && <div className="sub">{extraInfo(l.productId)}</div>}
            </div>
            <div>
              <span className="cell-label">Số lượng (L)</span>
              <NumInput value={l.qty} onChange={v => set(l.key, { qty: Math.max(0, Math.round(v)) })} aria-label="Số lượng" />
            </div>
            <div>
              <span className="cell-label">Giá cơ sở</span>
              <div className="ro locked" title={`Lấy tự động từ kỳ ${r?.periodCode}, vùng ${region} – không sửa được`}><Lock size={12} />{r ? r.basePrice.toLocaleString('vi-VN') : '—'}</div>
              <div className="sub" style={{ textAlign: 'right' }}>{r?.periodCode} · {region}</div>
            </div>
            <div>
              <span className="cell-label">Chiết khấu đ/L</span>
              <NumInput value={l.discount} onChange={v => set(l.key, { discount: Math.max(0, Math.round(v)) })} className={over ? 'err' : ''} aria-label="Chiết khấu" />
              <div className="sub" title={def?.source}>
                {over ? <span className="warn-text">Vượt mức NV {PARAMS.discountLimit.NVKD} → {l.discount <= PARAMS.discountLimit.TPKD ? 'TP KD' : 'GĐ'} duyệt</span>
                  : def ? <>Mặc định {def.value} · {def.source}</> : null}
              </div>
            </div>
            <div>
              <span className="cell-label">Giá bán</span>
              <div className={`ro strong ${below ? 'danger-text' : ''}`}>{r ? r.price.toLocaleString('vi-VN') : '—'}</div>
              {below && <div className="sub danger-text" style={{ textAlign: 'right' }}>Dưới giá vốn</div>}
            </div>
            <div>
              <span className="cell-label">Thành tiền (gồm VAT)</span>
              <div className="ro strong">{r ? Math.round(r.qty * r.price).toLocaleString('vi-VN') : '—'}</div>
            </div>
            <div className="c-del">
              <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => onChange(lines.filter(x => x.key !== l.key))} disabled={lines.length <= 1} aria-label="Xóa dòng" />
            </div>
          </div>
        );
      })}
      <div className="row between wrap">
        <Button size="sm" icon={<Plus size={14} />} disabled={used.size >= state.products.length} onClick={() => {
          const p = state.products.find(x => !used.has(x.id))!;
          onChange([...lines, { key: newKey(), productId: p.id, qty: 0, discount: customer ? discountFor(customer, p.id).value : 0 }]);
        }}>Thêm mặt hàng</Button>
        <div className="sa-totals">
          <span className="muted">Tổng số lượng</span><span className="num">{rows.reduce((a, r) => a + r.qty, 0).toLocaleString('vi-VN')} L</span>
          <span className="muted">Trong đó thuế GTGT</span><span className="num">{Math.round(vat).toLocaleString('vi-VN')} ₫</span>
          <span className="strong">Tổng thanh toán (tạm tính)</span><span className="num strong">{Math.round(total).toLocaleString('vi-VN')} ₫</span>
        </div>
      </div>
    </div>
  );
}
