// Văn phòng agent: sơ đồ phòng, danh sách agent (mỗi agent là một phiên Claude Code), model, loại việc.

export const T = 16;   // cạnh 1 ô (đơn vị SVG)
export const W = 48;   // số cột
export const H = 28;   // số hàng

// ---------- Phòng ----------
export type RoomId = 'gd' | 'sales' | 'acc' | 'hr' | 'dispatch' | 'pantry' | 'kho' | 'yard';
export type Floor = 'wood' | 'carpet' | 'tile' | 'grass' | 'concrete' | 'asphalt' | 'checker' | 'navy';
export interface Room {
  id: RoomId; name: string; short: string;
  x0: number; y0: number; x1: number; y1: number;   // khung ngoài (gồm tường), tính theo ô
  floor: Floor;
  doors: [number, number][];
}
export const ROOMS: Room[] = [
  { id: 'gd', name: 'Ban Giám đốc', short: 'BGĐ', x0: 0, y0: 0, x1: 11, y1: 11, floor: 'wood', doors: [[5, 11], [6, 11]] },
  { id: 'sales', name: 'Phòng Kinh doanh', short: 'KD', x0: 11, y0: 0, x1: 27, y1: 11, floor: 'carpet', doors: [[18, 11], [19, 11]] },
  { id: 'acc', name: 'Phòng Kế toán', short: 'KT', x0: 27, y0: 0, x1: 38, y1: 11, floor: 'tile', doors: [[32, 11], [33, 11]] },
  { id: 'hr', name: 'Phòng Nhân sự', short: 'NS', x0: 38, y0: 0, x1: 47, y1: 11, floor: 'grass', doors: [[42, 11], [43, 11]] },
  { id: 'dispatch', name: 'Điều độ', short: 'ĐĐ', x0: 0, y0: 15, x1: 11, y1: 27, floor: 'navy', doors: [[5, 15], [6, 15]] },
  { id: 'pantry', name: 'Pantry', short: 'Cà phê', x0: 11, y0: 15, x1: 20, y1: 27, floor: 'checker', doors: [[15, 15], [16, 15]] },
  { id: 'kho', name: 'Kho xăng dầu', short: 'Kho', x0: 20, y0: 15, x1: 34, y1: 27, floor: 'concrete', doors: [[26, 15], [27, 15], [28, 15]] },
  { id: 'yard', name: 'Bãi xe bồn', short: 'Bãi xe', x0: 34, y0: 15, x1: 47, y1: 27, floor: 'asphalt', doors: [[40, 15], [41, 15], [42, 15]] },
];
export const roomById = (id: RoomId) => ROOMS.find(r => r.id === id)!;

// ---------- Đồ đạc ----------
export type DecorKind =
  | 'plant' | 'shelf' | 'sofa' | 'meeting' | 'cooler' | 'printer' | 'cabinet' | 'safe' | 'coffee' | 'fridge'
  | 'table' | 'tank' | 'truck' | 'pallet' | 'rack' | 'board' | 'screen' | 'lane';
