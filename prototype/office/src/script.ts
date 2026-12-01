// Nhật ký phiên Claude Code của agent cho từng loại việc (mô phỏng, hiện dần theo tiến độ).
import { vndShort } from '@shared';
import type { Task } from './engine';
import type { AgentConfig } from './engine';
import { agentDef, type Kind } from './data';

export type LineKind = 'prompt' | 'tool' | 'out' | 'say' | 'ask' | 'fb' | 'sys' | 'err';
export interface Line { k: LineKind; s: string }

const L = (k: LineKind, s: string): Line => ({ k, s });
const num = (n?: number) => (n ?? 0).toLocaleString('vi-VN');

function steps(t: Task): Line[] {
  const c = t.customer ?? 'khách';
  const ref = t.ref ?? t.id;
  const money = t.amount ? vndShort(t.amount) : '—';
  const lit = t.liters ? `${num(t.liters)} L` : '';
  const S: Record<Kind, Line[]> = {
    quote: [
      L('tool', `mcp__erp__get_customer(name: "${c}")`), L('out', 'Đại lý cấp 1 · vùng V1 · hạn mức còn đủ'),
      L('tool', `mcp__erp__price_quote(qty: ${t.liters ?? 8000}, period: "KG-2611-03")`), L('out', `Giá cơ sở 20.020 ₫/L · CK 150 ₫/L · tổng ${money}`),
      L('tool', `Write(bao-gia/${ref}.pdf)`), L('out', 'Đã ghi 1 trang, hiệu lực đến 15:00'),
      L('say', `Báo giá ${lit} cho ${c}: ${money}. Chưa gửi Zalo cho khách – chờ người duyệt.`),
    ],
    order: [
      L('tool', `mcp__erp__create_order(from_quote: "${ref}", window: "13:00–16:00")`), L('out', `Đơn nháp ${ref.replace('BG', 'DH')} · ${lit}`),
      L('tool', `mcp__erp__credit_exposure(customer: "${c}")`), L('out', t.needsGD ? 'Dư nợ dự kiến vượt hạn mức 12,4% → cấp duyệt cuối: GĐ' : 'Vượt hạn mức 4,8% → cần TP KD duyệt'),
      L('say', 'Đơn đã đủ thông tin, gửi đi duyệt sau khi người phụ trách xác nhận.'),
    ],
    approve_tp: [
      L('tool', `mcp__erp__get_order(no: "${ref}")`), L('out', `${c} · ${lit} · ${money}`),
      L('tool', `mcp__erp__credit_exposure(customer: "${c}")`), L('out', t.detail || 'Vượt hạn mức 5,2% · không có HĐ quá hạn'),
      L('say', t.needsGD ? 'Đồng ý ở cấp TP KD, chuyển GĐ quyết định cuối (vượt ngưỡng 10%).' : 'Đề xuất DUYỆT, điều kiện: thu 30% trước khi xuất kho.'),
    ],
    approve_gd: [
      L('tool', `mcp__erp__get_order(no: "${ref}")`), L('out', `${c} · ${money} · đề xuất của TP KD kèm theo`),
      L('tool', `mcp__erp__credit_exposure(customer: "${c}", history: "3m")`), L('out', 'Thanh toán 3 tháng: đúng hạn 82% · quá hạn trung bình 9 ngày'),
      L('say', 'Đề xuất DUYỆT có điều kiện: khách chuyển 500 tr trước 16:00, khóa bán nếu trễ.'),
    ],
    lxk: [
      L('tool', 'mcp__erp__list_vehicles(warehouse: "KHO1", date: "26/11")'), L('out', '3 xe trống · 51C-678.90 (4 ngăn, 20.000 L)'),
      L('tool', 'mcp__erp__check_driver(code: "TX-0127")'), L('out', 'Chứng chỉ PCCC còn hạn · đang trong ca'),
      L('tool', `mcp__erp__create_release(order: "${ref}", compartments: [1,2])`), L('out', `LXK mới · ${lit} · ngăn 1–2, không vượt dung tích`),
      L('say', 'Đã ghép chuyến, giờ xuất dự kiến 12:30.'),
    ],
    export: [
      L('tool', `mcp__erp__get_release(no: "${ref}")`), L('out', `${lit} · xe 51C-678.90`),
      L('tool', 'mcp__erp__record_meter(temp: 31.2, density: 838.4)'), L('out', 'VCF 0,9871 → L15 khớp dung sai ±0,2%'),
      L('tool', 'mcp__erp__seal_valve(seal: "NB-448812")'), L('out', 'Đã niêm phong 2 van'),
      L('say', 'Sẵn sàng xác nhận xuất kho, chờ người duyệt ký phiếu.'),
    ],
    deliver: [
      L('tool', `mcp__erp__get_trip(no: "${ref}")`), L('out', `Điểm giao: ${c}`),
      L('tool', 'mcp__erp__checkin_gps(lat: 10.70, lng: 106.73)'), L('out', 'Trong bán kính 120 m ✓'),
      L('tool', 'mcp__erp__sign_delivery(l15: "đo lại tại bồn khách")'), L('out', 'Khách đã ký · hao hụt 0,12% (trong định mức)'),
      L('say', 'Giao xong, phiếu giao nhận chờ xác nhận.'),
    ],
    invoice: [
      L('tool', `mcp__erp__draft_invoice(order: "${ref}")`), L('out', `HĐ nháp · ${money} · thuế GTGT 10%`),
      L('tool', 'mcp__erp__search(query: "MST khách")'), L('out', t.detail ? `Lỗi trước: ${t.detail} → đã sửa MST` : 'MST hợp lệ'),
      L('say', 'HĐ đúng số lượng PGN. Chờ người duyệt trước khi ký số gửi CQT.'),
    ],
    collect: [
      L('tool', 'mcp__bank__statement(account: "VCB-0071", since: "08:00")'), L('out', `Giao dịch ${ref} · ${money}`),
      L('tool', `mcp__erp__match_txn(ref: "${ref}")`), L('out', `Khớp ${c} theo FIFO: 2 HĐ mở`),
      L('say', 'Đề xuất phân bổ vào 2 HĐ cũ nhất. Chờ người duyệt trước khi hạch toán.'),
    ],
    hr_cert: [
      L('tool', `mcp__hrm__cert_status(staff: "${ref}")`), L('out', t.detail || 'Chứng chỉ sắp hết hạn'),
      L('tool', 'Write(nhan-su/de-nghi-gia-han.docx)'), L('out', 'Đề nghị đăng ký lớp PCCC ngày 02/12'),
      L('say', 'Đã tạo đề nghị gia hạn, tạm khóa gán chuyến cho tài xế đến khi có chứng chỉ mới.'),
    ],
    hr_recruit: [
      L('tool', 'mcp__hrm__list_staff(role: "TAIXE")'), L('out', '6 tài xế · 1 nghỉ phép · thiếu 2 người cho ca chiều'),
      L('tool', 'mcp__hrm__post_job(title: "Tài xế xe bồn hạng FC", qty: 2)'), L('out', 'Bản nháp tin tuyển dụng'),
      L('say', 'Tin tuyển dụng sẵn sàng đăng, chờ người duyệt nội dung lương.'),
    ],
    hr_payroll: [
      L('tool', 'mcp__hrm__timesheet(month: "11/2026")'), L('out', '17 nhân sự · 3 người thiếu công · 12 giờ tăng ca tài xế'),
      L('tool', 'Write(nhan-su/cham-cong-11.xlsx)'), L('out', 'Đã ghi bảng công'),
      L('say', 'Bảng công tháng 11 đã chốt nháp, chờ người duyệt.'),
    ],
    custom: [
      L('tool', `mcp__erp__search(query: "${t.title.slice(0, 40)}")`), L('out', 'Tìm thấy 4 chứng từ liên quan'),
      L('tool', 'Write(ghi-chu/ket-qua.md)'), L('out', 'Đã ghi kết quả'),
      L('say', 'Đã xử lý xong, chờ người duyệt.'),
    ],
  };
  return S[t.kind];
}

