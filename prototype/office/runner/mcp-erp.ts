// MCP server (stdio) cho agent Claude Code: tra cứu dữ liệu ERP mẫu và GHI ĐỀ XUẤT.
// Không công cụ nào thay đổi dữ liệu ERP – thao tác ghi chỉ lưu đề xuất chờ người duyệt trong văn phòng agent.
// Chạy: tsx runner/mcp-erp.ts --ns erp|zalo|einvoice|bank|hrm
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import {
  activePeriod, byId, createSeed, discountFor, docAmount, driverIssues, exposure, fmtDate, matchTxn, overdueDays,
  overdueInvoices, invBalance, vehicleIssues, availableStock, type ErpState,
} from '../../shared/src/index.ts';

const ns = process.argv[process.argv.indexOf('--ns') + 1] ?? 'erp';
const AGENT = process.env.AGENT_ID ?? 'unknown';
const TASK = process.env.TASK_ID ?? '';
const RUN = process.env.RUN_ID ?? '';
const PROPOSALS = process.env.PROPOSALS_FILE ?? '';
const s: ErpState = createSeed();

// ---------- Tiện ích ----------
const norm = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
const money = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} ₫`;
function findCustomer(q?: string) {
  if (!q) return undefined;
  const k = norm(q);
  return s.customers.find(c => norm(c.code) === k || norm(c.short) === k)
    ?? s.customers.find(c => norm(c.name).includes(k) || norm(c.short).includes(k) || k.includes(norm(c.short)));
}
function findProduct(q?: string) {
  const k = norm(q ?? '');
  return s.products.find(p => norm(p.code) === k || norm(p.short) === k) ?? s.products.find(p => norm(p.name).includes(k) || norm(p.short).includes(k));
}
const pname = (id: string) => byId(s.products, id)?.short ?? id;
const cname = (id?: string) => (id ? byId(s.customers, id)?.short ?? id : '—');

type Json = Record<string, unknown>;
interface Tool { name: string; description: string; inputSchema: Json; run(a: Json): unknown }
const str = (d: string) => ({ type: 'string', description: d });
const obj = (props: Json, required: string[] = []) => ({ type: 'object', properties: props, required, additionalProperties: false });

let pseq = 0;
function propose(tool: string, a: Json) {
  pseq += 1;
  const id = `P-${RUN || 'X'}-${pseq}`;
  const rec = { id, at: new Date().toISOString(), agent: AGENT, task: TASK, run: RUN, tool: `${ns}.${tool}`, summary: String(a.summary ?? ''), doc: a.doc, details: a.details };
  if (PROPOSALS) appendFileSync(PROPOSALS, JSON.stringify(rec) + '\n', 'utf8');
  return { proposal: id, status: 'Đã ghi đề xuất – CHƯA có hiệu lực, chờ người duyệt trong văn phòng agent.', summary: rec.summary };
}
const proposal = (name: string, what: string): Tool => ({
  name,
  description: `Ghi ĐỀ XUẤT ${what}. Không thay đổi dữ liệu ERP; người duyệt sẽ quyết định. Mô tả đề xuất ngắn gọn, đủ số liệu.`,
  inputSchema: obj({ summary: str('Nội dung đề xuất, tiếng Việt, gồm số liệu chính'), doc: str('Số chứng từ liên quan (nếu có)'), details: { type: 'object', description: 'Số liệu chi tiết (tùy chọn)' } }, ['summary']),
  run: a => propose(name, a),
});

// ---------- Công cụ ----------
const ERP: Tool[] = [
  {
    name: 'search', description: 'Tìm khách hàng, báo giá, đơn, lệnh xuất, hóa đơn theo mã/tên/nội dung.',
    inputSchema: obj({ query: str('Từ khóa, ví dụ "Minh Phát" hoặc "DH-2611-00120"') }, ['query']),
    run: a => {
      const k = norm(String(a.query));
      const hit = (x: string) => norm(x).includes(k);
      return {
        customers: s.customers.filter(c => hit(c.name) || hit(c.code) || hit(c.short)).map(c => ({ code: c.code, name: c.name })).slice(0, 5),
        quotes: s.quotes.filter(q => hit(q.no) || hit(cname(q.customerId))).map(q => ({ no: q.no, customer: cname(q.customerId), status: q.status, amount: money(docAmount(q.lines)) })).slice(0, 5),
        orders: s.orders.filter(o => hit(o.no) || hit(cname(o.customerId))).map(o => ({ no: o.no, customer: cname(o.customerId), status: o.status, amount: money(docAmount(o.lines)) })).slice(0, 5),
        releases: s.releases.filter(r => hit(r.no) || hit(cname(r.customerId))).map(r => ({ no: r.no, customer: cname(r.customerId), status: r.status })).slice(0, 5),
        invoices: s.invoices.filter(i => hit(i.number ?? '') || hit(cname(i.customerId))).map(i => ({ number: i.number ?? 'nháp', customer: cname(i.customerId), status: i.status, total: money(i.total), balance: money(invBalance(i)) })).slice(0, 5),
      };
    },
  },
  {
    name: 'get_customer', description: 'Hồ sơ khách: loại, MST, hạn mức, kỳ hạn thanh toán, khóa bán, chiết khấu, điểm giao.',
    inputSchema: obj({ customer: str('Mã hoặc tên khách') }, ['customer']),
    run: a => {
      const c = findCustomer(String(a.customer));
      if (!c) return { error: 'Không tìm thấy khách' };
      return {
        code: c.code, name: c.name, type: c.type, taxCode: c.taxCode, creditLimit: money(c.creditLimit), paymentTermDays: c.paymentTermDays,
        prepaid: c.prepaid, salesLock: c.salesLock?.reason ?? null, discountPerLiter: Object.fromEntries(Object.entries(c.discountPolicy.perLiter).map(([p, v]) => [pname(p), v])),
        locations: c.locations.map(l => ({ name: l.name, region: l.region, address: l.address })),
      };
    },
  },
  {
    name: 'credit_exposure', description: 'Dư nợ dự kiến so với hạn mức (HM-R4) và các hóa đơn quá hạn của khách. Có thể cộng thêm giá trị đơn đang xét.',
    inputSchema: obj({ customer: str('Mã hoặc tên khách'), extra: { type: 'number', description: 'Giá trị đơn đang xét (đồng), nếu chưa có trong dữ liệu' } }, ['customer']),
    run: a => {
      const c = findCustomer(String(a.customer));
      if (!c) return { error: 'Không tìm thấy khách' };
      const e = exposure(s, c.id, { extra: Number(a.extra ?? 0) });
      return {
        limit: money(e.limit), projected: money(e.projected), available: money(e.available), over: money(e.over), overPct: `${e.overPct.toFixed(1)}%`,
        receivable: money(e.receivable), approvedUndelivered: money(e.approvedUndelivered), pending: money(e.pending),
        overdue: overdueInvoices(s, c.id).map(i => ({ number: i.number, due: fmtDate(i.dueDate), balance: money(invBalance(i)), days: overdueDays(i) })),
        rule: 'Vượt ≤10% và quá hạn ≤15 ngày: TP KD duyệt; vượt hơn: GĐ duyệt cuối.',
      };
    },
  },
  {
    name: 'price_quote', description: 'Tính giá bán theo kỳ giá điều hành đang hiệu lực, vùng giá và chiết khấu của khách.',
    inputSchema: obj({ product: str('Mặt hàng: RON95, E5, DO…'), qty: { type: 'number', description: 'Số lít' }, customer: str('Mã hoặc tên khách (tùy chọn)') }, ['product', 'qty']),
    run: a => {
      const p = findProduct(String(a.product));
      if (!p) return { error: `Không có mặt hàng "${a.product}". Có: ${s.products.map(x => x.short).join(', ')}` };
      const c = findCustomer(a.customer as string | undefined);
      const region = c?.locations[0]?.region ?? 'V1';
      const per = activePeriod(s);
      const base = per.base[p.id][region];
      const disc = c ? discountFor(c, p.id).value : 0;
      const qty = Number(a.qty);
      return { period: per.code, product: p.name, region, basePrice: money(base), discountPerLiter: disc, price: money(base - disc), qty, amount: money((base - disc) * qty), note: 'Giá đã gồm thuế; CK vượt 150 đ/L cần TP KD duyệt.' };
    },
  },
  {
    name: 'get_order', description: 'Chi tiết đơn hàng hoặc báo giá theo số (DH-… / BG-…): dòng hàng, trạng thái, yêu cầu duyệt.',
    inputSchema: obj({ no: str('Số đơn hoặc số báo giá') }, ['no']),
    run: a => {
      const no = String(a.no).trim();
      const o = s.orders.find(x => x.no === no) ?? s.quotes.find(x => x.no === no);
      if (!o) return { error: 'Không tìm thấy chứng từ' };
      const ap = s.approvals.find(x => x.docNo === no);
      return {
        no: o.no, customer: cname(o.customerId), status: o.status, amount: money(docAmount(o.lines)),
        lines: o.lines.map(l => ({ product: pname(l.productId), qty: l.qty, price: money(l.price), discount: l.discount, period: l.periodCode })),
        approval: ap ? { level: ap.currentLevel, finalLevel: ap.finalLevel, status: ap.status, violations: ap.violations.map(v => `${v.label}: ${v.detail}`) } : null,
      };
    },
  },
  {
    name: 'list_vehicles', description: 'Danh sách xe bồn, ngăn, giấy tờ và vướng mắc (LX-R3).',
    inputSchema: obj({}),
    run: () => s.vehicles.map(v => ({ plate: v.plate, model: v.model, compartments: v.compartments.map(c => `${c.no}:${c.capacity}L`).join(' '), issues: vehicleIssues(s, v).map(i => `${i.level}: ${i.text}`) })),
  },
  {
    name: 'check_driver', description: 'Kiểm tra tài xế: chứng chỉ, ca làm, chuyến đang chạy (LX-R4).',
    inputSchema: obj({ code: str('Mã tài xế, ví dụ TX-0127') }, ['code']),
    run: a => {
      const d = s.drivers.find(x => norm(x.code) === norm(String(a.code)) || norm(x.name).includes(norm(String(a.code))));
      if (!d) return { error: 'Không tìm thấy tài xế' };
      return { code: d.code, name: d.name, onShift: d.onShift, certs: d.certs.map(c => `${c.name} hết hạn ${fmtDate(c.expires)}`), issues: driverIssues(s, d).map(i => `${i.level}: ${i.text}`) };
    },
  },
  {
    name: 'get_release', description: 'Chi tiết lệnh xuất kho (LXK-…): dòng, ngăn, trạng thái, tồn khả dụng.',
    inputSchema: obj({ no: str('Số lệnh xuất') }, ['no']),
    run: a => {
      const r = s.releases.find(x => x.no === String(a.no).trim());
      if (!r) return { error: 'Không tìm thấy lệnh xuất' };
      return { no: r.no, customer: cname(r.customerId), status: r.status, warehouse: byId(s.warehouses, r.warehouseId)?.name, holdReason: r.holdReason ?? null,
        lines: r.lines.map(l => ({ product: pname(l.productId), qty: l.qty, compartments: l.compartments, availableL15: availableStock(s, r.warehouseId, l.productId, r.id) })) };
    },
  },
  {
    name: 'get_trip', description: 'Chuyến xe (CX-…): xe, tài xế, các lệnh xuất và điểm giao.',
    inputSchema: obj({ no: str('Số chuyến') }, ['no']),
    run: a => {
      const t = s.trips.find(x => x.no === String(a.no).trim());
      if (!t) return { error: 'Không tìm thấy chuyến' };
      return { no: t.no, status: t.status, vehicle: byId(s.vehicles, t.vehicleId)?.plate, driver: byId(s.drivers, t.driverId)?.name,
        releases: t.releaseIds.map(id => { const r = byId(s.releases, id)!; return { no: r.no, customer: cname(r.customerId), status: r.status }; }) };
    },
  },
  {
    name: 'get_delivery', description: 'Phiếu giao nhận (PGN-…): số đo, ý kiến khách, khiếu nại.',
    inputSchema: obj({ no: str('Số phiếu giao nhận') }, ['no']),
    run: a => {
      const d = s.deliveries.find(x => x.no === String(a.no).trim());
      if (!d) return { error: 'Không tìm thấy phiếu giao nhận' };
      return { no: d.no, customer: cname(d.customerId), status: d.status, opinion: d.opinion ?? null, complaint: d.complaint ?? null, gps: d.gps ?? null };
    },
  },
  {
    name: 'journal', description: '10 bút toán tự động gần nhất.', inputSchema: obj({}),
    run: () => s.journal.slice(-10).map(j => ({ at: fmtDate(j.at), event: j.event, doc: j.docNo, debit: j.debit, credit: j.credit, amount: money(j.amount) })),
  },
  {
    name: 'cash_book', description: 'Phiếu thu tiền mặt.', inputSchema: obj({}),
    run: () => s.receipts.map(r => ({ no: r.no, customer: cname(r.customerId), amount: money(r.amount), status: r.status })),
  },
  proposal('create_quote', 'lập/hoàn thiện báo giá'),
  proposal('create_order', 'tạo đơn hàng từ báo giá'),
  proposal('approve', 'duyệt chứng từ (kèm điều kiện)'),
  proposal('return_doc', 'trả lại chứng từ kèm lý do'),
  proposal('lock_customer', 'khóa bán khách hàng'),
  proposal('create_release', 'lập lệnh xuất kho, xếp ngăn'),
  proposal('assign_trip', 'gán xe và tài xế cho chuyến'),
  proposal('record_meter', 'ghi số đồng hồ, nhiệt độ, tỷ trọng'),
  proposal('seal_valve', 'niêm phong van'),
  proposal('confirm_export', 'xác nhận xuất kho'),
  proposal('checkin_gps', 'check-in tại điểm giao'),
  proposal('sign_delivery', 'chốt phiếu giao nhận'),
  proposal('draft_invoice', 'lập hóa đơn nháp'),
  proposal('match_txn', 'khớp giao dịch sao kê vào hóa đơn'),
  proposal('post_receipt', 'hạch toán phiếu thu'),
];
const BANK: Tool[] = [{
  name: 'statement', description: 'Giao dịch sao kê chưa hạch toán, kèm gợi ý khớp theo quy tắc 1–4.', inputSchema: obj({}),
  run: () => s.bankTxns.filter(t => ['Mới', 'Gợi ý', 'Chưa xác định'].includes(t.status)).map(t => {
    const m = matchTxn(s, t);
    return { ref: t.bankRef, from: t.fromName, content: t.content, amount: money(t.amount), suggestion: { rule: m.rule, customer: cname(m.customerId), status: m.status, reason: m.reason, allocations: m.allocations.map(x => ({ invoice: byId(s.invoices, x.invoiceId)?.number ?? x.invoiceId, amount: money(x.amount) })) } };
  }),
}];
const HRM: Tool[] = [
  {
    name: 'list_staff', description: 'Danh sách nhân sự theo vai trò (TAIXE, THUKHO, NVKD…).', inputSchema: obj({ role: str('Mã vai trò (tùy chọn)') }),
    run: a => s.users.filter(u => !a.role || u.role === String(a.role).toUpperCase()).map(u => ({ name: u.name, role: u.role, title: u.title })),
  },
  {
    name: 'cert_status', description: 'Chứng chỉ an toàn của tài xế theo mã (TX-…), hoặc tất cả khi bỏ trống.', inputSchema: obj({ code: str('Mã tài xế (tùy chọn)') }),
    run: a => s.drivers.filter(d => !a.code || norm(d.code) === norm(String(a.code))).map(d => ({ code: d.code, name: d.name, certs: d.certs.map(c => `${c.name}: ${fmtDate(c.expires)}`), issues: driverIssues(s, d).map(i => i.text) })),
  },
  {
    name: 'timesheet', description: 'Tổng hợp chấm công tháng (dữ liệu mẫu).', inputSchema: obj({ month: str('Tháng, ví dụ 11/2026') }),
    run: a => ({ month: a.month ?? '11/2026', staff: s.users.length, missingDays: [{ name: 'Lê Văn Thành', days: 2 }, { name: 'Ngô Thị Lan', days: 1 }], overtimeHours: { TAIXE: 12, THUKHO: 6 } }),
  },
  proposal('post_job', 'đăng tin tuyển dụng'),
];
const SERVERS: Record<string, Tool[]> = {
  erp: ERP, bank: BANK, hrm: HRM,
  zalo: [proposal('send', 'gửi tin Zalo cho khách (chưa gửi thật)')],
  einvoice: [proposal('issue', 'ký số và phát hành hóa đơn điện tử (chưa phát hành thật)')],
};
const tools = SERVERS[ns] ?? [];

// ---------- JSON-RPC qua stdio ----------
const send = (msg: Json) => process.stdout.write(JSON.stringify(msg) + '\n');
const rl = createInterface({ input: process.stdin });
rl.on('line', line => {
  if (!line.trim()) return;
  let m: { id?: number | string; method?: string; params?: Json };
  try { m = JSON.parse(line); } catch { return; }
  const { id, method, params } = m;
  if (id === undefined) return;   // thông báo, không cần trả lời
  try {
    switch (method) {
      case 'initialize':
        return send({ jsonrpc: '2.0', id, result: { protocolVersion: (params?.protocolVersion as string) ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: `vibeerp-${ns}`, version: '0.1.0' } } });
      case 'ping':
        return send({ jsonrpc: '2.0', id, result: {} });
      case 'tools/list':
        return send({ jsonrpc: '2.0', id, result: { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
      case 'tools/call': {
        const t = tools.find(x => x.name === params?.name);
        if (!t) return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `Không có công cụ ${String(params?.name)}` }], isError: true } });
        const out = t.run((params?.arguments as Json) ?? {});
        const isError = typeof out === 'object' && out !== null && 'error' in out;
        return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], isError } });
      }
      default:
        return send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Không hỗ trợ ${method}` } });
    }
  } catch (e) {
    send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `Lỗi: ${(e as Error).message}` }], isError: true } });
  }
});