export interface Decor { kind: DecorKind; x: number; y: number; w: number; h: number; block?: boolean; color?: string; label?: string }
export const DECOR: Decor[] = [
  // Ban Giám đốc
  { kind: 'shelf', x: 1, y: 1, w: 3, h: 1, block: true },
  { kind: 'plant', x: 10, y: 1, w: 1, h: 1, block: true },
  { kind: 'meeting', x: 2, y: 7, w: 4, h: 2, block: true },
  { kind: 'sofa', x: 8, y: 9, w: 2, h: 1, block: true },
  // Kinh doanh
  { kind: 'board', x: 13, y: 0, w: 4, h: 1, label: 'KG-2611-03' },
  { kind: 'plant', x: 12, y: 1, w: 1, h: 1, block: true },
  { kind: 'cooler', x: 26, y: 1, w: 1, h: 1, block: true },
  { kind: 'printer', x: 21, y: 8, w: 2, h: 1, block: true },
  { kind: 'plant', x: 12, y: 10, w: 1, h: 1, block: true },
  // Kế toán
  { kind: 'cabinet', x: 28, y: 1, w: 2, h: 1, block: true },
  { kind: 'plant', x: 37, y: 1, w: 1, h: 1, block: true },
  { kind: 'safe', x: 37, y: 7, w: 1, h: 1, block: true },
  { kind: 'cabinet', x: 28, y: 9, w: 2, h: 1, block: true },
  // Nhân sự
  { kind: 'shelf', x: 39, y: 1, w: 2, h: 1, block: true },
  { kind: 'plant', x: 46, y: 1, w: 1, h: 1, block: true },
  { kind: 'meeting', x: 40, y: 8, w: 3, h: 2, block: true },
  { kind: 'plant', x: 46, y: 10, w: 1, h: 1, block: true },
  // Hành lang
  { kind: 'plant', x: 1, y: 12, w: 1, h: 1, block: true },
  { kind: 'plant', x: 46, y: 12, w: 1, h: 1, block: true },
  // Điều độ
  { kind: 'screen', x: 1, y: 15, w: 3, h: 1, label: 'GPS' },
  { kind: 'screen', x: 8, y: 15, w: 3, h: 1, label: 'CX' },
  { kind: 'rack', x: 10, y: 17, w: 1, h: 2, block: true },
  { kind: 'plant', x: 1, y: 26, w: 1, h: 1, block: true },
  { kind: 'table', x: 3, y: 23, w: 4, h: 2, block: true },
  // Pantry
  { kind: 'coffee', x: 12, y: 16, w: 1, h: 1, block: true },
  { kind: 'fridge', x: 13, y: 16, w: 1, h: 1, block: true },
  { kind: 'plant', x: 19, y: 16, w: 1, h: 1, block: true },
  { kind: 'table', x: 15, y: 20, w: 2, h: 2, block: true },
  { kind: 'sofa', x: 12, y: 25, w: 3, h: 1, block: true },
  // Kho
  { kind: 'tank', x: 22, y: 22, w: 2, h: 2, block: true, color: '#e9b949', label: 'RON95' },
  { kind: 'tank', x: 25, y: 22, w: 2, h: 2, block: true, color: '#58a55c', label: 'E5' },
  { kind: 'tank', x: 28, y: 22, w: 2, h: 2, block: true, color: '#c8553d', label: 'DO' },
  { kind: 'tank', x: 31, y: 22, w: 2, h: 2, block: true, color: '#6b7fd7', label: 'DO' },
  { kind: 'pallet', x: 32, y: 17, w: 1, h: 1, block: true },
  { kind: 'pallet', x: 33, y: 17, w: 1, h: 1, block: true },
  // Bãi xe
  { kind: 'lane', x: 35, y: 24, w: 12, h: 1 },
  { kind: 'truck', x: 36, y: 20, w: 3, h: 2, block: true, label: '51C-678.90' },
  { kind: 'truck', x: 42, y: 20, w: 3, h: 2, block: true, label: '51D-123.45' },
];