/** Toàn bộ dòng nhật ký và số dòng đang hiện theo tiến độ */
export function transcript(t: Task, cfg: AgentConfig): { lines: Line[]; shown: number } {
  const who = agentDef(t.assignee);
  const head: Line[] = [
    L('sys', `${t.real ? 'Claude Code thật' : 'mô phỏng'} · ${t.model ?? cfg.model} · effort ${cfg.effort} · ${who?.short ?? 'chưa giao'}`),
    L('prompt', `${t.title}${t.ref ? ` (${t.ref})` : ''}`),
  ];
  t.feedback.forEach((f, i) => { head.push(L('fb', `Người duyệt trả lại lần ${i + 1}: ${f}`)); });
  if (t.real) {
    const body = (t.live ?? []) as Line[];
    const tail: Line[] = t.runError ? [L('err', t.runError)] : t.status === 'review' ? [L('ask', 'Chờ bạn duyệt')] : t.status === 'done' ? [L('ask', 'Đã được duyệt ✓')] : [];
    if (t.status === 'doing' && !t.runId) tail.push(L('sys', 'Đang gửi việc cho runner…'));
    const lines = [...head, ...body, ...tail];
    return { lines, shown: lines.length };
  }
  if (t.rework) head.push(L('say', 'Đã hiểu, làm lại theo góp ý.'));
  const body = steps(t);
  const tail: Line[] = t.status === 'review' ? [L('ask', 'Chờ bạn duyệt')] : t.status === 'done' ? [L('ask', 'Đã được duyệt ✓')] : [];
  const lines = [...head, ...body, ...tail];
  const shown = t.status === 'todo' ? head.length : t.status === 'doing' ? head.length + Math.floor(t.progress * body.length) : lines.length;
  return { lines, shown };
}

/** Lệnh chạy agent bằng Claude Code ở chế độ headless */
export function cliOf(agentId: string, cfg: AgentConfig) {
  const builtins = cfg.tools.filter(t => !t.startsWith('mcp__'));
  return [
    `echo "$TASK" | claude -p \\`,
    `  --model ${cfg.model} --effort ${cfg.effort} \\`,
    `  --permission-mode ${cfg.permission} --permission-prompts none \\`,
    `  --restricted --strict-mcp-config --mcp-config .mcp-<phiên>.json \\`,
    `  --tools "${builtins.join(',')}" \\`,
    `  --allowedTools "${cfg.tools.join(',')}" \\`,
    `  --append-system-prompt "<chỉ dẫn vai trò của ${agentId}>" \\`,
    `  --max-budget-usd ${cfg.budgetUsd} \\`,
    `  --output-format stream-json --verbose --no-session-persistence`,
  ].join('\n');
}