// ---------- Agent ----------
export type Dept = 'GD' | 'TPKD' | 'NVKD' | 'KTT' | 'KTBH' | 'KTCN' | 'THUQUY' | 'HR' | 'DIEUDO' | 'THUKHO' | 'TAIXE';
export interface Look {
  skin: string; hair: string; shirt: string; pants: string;
  hat?: 'hardhat' | 'cap'; capColor?: string; tie?: string; glasses?: boolean; headset?: boolean; longHair?: boolean;
}
export interface AgentDef {
  id: string; name: string; short: string; title: string; dept: Dept; room: RoomId;
  seat: [number, number]; look: Look; warehouseId?: string; deskless?: boolean;
}
export const AGENTS: AgentDef[] = [
  { id: 'u-hung', name: 'Phạm Quốc Hùng', short: 'Hùng', title: 'Giám đốc', dept: 'GD', room: 'gd', seat: [5, 4],
    look: { skin: '#f1c7a3', hair: '#3b2a20', shirt: '#2b2d42', pants: '#1f2033', tie: '#d62828' } },
  { id: 'u-khoa', name: 'Lê Minh Khoa', short: 'Khoa', title: 'TP Kinh doanh', dept: 'TPKD', room: 'sales', seat: [24, 4],
    look: { skin: '#e8b68f', hair: '#1d1d1d', shirt: '#dfe7f2', pants: '#2f3b52', tie: '#2563eb' } },
  { id: 'u-an', name: 'Nguyễn Văn An', short: 'An', title: 'NV Kinh doanh', dept: 'NVKD', room: 'sales', seat: [14, 4],
    look: { skin: '#f1c7a3', hair: '#2b1d14', shirt: '#3fa7d6', pants: '#34405a' } },
  { id: 'u-bich', name: 'Trần Thị Bích', short: 'Bích', title: 'NV Kinh doanh', dept: 'NVKD', room: 'sales', seat: [18, 4],
    look: { skin: '#f6d2b5', hair: '#5a2e1b', shirt: '#f28482', pants: '#3d3a4b', longHair: true } },
  { id: 'u-mai', name: 'Bùi Thanh Mai', short: 'Mai', title: 'Kế toán trưởng', dept: 'KTT', room: 'acc', seat: [35, 3],
    look: { skin: '#f1c7a3', hair: '#1d1d1d', shirt: '#7b5ea7', pants: '#2d2a3a', glasses: true, longHair: true } },
  { id: 'u-ha', name: 'Hoàng Thu Hà', short: 'Hà', title: 'KT bán hàng', dept: 'KTBH', room: 'acc', seat: [29, 4],
    look: { skin: '#f6d2b5', hair: '#3b2a20', shirt: '#43aa8b', pants: '#2f3e46', longHair: true } },
  { id: 'u-lan', name: 'Ngô Thị Lan', short: 'Lan', title: 'KT công nợ', dept: 'KTCN', room: 'acc', seat: [32, 4],
    look: { skin: '#e8b68f', hair: '#2b1d14', shirt: '#f9c74f', pants: '#3a3a3a', glasses: true, longHair: true } },
  { id: 'u-nga', name: 'Lý Thanh Nga', short: 'Nga', title: 'Thủ quỹ', dept: 'THUQUY', room: 'acc', seat: [35, 7],
    look: { skin: '#f1c7a3', hair: '#4a2c2a', shirt: '#f3722c', pants: '#2b2b2b', longHair: true } },
  { id: 'hr-trang', name: 'Trịnh Thu Trang', short: 'Trang', title: 'TP Nhân sự', dept: 'HR', room: 'hr', seat: [41, 4],
    look: { skin: '#f6d2b5', hair: '#1d1d1d', shirt: '#90be6d', pants: '#344e41', longHair: true, glasses: true } },
  { id: 'hr-huy', name: 'Đinh Gia Huy', short: 'Huy', title: 'NV C&B', dept: 'HR', room: 'hr', seat: [44, 5],
    look: { skin: '#e8b68f', hair: '#3b2a20', shirt: '#577590', pants: '#2a2a3a' } },
  { id: 'u-tam', name: 'Võ Thanh Tâm', short: 'Tâm', title: 'Điều độ', dept: 'DIEUDO', room: 'dispatch', seat: [5, 19],
    look: { skin: '#e8b68f', hair: '#1d1d1d', shirt: '#4d908e', pants: '#25324a', headset: true } },
  { id: 'u-luc', name: 'Đỗ Văn Lực', short: 'Lực', title: 'Thủ kho Nhà Bè', dept: 'THUKHO', room: 'kho', seat: [23, 18], warehouseId: 'w1',
    look: { skin: '#d9a37e', hair: '#1d1d1d', shirt: '#f8961e', pants: '#3b4252', hat: 'hardhat' } },
  { id: 'u-son', name: 'Mai Hoàng Sơn', short: 'Sơn', title: 'Thủ kho Long Bình', dept: 'THUKHO', room: 'kho', seat: [30, 18], warehouseId: 'w2',
    look: { skin: '#e8b68f', hair: '#2b1d14', shirt: '#f8961e', pants: '#2e3440', hat: 'hardhat' } },
  { id: 'u-tx127', name: 'Nguyễn Văn Hải', short: 'Hải', title: 'Tài xế TX-0127', dept: 'TAIXE', room: 'yard', seat: [37, 18], deskless: true,
    look: { skin: '#d9a37e', hair: '#1d1d1d', shirt: '#277da1', pants: '#1f2a3a', hat: 'cap', capColor: '#e63946' } },
  { id: 'u-tx145', name: 'Trần Quốc Bảo', short: 'Bảo', title: 'Tài xế TX-0145', dept: 'TAIXE', room: 'yard', seat: [43, 18], deskless: true,
    look: { skin: '#e8b68f', hair: '#2b1d14', shirt: '#277da1', pants: '#1f2a3a', hat: 'cap', capColor: '#2a9d8f' } },
];
export const agentDef = (id?: string) => AGENTS.find(a => a.id === id);

export const DEPT_LABEL: Record<Dept, string> = {
  GD: 'Giám đốc', TPKD: 'TP Kinh doanh', NVKD: 'NV Kinh doanh', KTT: 'Kế toán trưởng', KTBH: 'KT bán hàng', KTCN: 'KT công nợ',
  THUQUY: 'Thủ quỹ', HR: 'Nhân sự', DIEUDO: 'Điều độ', THUKHO: 'Thủ kho', TAIXE: 'Tài xế',
};

/** Góc pantry nơi agent rảnh ra uống cà phê */
export const COFFEE_SPOTS: [number, number][] = [[12, 17], [13, 17], [14, 17], [17, 18], [18, 22]];

// ---------- Model (Claude) ----------
export type ModelId = 'claude-haiku-5-5' | 'claude-sonnet-5-5' | 'claude-opus-5-5' | 'claude-fable-5-2';
export interface ModelInfo { id: ModelId; name: string; tier: string; inPrice: number; outPrice: number; speed: number; color: string; note: string }
/** Giá $/1M token theo bảng giá Claude API (cập nhật 11/2026) */
export const MODELS: ModelInfo[] = [
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', tier: 'Nhanh, rẻ', inPrice: 0.1, outPrice: 0.5, speed: 1.9, color: '#5ad1a0', note: 'Việc lặp lại, nhập liệu, tra cứu' },
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', tier: 'Cân bằng', inPrice: 2, outPrice: 10, speed: 1.35, color: '#6fb6ff', note: 'Việc hằng ngày, nhiều bước' },
  { id: 'claude-opus-5-5', name: 'Opus 5.5', tier: 'Mặc định', inPrice: 4, outPrice: 20, speed: 1, color: '#f4a259', note: 'Phán đoán, duyệt, tối ưu' },
  { id: 'claude-fable-5-2', name: 'Fable 5.2', tier: 'Mạnh nhất', inPrice: 8, outPrice: 40, speed: 0.8, color: '#d77bff', note: 'Bài toán khó, chuỗi dài' },
];
export const modelInfo = (id: ModelId) => MODELS.find(m => m.id === id) ?? MODELS[2];

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export const EFFORTS: { id: Effort; label: string; speed: number; tokens: number }[] = [
  { id: 'low', label: 'low', speed: 1.35, tokens: 0.6 },
  { id: 'medium', label: 'medium', speed: 1, tokens: 1 },
  { id: 'high', label: 'high', speed: 0.85, tokens: 1.35 },
  { id: 'xhigh', label: 'xhigh', speed: 0.72, tokens: 1.7 },
  { id: 'max', label: 'max', speed: 0.6, tokens: 2.2 },
];
export const effortInfo = (id: Effort) => EFFORTS.find(e => e.id === id) ?? EFFORTS[1];

export type PermMode = 'dontAsk' | 'acceptEdits' | 'plan';
export const PERM_LABEL: Record<PermMode, string> = {
  dontAsk: 'dontAsk – chỉ dùng công cụ được phép', acceptEdits: 'acceptEdits – được ghi file nháp', plan: 'plan – chỉ lập kế hoạch',
};

// ---------- Công cụ MCP theo bộ phận ----------
const BASE_TOOLS = ['Read', 'Write', 'mcp__erp__search'];
export const DEPT_TOOLS: Record<Dept, string[]> = {
  NVKD: ['mcp__erp__get_customer', 'mcp__erp__price_quote', 'mcp__erp__create_quote', 'mcp__erp__create_order', 'mcp__zalo__send'],
  TPKD: ['mcp__erp__get_order', 'mcp__erp__credit_exposure', 'mcp__erp__approve', 'mcp__erp__return_doc'],
  GD: ['mcp__erp__get_order', 'mcp__erp__credit_exposure', 'mcp__erp__approve', 'mcp__erp__return_doc', 'mcp__erp__lock_customer'],
  DIEUDO: ['mcp__erp__list_vehicles', 'mcp__erp__check_driver', 'mcp__erp__create_release', 'mcp__erp__assign_trip'],
  THUKHO: ['mcp__erp__get_release', 'mcp__erp__record_meter', 'mcp__erp__seal_valve', 'mcp__erp__confirm_export'],
  TAIXE: ['mcp__erp__get_trip', 'mcp__erp__checkin_gps', 'mcp__erp__sign_delivery'],
  KTBH: ['mcp__erp__draft_invoice', 'mcp__einvoice__issue', 'mcp__erp__get_delivery'],
  KTT: ['mcp__erp__draft_invoice', 'mcp__einvoice__issue', 'mcp__erp__journal'],
  KTCN: ['mcp__bank__statement', 'mcp__erp__match_txn', 'mcp__erp__post_receipt'],
  THUQUY: ['mcp__bank__statement', 'mcp__erp__post_receipt', 'mcp__erp__cash_book'],
  HR: ['mcp__hrm__list_staff', 'mcp__hrm__cert_status', 'mcp__hrm__timesheet', 'mcp__hrm__post_job'],
};
export const toolsOf = (d: Dept) => [...BASE_TOOLS, ...DEPT_TOOLS[d]];

export const DEPT_PROMPT: Record<Dept, string> = {
  NVKD: 'Bạn là nhân viên kinh doanh xăng dầu bán buôn. Lập báo giá theo kỳ giá điều hành đang hiệu lực, chiết khấu tối đa 150 đ/L; vượt mức thì ghi rõ để TP KD duyệt. Không gửi khách khi chưa có người duyệt.',
  TPKD: 'Bạn là trưởng phòng kinh doanh. Duyệt đơn vượt hạn mức đến 10% và quá hạn dưới 15 ngày; trường hợp nặng hơn chuyển Giám đốc. Luôn ghi lý do và điều kiện kèm theo.',
  GD: 'Bạn là giám đốc. Quyết định cuối với đơn vượt hạn mức trên 10%, công nợ quá hạn trên 15 ngày hoặc bán dưới giá vốn. Trả lời ngắn, nêu điều kiện.',
  DIEUDO: 'Bạn là điều độ vận tải. Lập lệnh xuất kho, ghép chuyến theo ngăn bồn, không gán tài xế hết hạn chứng chỉ, không vượt dung tích ngăn.',
  THUKHO: 'Bạn là thủ kho. Đối chiếu lệnh xuất, ghi số đồng hồ, nhiệt độ, tỷ trọng, quy đổi L15 và niêm phong van trước khi xác nhận xuất.',
  TAIXE: 'Bạn là tài xế xe bồn. Nhận chuyến, check-in GPS trong bán kính 300 m, đo lại tại điểm giao, lấy chữ ký khách trên phiếu giao nhận.',
  KTBH: 'Bạn là kế toán bán hàng. Lập hóa đơn điện tử từ phiếu giao nhận đã xác nhận, kiểm tra MST và số lượng trước khi phát hành.',
  KTT: 'Bạn là kế toán trưởng. Rà soát hóa đơn lỗi, bút toán tự động, xử lý ngoại lệ.',
  KTCN: 'Bạn là kế toán công nợ. Khớp sao kê theo số hóa đơn, mã khách, rồi FIFO. Giao dịch không chắc chắn thì đánh dấu chờ người xác nhận.',
  THUQUY: 'Bạn là thủ quỹ. Lập phiếu thu tiền mặt, đối chiếu quỹ cuối ngày.',
  HR: 'Bạn phụ trách nhân sự. Theo dõi chứng chỉ an toàn của tài xế và thủ kho, chấm công, tuyển dụng. Báo trước 30 ngày khi chứng chỉ sắp hết hạn.',
};

// ---------- Loại việc ----------
export type Kind =
  | 'quote' | 'order' | 'approve_tp' | 'approve_gd' | 'lxk' | 'export' | 'deliver' | 'invoice' | 'collect'
  | 'hr_cert' | 'hr_recruit' | 'hr_payroll' | 'custom';
export interface KindInfo { label: string; depts: Dept[]; work: number; tokens: number; icon: string; next?: Kind }
export const KINDS: Record<Kind, KindInfo> = {
  quote: { label: 'Lên báo giá', depts: ['NVKD'], work: 14, tokens: 38_000, icon: '📝', next: 'order' },
  order: { label: 'Tạo đơn hàng', depts: ['NVKD'], work: 10, tokens: 24_000, icon: '🧾', next: 'approve_tp' },
  approve_tp: { label: 'Duyệt đơn (TP KD)', depts: ['TPKD'], work: 8, tokens: 30_000, icon: '✅', next: 'lxk' },
  approve_gd: { label: 'Duyệt đơn (GĐ)', depts: ['GD'], work: 9, tokens: 34_000, icon: '🏛️', next: 'lxk' },
  lxk: { label: 'Lập lệnh xuất & ghép chuyến', depts: ['DIEUDO'], work: 12, tokens: 46_000, icon: '🗺️', next: 'export' },
  export: { label: 'Xuất kho', depts: ['THUKHO'], work: 14, tokens: 20_000, icon: '⛽', next: 'deliver' },
  deliver: { label: 'Giao hàng', depts: ['TAIXE'], work: 20, tokens: 12_000, icon: '🚚', next: 'invoice' },
  invoice: { label: 'Phát hành hóa đơn', depts: ['KTBH', 'KTT'], work: 9, tokens: 22_000, icon: '🧮', next: 'collect' },
  collect: { label: 'Khớp sao kê & thu tiền', depts: ['KTCN', 'THUQUY'], work: 10, tokens: 28_000, icon: '🏦' },
  hr_cert: { label: 'Gia hạn chứng chỉ', depts: ['HR'], work: 12, tokens: 18_000, icon: '🪪' },
  hr_recruit: { label: 'Tuyển dụng', depts: ['HR'], work: 18, tokens: 40_000, icon: '🤝' },
  hr_payroll: { label: 'Chấm công', depts: ['HR'], work: 14, tokens: 36_000, icon: '📅' },
  custom: { label: 'Việc khác', depts: ['NVKD', 'TPKD', 'GD', 'DIEUDO', 'THUKHO', 'TAIXE', 'KTBH', 'KTT', 'KTCN', 'THUQUY', 'HR'], work: 12, tokens: 30_000, icon: '✨' },
};
