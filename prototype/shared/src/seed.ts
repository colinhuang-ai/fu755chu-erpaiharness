// Dữ liệu mẫu cho ngày Thứ Năm 26/11/2026 (ngày điều hành giá, kỳ mới hiệu lực 15:00).
// Các tình huống được dựng sẵn để demo tiêu chí nghiệm thu (mục 16).
import type {
  Customer, DeliveryNote, DeliveryReading, Driver, ErpState, HistoryEntry, Invoice, Order, Product,
  ReleaseOrder, Trip, User, Vehicle, Warehouse, CompartmentReading, BankTxn, LossReport, Quote,
  ApprovalRequest, Notification, JournalEntry, DunningLog,
} from './types';
import { at, addDays } from './format';
import { checkOrder, checkQuote, invoiceLine, invoiceTotal, toL15, vcf } from './rules';

const h = (atISO: string, by: string, to: string, from?: string, note?: string): HistoryEntry => ({ at: atISO, by, to, from, note });

// ---------------- Danh mục ----------------
const users: User[] = [
  { id: 'u-an', name: 'Nguyễn Văn An', role: 'NVKD', title: 'NV kinh doanh', phone: '0903 111 201' },
  { id: 'u-bich', name: 'Trần Thị Bích', role: 'NVKD', title: 'NV kinh doanh', phone: '0903 111 202' },
  { id: 'u-khoa', name: 'Lê Minh Khoa', role: 'TPKD', title: 'Trưởng phòng kinh doanh', phone: '0903 111 100' },
  { id: 'u-hung', name: 'Phạm Quốc Hùng', role: 'GD', title: 'Giám đốc', phone: '0903 111 001' },
  { id: 'u-tam', name: 'Võ Thanh Tâm', role: 'DIEUDO', title: 'Điều độ', phone: '0903 111 300' },
  { id: 'u-luc', name: 'Đỗ Văn Lực', role: 'THUKHO', title: 'Thủ kho Nhà Bè', warehouseId: 'w1', phone: '0903 111 401' },
  { id: 'u-son', name: 'Mai Hoàng Sơn', role: 'THUKHO', title: 'Thủ kho Long Bình', warehouseId: 'w2', phone: '0903 111 402' },
  { id: 'u-ha', name: 'Hoàng Thu Hà', role: 'KTBH', title: 'KT bán hàng', phone: '0903 111 501' },
  { id: 'u-lan', name: 'Ngô Thị Lan', role: 'KTCN', title: 'KT công nợ', phone: '0903 111 502' },
  { id: 'u-nga', name: 'Lý Thanh Nga', role: 'THUQUY', title: 'Thủ quỹ', phone: '0903 111 503' },
  { id: 'u-mai', name: 'Bùi Thanh Mai', role: 'KTT', title: 'Kế toán trưởng', phone: '0903 111 500' },
  { id: 'u-tx127', name: 'Nguyễn Văn Hải', role: 'TAIXE', title: 'Tài xế', phone: '0912 340 127' },
  { id: 'u-tx131', name: 'Lê Văn Thành', role: 'TAIXE', title: 'Tài xế', phone: '0912 340 131' },
  { id: 'u-tx145', name: 'Trần Quốc Bảo', role: 'TAIXE', title: 'Tài xế', phone: '0912 340 145' },
  { id: 'u-tx152', name: 'Phạm Minh Tuấn', role: 'TAIXE', title: 'Tài xế', phone: '0912 340 152' },
  { id: 'u-tx160', name: 'Đặng Hữu Phước', role: 'TAIXE', title: 'Tài xế', phone: '0912 340 160' },
  { id: 'u-tx163', name: 'Huỳnh Tấn Lợi', role: 'TAIXE', title: 'Tài xế', phone: '0912 340 163' },
];

const products: Product[] = [
  { id: 'p-ron95', code: 'RON95-III', name: 'Xăng RON 95-III', short: 'RON 95', unit: 'lít', group: 'gasoline', vatRate: 0.1, bvmtPerLiter: 2000, density15: 742, lossNormPct: 0.3, color: '#e03131' },
  { id: 'p-e5', code: 'E5RON92-II', name: 'Xăng E5 RON 92-II', short: 'E5 92', unit: 'lít', group: 'gasoline', vatRate: 0.1, bvmtPerLiter: 1900, density15: 745, lossNormPct: 0.3, color: '#2f9e44' },
  { id: 'p-do', code: 'DO-0,05S-II', name: 'Dầu DO 0,05S-II', short: 'DO 0,05S', unit: 'lít', group: 'diesel', vatRate: 0.1, bvmtPerLiter: 1000, density15: 845, lossNormPct: 0.3, color: '#f08c00' },
];

const warehouses: Warehouse[] = [
  {
    id: 'w1', code: 'KHO1', name: 'Kho cảng Nhà Bè', region: 'V1', address: 'Đường Huỳnh Tấn Phát, Nhà Bè, TP.HCM', x: 520, y: 520,
    tanks: [{ id: 't01', code: 'B01', productId: 'p-ron95' }, { id: 't02', code: 'B02', productId: 'p-ron95' }, { id: 't03', code: 'B03', productId: 'p-e5' }, { id: 't04', code: 'B04', productId: 'p-do' }, { id: 't05', code: 'B05', productId: 'p-do' }],
    stockL15: { 'p-ron95': 185_000, 'p-e5': 96_000, 'p-do': 30_000 },
    avgCost: { 'p-ron95': 18_420, 'p-e5': 17_650, 'p-do': 16_980 },
  },
  {
    id: 'w2', code: 'KHO2', name: 'Kho Long Bình', region: 'V2', address: 'KCN Long Bình, Biên Hòa, Đồng Nai', x: 860, y: 170,
    tanks: [{ id: 't11', code: 'B11', productId: 'p-ron95' }, { id: 't12', code: 'B12', productId: 'p-e5' }, { id: 't13', code: 'B13', productId: 'p-do' }, { id: 't14', code: 'B14', productId: 'p-do' }],
    stockL15: { 'p-ron95': 120_000, 'p-e5': 80_000, 'p-do': 140_000 },
    avgCost: { 'p-ron95': 18_510, 'p-e5': 17_700, 'p-do': 17_020 },
  },
];

const pricePeriods = [
  { id: 'pp-2610-04', code: 'KG-2610-04', effectiveFrom: at(-42, '15:00'), base: { 'p-ron95': { V1: 20_640, V2: 21_060 }, 'p-e5': { V1: 19_870, V2: 20_290 }, 'p-do': { V1: 19_520, V2: 19_940 } } },
  { id: 'pp-2611-02', code: 'KG-2611-02', effectiveFrom: at(-14, '15:00'), base: { 'p-ron95': { V1: 20_890, V2: 21_310 }, 'p-e5': { V1: 20_050, V2: 20_470 }, 'p-do': { V1: 19_410, V2: 19_830 } } },
  { id: 'pp-2611-03', code: 'KG-2611-03', effectiveFrom: at(-7, '15:00'), base: { 'p-ron95': { V1: 21_050, V2: 21_470 }, 'p-e5': { V1: 20_180, V2: 20_600 }, 'p-do': { V1: 19_240, V2: 19_660 } } },
  { id: 'pp-2611-04', code: 'KG-2611-04', effectiveFrom: at(0, '15:00'), base: { 'p-ron95': { V1: 21_360, V2: 21_780 }, 'p-e5': { V1: 20_460, V2: 20_880 }, 'p-do': { V1: 19_090, V2: 19_510 } } },
];

const base = (cust: Omit<Customer, 'prepaidBalance' | 'pricingBasis' | 'billingBasis' | 'autoDunning'> & Partial<Customer>): Customer => ({
  prepaidBalance: 0, pricingBasis: 'Xuất kho', billingBasis: 'L15', autoDunning: true, ...cust,
});

const customers: Customer[] = [
  base({
    id: 'c1', code: 'KH0012', name: 'Công ty TNHH Xăng dầu Minh Phát', short: 'Minh Phát', type: 'Đại lý', taxCode: '0313456789',
    billingAddress: '128 Quốc lộ 50, Bình Chánh, TP.HCM', salesRepId: 'u-an', creditLimit: 2_000_000_000, paymentTermDays: 15, prepaid: false,
    contractId: 'hd-014', discountPolicy: { source: 'Hợp đồng nguyên tắc HDNT-2026-014', perLiter: { 'p-ron95': 120, 'p-e5': 120, 'p-do': 100 } },
    bankAccounts: ['0071000123456'], autoInvoice: false,
    locations: [{ id: 'c1-l1', name: 'Kho đại lý Minh Phát', address: '128 Quốc lộ 50, Bình Chánh', region: 'V1', receiver: 'Trần Văn Lộc', phone: '0903 412 588', x: 300, y: 450, tankNote: 'Bồn ngầm 3 x 25 m³' }],
  }),
  base({
    id: 'c2', code: 'KH0027', name: 'Cửa hàng xăng dầu Phú Lợi', short: 'Phú Lợi', type: 'Cửa hàng', taxCode: '0314567890',
    billingAddress: '45 Xa lộ Hà Nội, TP. Thủ Đức, TP.HCM', salesRepId: 'u-bich', creditLimit: 800_000_000, paymentTermDays: 15, prepaid: false,
    discountPolicy: { source: 'Chính sách nhóm Cửa hàng – Vùng 1', perLiter: { 'p-ron95': 80, 'p-e5': 80, 'p-do': 60 } },
    bankAccounts: ['0181003456789'], autoInvoice: true,
    locations: [{ id: 'c2-l1', name: 'CHXD Phú Lợi', address: '45 Xa lộ Hà Nội, Thủ Đức', region: 'V1', receiver: 'Võ Thị Hạnh', phone: '0918 225 774', x: 640, y: 250, tankNote: 'Bồn chỉ nhận tối đa 8.000 L/lần' }],
  }),
  base({
    id: 'c3', code: 'KH0031', name: 'Công ty CP Xây dựng Hòa Bình Đông', short: 'Hòa Bình Đông', type: 'Công nghiệp', taxCode: '0301234567',
    billingAddress: '210 Nguyễn Văn Linh, Quận 7, TP.HCM', salesRepId: 'u-an', creditLimit: 3_000_000_000, paymentTermDays: 30, prepaid: false,
    discountPolicy: { source: 'Chính sách riêng của khách', perLiter: { 'p-ron95': 100, 'p-e5': 100, 'p-do': 150 } },
    bankAccounts: ['19034567890123'], autoInvoice: true,
    locations: [
      { id: 'c3-l1', name: 'Công trường KĐT Phước Kiển', address: 'Lê Văn Lương, Phước Kiển, Nhà Bè', region: 'V1', receiver: 'Lâm Quang Vinh', phone: '0937 880 312', x: 455, y: 470, tankNote: 'Bồn trên công trường 10 m³' },
      { id: 'c3-l2', name: 'Trạm trộn bê tông Bình Chánh', address: 'Đường số 7, KCN Lê Minh Xuân', region: 'V1', receiver: 'Đinh Công Hậu', phone: '0937 880 455', x: 170, y: 500 },
    ],
  }),
  base({
    id: 'c4', code: 'KH0044', name: 'Công ty TNHH Vận tải Sao Nam', short: 'Sao Nam', type: 'Vận tải', taxCode: '0316789012',
    billingAddress: '88 Quốc lộ 1A, Quận 12, TP.HCM', salesRepId: 'u-bich', creditLimit: 0, paymentTermDays: 0, prepaid: true,
    discountPolicy: { source: 'Bậc sản lượng tháng (> 50.000 L)', perLiter: { 'p-ron95': 90, 'p-e5': 90, 'p-do': 90 } },
    bankAccounts: ['0421000987654'], autoInvoice: true, billingBasis: 'Lít thực tế',
    locations: [{ id: 'c4-l1', name: 'Bãi xe Sao Nam', address: '88 Quốc lộ 1A, Quận 12', region: 'V1', receiver: 'Châu Minh Nhật', phone: '0909 551 220', x: 330, y: 140 }],
  }),
  base({
    id: 'c5', code: 'KH0052', name: 'HTX Vận tải Thống Nhất', short: 'HTX Thống Nhất', type: 'Vận tải', taxCode: '0305678901',
    billingAddress: '12 Kinh Dương Vương, Bình Tân, TP.HCM', salesRepId: 'u-bich', creditLimit: 500_000_000, paymentTermDays: 15, prepaid: false,
    salesLock: { by: 'u-mai', at: at(-2, '16:10'), reason: 'Nợ quá hạn 45 ngày, đang đối chiếu công nợ' },
    discountPolicy: { source: 'Chính sách nhóm Vận tải', perLiter: { 'p-ron95': 60, 'p-e5': 60, 'p-do': 80 } },
    bankAccounts: [], autoInvoice: true, autoDunning: false,
    locations: [{ id: 'c5-l1', name: 'Bến xe HTX Thống Nhất', address: '12 Kinh Dương Vương, Bình Tân', region: 'V1', receiver: 'Phan Văn Quý', phone: '0908 773 610', x: 190, y: 330 }],
  }),
  base({
    id: 'c6', code: 'KH0063', name: 'Công ty TNHH Thép Việt Long', short: 'Thép Việt Long', type: 'Công nghiệp', taxCode: '0312345678',
    billingAddress: 'Lô C5, KCN Hiệp Phước, Nhà Bè, TP.HCM', salesRepId: 'u-an', creditLimit: 5_000_000_000, paymentTermDays: 30, prepaid: false,
    contractId: 'hd-021', discountPolicy: { source: 'Hợp đồng nguyên tắc HDNT-2026-021', perLiter: { 'p-ron95': 150, 'p-e5': 150, 'p-do': 200 } },
    bankAccounts: ['0531002468024'], autoInvoice: true,
    locations: [
      { id: 'c6-l1', name: 'Nhà máy thép – KCN Hiệp Phước', address: 'Lô C5, KCN Hiệp Phước, Nhà Bè', region: 'V1', receiver: 'Nguyễn Hữu Tài', phone: '0913 640 118', x: 585, y: 610, tankNote: 'Cổng số 2, xe bồn vào sau 10:00' },
      { id: 'c6-l2', name: 'Kho phôi Việt Long – Biên Hòa', address: 'KCN Biên Hòa 2, Đồng Nai', region: 'V2', receiver: 'Lương Văn Đức', phone: '0913 640 226', x: 820, y: 230 },
    ],
  }),
  base({
    id: 'c7', code: 'TN0008', name: 'Công ty TNHH Logistics Đại Tín', short: 'Đại Tín (tiềm năng)', type: 'Vận tải', taxCode: '0317890123',
    billingAddress: '', salesRepId: 'u-an', creditLimit: 0, paymentTermDays: 0, prepaid: true, isProspect: true,
    discountPolicy: { source: 'Chính sách nhóm Vận tải', perLiter: { 'p-ron95': 60, 'p-e5': 60, 'p-do': 80 } },
    bankAccounts: [], autoInvoice: false,
    locations: [{ id: 'c7-l1', name: 'Bãi xe Đại Tín – Thủ Đức', address: 'Xa lộ Hà Nội, Thủ Đức', region: 'V1', receiver: 'Trịnh Hoài Nam', phone: '0938 004 512', x: 700, y: 300 }],
  }),
];

const contracts = [
  { id: 'hd-014', code: 'HDNT-2026-014', customerId: 'c1', from: at(-330, '00:00'), to: at(35, '00:00'), committedLiters: 600_000, deliveredLiters: 412_300, formula: 'Giá cơ sở kỳ điều hành − 120 đ/lít (xăng), − 100 đ/lít (DO); trả chậm 15 ngày' },
  { id: 'hd-021', code: 'HDNT-2026-021', customerId: 'c6', from: at(-150, '00:00'), to: at(215, '00:00'), committedLiters: 1_200_000, deliveredLiters: 655_000, formula: 'Giá cơ sở kỳ điều hành − 200 đ/lít (DO); trả chậm 30 ngày' },
];

const vehicles: Vehicle[] = [
  { id: 'v1', plate: '51C-123.45', model: 'Hino FL 24 m³', compartments: [{ no: 1, capacity: 7000 }, { no: 2, capacity: 6000 }, { no: 3, capacity: 6000 }, { no: 4, capacity: 5000 }], docs: [{ name: 'Đăng kiểm', expires: at(120, '00:00') }, { name: 'Kiểm định bồn', expires: at(200, '00:00') }, { name: 'GP vận chuyển hàng nguy hiểm', expires: at(260, '00:00') }] },
  { id: 'v2', plate: '51C-678.90', model: 'Isuzu FVM 18 m³', compartments: [{ no: 1, capacity: 7000 }, { no: 2, capacity: 7000 }, { no: 3, capacity: 4000 }], docs: [{ name: 'Đăng kiểm', expires: at(80, '00:00') }, { name: 'Kiểm định bồn', expires: at(150, '00:00') }, { name: 'GP vận chuyển hàng nguy hiểm', expires: at(300, '00:00') }] },
  { id: 'v3', plate: '60C-246.80', model: 'Hino FG 16 m³', compartments: [{ no: 1, capacity: 6000 }, { no: 2, capacity: 5000 }, { no: 3, capacity: 5000 }], docs: [{ name: 'Đăng kiểm', expires: at(60, '00:00') }, { name: 'Kiểm định bồn', expires: at(95, '00:00') }, { name: 'GP vận chuyển hàng nguy hiểm', expires: at(180, '00:00') }] },
  { id: 'v4', plate: '51C-555.66', model: 'Isuzu FVR 12 m³', compartments: [{ no: 1, capacity: 6000 }, { no: 2, capacity: 6000 }], docs: [{ name: 'Đăng kiểm', expires: at(40, '00:00') }, { name: 'Kiểm định bồn', expires: at(70, '00:00') }, { name: 'GP vận chuyển hàng nguy hiểm', expires: at(90, '00:00') }] },
  { id: 'v5', plate: '51D-111.22', model: 'Hyundai HD320 20 m³', compartments: [{ no: 1, capacity: 7000 }, { no: 2, capacity: 7000 }, { no: 3, capacity: 6000 }], docs: [{ name: 'Đăng kiểm', expires: at(30, '00:00') }, { name: 'Kiểm định bồn', expires: at(-3, '00:00') }, { name: 'GP vận chuyển hàng nguy hiểm', expires: at(100, '00:00') }] },
  { id: 'v6', plate: '60C-889.01', model: 'Hino FM 22 m³', compartments: [{ no: 1, capacity: 7000 }, { no: 2, capacity: 7000 }, { no: 3, capacity: 4000 }, { no: 4, capacity: 4000 }], docs: [{ name: 'Đăng kiểm', expires: at(10, '00:00') }, { name: 'Kiểm định bồn', expires: at(210, '00:00') }, { name: 'GP vận chuyển hàng nguy hiểm', expires: at(240, '00:00') }] },
];

const cert = (lic: number, adr: number, pccc: number) => [
  { name: 'GPLX hạng FC', expires: at(lic, '00:00') },
  { name: 'CC vận chuyển hàng nguy hiểm', expires: at(adr, '00:00') },
  { name: 'CC PCCC', expires: at(pccc, '00:00') },
];
const drivers: Driver[] = [
  { id: 'd127', userId: 'u-tx127', code: 'TX-0127', name: 'Nguyễn Văn Hải', phone: '0912 340 127', onShift: true, certs: cert(1100, 20, 400) },
  { id: 'd131', userId: 'u-tx131', code: 'TX-0131', name: 'Lê Văn Thành', phone: '0912 340 131', onShift: true, certs: cert(900, 300, 250) },
  { id: 'd145', userId: 'u-tx145', code: 'TX-0145', name: 'Trần Quốc Bảo', phone: '0912 340 145', onShift: true, certs: cert(700, -1, 180) },
  { id: 'd152', userId: 'u-tx152', code: 'TX-0152', name: 'Phạm Minh Tuấn', phone: '0912 340 152', onShift: true, certs: cert(1300, 410, 330) },
  { id: 'd160', userId: 'u-tx160', code: 'TX-0160', name: 'Đặng Hữu Phước', phone: '0912 340 160', onShift: false, certs: cert(800, 260, 210) },
  { id: 'd163', userId: 'u-tx163', code: 'TX-0163', name: 'Huỳnh Tấn Lợi', phone: '0912 340 163', onShift: true, certs: cert(1000, 380, 300) },
];

// ---------------- Helpers dựng chuỗi chứng từ ----------------
const P = (id: string) => products.find(p => p.id === id)!;

function reading(no: number, productId: string, liters: number, tempC: number, seal: string, meterStart = 0): CompartmentReading {
  const p = P(productId);
  const v = vcf(p, tempC, p.density15);
  return { no, productId, meterStart, meterEnd: meterStart + liters, liters, tempC, density15: p.density15, vcf: v, l15: toL15(liters, v), seal };
}
function delivered(r: CompartmentReading, l15Delivered: number, tempC: number, tank: string): DeliveryReading {
  const p = P(r.productId);
  const v = vcf(p, tempC, p.density15);
  return { no: r.no, productId: r.productId, liters: Math.round(l15Delivered / v), tempC, density15: p.density15, vcf: v, l15: l15Delivered, method: 'Đồng hồ xe', customerTank: tank };
}

const orders: Order[] = [];
const releases: ReleaseOrder[] = [];
const trips: Trip[] = [];
const deliveries: DeliveryNote[] = [];
const invoices: Invoice[] = [];

interface ChainOpts {
  orderNo: number; cust: string; loc: string; productId: string; qty: number; day: number;
  periodCode: string; base: number; discount: number;
  invNo: string; paid: number; tripNo: number; lxkNo: number; driver: string; vehicle: string;
  lossL15?: number; rep?: string;
}
/** Dựng một chuỗi đã hoàn tất: đơn → LXK → chuyến → PGN → HĐ (dùng cho lịch sử, công nợ) */
function chain(o: ChainOpts) {
  const c = customers.find(x => x.id === o.cust)!;
  const p = P(o.productId);
  const price = o.base - o.discount;
  const v = vehicles.find(x => x.id === o.vehicle)!;
  const oid = `o-${o.orderNo}`, rid = `r-${o.lxkNo}`, tid = `t-${o.tripNo}`, did = `g-${o.lxkNo}`, iid = `i-${o.invNo}`;
  // chia ngăn
  let left = o.qty; const comps: { no: number; qty: number }[] = [];
  for (const cp of v.compartments) { if (left <= 0) break; const q = Math.min(left, cp.capacity); comps.push({ no: cp.no, qty: q }); left -= q; }
  const outAt = at(o.day, '06:40'), delAt = at(o.day, '09:30');
  const rds = comps.map((cp, i) => reading(cp.no, o.productId, cp.qty, 29 + i * 0.5, `NC${o.lxkNo}${cp.no}`));
  const exportL15 = rds.reduce((a, r) => a + r.l15, 0);
  const loss = o.lossL15 ?? Math.round(exportL15 * 0.0015);
  const dRds = rds.map((r, i) => delivered(r, i === 0 ? r.l15 - loss : r.l15, r.tempC + 0.5, `Bồn ${i + 1}`));
  const dL15 = dRds.reduce((a, r) => a + r.l15, 0);
  const invDate = at(o.day, '10:30');
  const lines = [invoiceLine(p, dL15, price)];
  const total = invoiceTotal(lines);
  const fullyPaid = o.paid >= total;
  orders.push({
    id: oid, no: `DH-2611-${String(o.orderNo).padStart(5, '0')}`, customerId: o.cust, contractId: c.contractId, salesRepId: o.rep ?? c.salesRepId, createdBy: o.rep ?? c.salesRepId,
    date: at(o.day - 1, '14:00'), deliveryDate: at(o.day, '08:00'), deliveryWindow: '08:00–11:00', receiveMode: 'Giao tận nơi', locationId: o.loc,
    suggestedWarehouseId: 'w1', paymentTerm: `Trả chậm ${c.paymentTermDays} ngày`, pricingBasis: c.pricingBasis, billingBasis: c.billingBasis,
    lines: [{ id: `${oid}-1`, productId: o.productId, qty: o.qty, periodCode: o.periodCode, basePrice: o.base, discount: o.discount, price }],
    status: fullyPaid ? 'Hoàn tất' : 'Đã giao đủ',
    history: [h(at(o.day - 1, '14:00'), c.salesRepId, 'Nháp'), h(at(o.day - 1, '14:05'), c.salesRepId, 'Đã duyệt', 'Nháp', 'Trong hạn mức, duyệt tự động'),
      h(at(o.day - 1, '15:30'), 'u-tam', 'Đang thực hiện', 'Đã duyệt'), h(delAt, 'system', 'Đã giao đủ', 'Đang thực hiện'),
      ...(fullyPaid ? [h(at(o.day + 2, '10:00'), 'system', 'Hoàn tất', 'Đã giao đủ')] : [])],
  });
  releases.push({
    id: rid, no: `LXK-KHO1-2611-${String(o.lxkNo).padStart(5, '0')}`, orderId: oid, customerId: o.cust, locationId: o.loc, warehouseId: 'w1', plannedOut: outAt,
    lines: [{ id: `${rid}-1`, orderLineId: `${oid}-1`, productId: o.productId, qty: o.qty, tankId: o.productId === 'p-do' ? 't04' : o.productId === 'p-e5' ? 't03' : 't01', compartments: comps }],
    tripId: tid, readings: rds, valveSeal: `NV${o.lxkNo}`, exportedAt: at(o.day, '06:55'), exportPeriodCode: o.periodCode, status: 'Đã giao',
    history: [h(at(o.day - 1, '15:30'), 'u-tam', 'Mới'), h(at(o.day - 1, '16:00'), 'u-tam', 'Đã gán xe', 'Mới'), h(at(o.day - 1, '16:12'), 'u-tx' + o.driver.slice(1), 'Tài xế đã nhận', 'Đã gán xe'),
      h(at(o.day, '06:35'), 'u-luc', 'Đang xuất', 'Tài xế đã nhận'), h(at(o.day, '06:55'), 'u-luc', 'Đã xuất kho', 'Đang xuất'), h(at(o.day, '07:05'), 'system', 'Đang giao', 'Đã xuất kho'), h(delAt, 'system', 'Đã giao', 'Đang giao')],
  });
  trips.push({
    id: tid, no: `CX-2611-${String(o.tripNo).padStart(5, '0')}`, vehicleId: o.vehicle, driverId: o.driver, warehouseId: 'w1', plannedOut: outAt, releaseIds: [rid], status: 'Kết thúc',
    assignedAt: at(o.day - 1, '16:00'), acceptedAt: at(o.day - 1, '16:12'), departedAt: at(o.day, '07:05'),
    history: [h(at(o.day - 1, '16:00'), 'u-tam', 'Kế hoạch'), h(at(o.day, '06:35'), 'system', 'Đang chạy', 'Kế hoạch'), h(at(o.day, '11:10'), 'system', 'Kết thúc', 'Đang chạy')],
  });
  const loc = c.locations.find(l => l.id === o.loc)!;
  deliveries.push({
    id: did, no: `PGN-2611-${String(o.lxkNo).padStart(5, '0')}`, releaseId: rid, customerId: o.cust, locationId: o.loc, status: 'Đã xác nhận',
    arrivedAt: at(o.day, '08:55'), finishedAt: delAt, gps: { distanceM: 40, flagged: false },
    seals: rds.map(r => ({ no: r.no, expected: r.seal, actual: r.seal, intact: true, photo: true })),
    readings: dRds, receiver: { name: loc.receiver, title: 'Thủ kho', phone: loc.phone, signed: true }, opinion: 'Đồng ý', photos: ['dong-ho.jpg', 'phieu.jpg'],
    deviceSignedAt: delAt, serverReceivedAt: delAt,
    history: [h(at(o.day, '06:55'), 'system', 'Chờ giao'), h(delAt, 'u-tx' + o.driver.slice(1), 'Đã xác nhận', 'Chờ giao')],
  });
  invoices.push({
    id: iid, template: '1', symbol: 'C26TXD', number: o.invNo, cqtCode: `M1-26-${o.invNo}-A7F${o.orderNo}`, customerId: o.cust, orderId: oid, deliveryIds: [did],
    date: invDate, dueDate: addDays(invDate, c.paymentTermDays), lines, total, paid: Math.min(o.paid, total), status: 'Đã gửi khách', createdAt: delAt,
    history: [h(delAt, 'system', 'Nháp'), h(at(o.day, '10:25'), 'u-ha', 'Đã gửi CQT', 'Nháp'), h(at(o.day, '10:26'), 'system', 'Đã cấp mã', 'Đã gửi CQT'), h(invDate, 'system', 'Đã gửi khách', 'Đã cấp mã')],
  });
  return { total };
}

// Lịch sử đã hoàn tất / còn nợ (giá theo kỳ tại ngày giao)
chain({ orderNo: 70, cust: 'c5', loc: 'c5-l1', productId: 'p-do', qty: 6000, day: -62, periodCode: 'KG-2610-04', base: 19_520, discount: 80, invNo: '0001055', paid: 24_000_000, tripNo: 31, lxkNo: 301, driver: 'd131', vehicle: 'v4' });
chain({ orderNo: 85, cust: 'c2', loc: 'c2-l1', productId: 'p-e5', qty: 14_000, day: -35, periodCode: 'KG-2610-04', base: 19_870, discount: 80, invNo: '0001102', paid: 100_000_000, tripNo: 44, lxkNo: 351, driver: 'd131', vehicle: 'v2' });
chain({ orderNo: 90, cust: 'c3', loc: 'c3-l1', productId: 'p-do', qty: 9_400, day: -28, periodCode: 'KG-2610-04', base: 19_520, discount: 150, invNo: '0001160', paid: 0, tripNo: 49, lxkNo: 372, driver: 'd127', vehicle: 'v3' });
chain({ orderNo: 98, cust: 'c1', loc: 'c1-l1', productId: 'p-ron95', qty: 20_000, day: -12, periodCode: 'KG-2611-02', base: 20_890, discount: 120, invNo: '0001198', paid: 0, tripNo: 60, lxkNo: 405, driver: 'd152', vehicle: 'v6' });
chain({ orderNo: 100, cust: 'c2', loc: 'c2-l1', productId: 'p-e5', qty: 10_000, day: -14, periodCode: 'KG-2611-02', base: 20_050, discount: 80, invNo: '0001187', paid: 0, tripNo: 58, lxkNo: 398, driver: 'd131', vehicle: 'v4' });
chain({ orderNo: 101, cust: 'c3', loc: 'c3-l2', productId: 'p-do', qty: 11_000, day: -21, periodCode: 'KG-2610-04', base: 19_520, discount: 150, invNo: '0001141', paid: 0, tripNo: 52, lxkNo: 381, driver: 'd127', vehicle: 'v2' });
chain({ orderNo: 105, cust: 'c3', loc: 'c3-l1', productId: 'p-do', qty: 8_000, day: -20, periodCode: 'KG-2610-04', base: 19_520, discount: 150, invNo: '0001145', paid: 999_999_999, tripNo: 53, lxkNo: 383, driver: 'd152', vehicle: 'v3' });
chain({ orderNo: 106, cust: 'c6', loc: 'c6-l1', productId: 'p-do', qty: 22_000, day: -16, periodCode: 'KG-2611-02', base: 19_410, discount: 200, invNo: '0001170', paid: 0, tripNo: 56, lxkNo: 392, driver: 'd131', vehicle: 'v6' });
chain({ orderNo: 107, cust: 'c3', loc: 'c3-l1', productId: 'p-do', qty: 12_500, day: -10, periodCode: 'KG-2611-02', base: 19_410, discount: 150, invNo: '0001212', paid: 0, tripNo: 63, lxkNo: 414, driver: 'd127', vehicle: 'v1' });
chain({ orderNo: 108, cust: 'c1', loc: 'c1-l1', productId: 'p-do', qty: 18_000, day: -3, periodCode: 'KG-2611-03', base: 19_240, discount: 100, invNo: '0001234', paid: 0, tripNo: 68, lxkNo: 431, driver: 'd127', vehicle: 'v1' });
chain({ orderNo: 113, cust: 'c6', loc: 'c6-l1', productId: 'p-do', qty: 15_000, day: -1, periodCode: 'KG-2611-03', base: 19_240, discount: 200, invNo: '', paid: 0, tripNo: 71, lxkNo: 440, driver: 'd127', vehicle: 'v1' });

// HĐ của DH-113 phát hành lỗi (E09)
{
  const inv = invoices.find(i => i.orderId === 'o-113')!;
  Object.assign(inv, {
    id: 'i-err-113', number: undefined, cqtCode: undefined, status: 'Lỗi phát hành', retries: 3,
    error: 'ERR_MST_20: Mã số thuế người mua không khớp dữ liệu cơ quan thuế (0312345678 – trạng thái "Tạm ngừng kinh doanh có thời hạn" cần xác minh)',
    history: [h(at(-1, '09:30'), 'system', 'Nháp'), h(at(-1, '09:31'), 'system', 'Đã gửi CQT', 'Nháp'), h(at(-1, '09:32'), 'system', 'Lỗi phát hành', 'Đã gửi CQT', 'Tự thử lại 3 lần không thành công')],
  });
  const o = orders.find(x => x.id === 'o-113')!; o.status = 'Đã giao đủ'; o.history = o.history.filter(x => x.to !== 'Hoàn tất');
}
// HĐ 0001145 đã thu đủ → đơn 105 hoàn tất (paid đã bị chặn bằng total)

// ---------------- Chứng từ đang chạy hôm nay ----------------
const pl = (oid: string, n: number, productId: string, qty: number, periodCode: string, b: number, ck: number) =>
  ({ id: `${oid}-${n}`, productId, qty, periodCode, basePrice: b, discount: ck, price: b - ck });

// DH-110: Phú Lợi E5 6.000 – PGN khách khiếu nại số lượng (E05)
orders.push({
  id: 'o-110', no: 'DH-2611-00110', customerId: 'c2', salesRepId: 'u-bich', createdBy: 'u-bich', date: at(-1, '10:20'), deliveryDate: at(0, '08:00'), deliveryWindow: '08:00–10:00',
  receiveMode: 'Giao tận nơi', locationId: 'c2-l1', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 15 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-110', 1, 'p-e5', 6000, 'KG-2611-03', 20_180, 80)], status: 'Đang thực hiện', noteForDispatch: 'Bồn chỉ nhận tối đa 8.000 L/lần',
  history: [h(at(-1, '10:20'), 'u-bich', 'Nháp'), h(at(-1, '10:24'), 'u-bich', 'Chờ duyệt', 'Nháp', 'Có nợ quá hạn 19 ngày'), h(at(-1, '10:41'), 'u-khoa', 'Đã duyệt', 'Chờ duyệt', 'Duyệt có điều kiện: chỉ giao tối đa 6.000 lít'), h(at(-1, '15:10'), 'u-tam', 'Đang thực hiện', 'Đã duyệt')],
  approvalCondition: 'Chỉ giao tối đa 6.000 lít',
});
// DH-112: Minh Phát RON95 10.000 – đã giao, hao hụt 0,5% vượt định mức (AC-11), HĐ nháp chờ phát hành
orders.push({
  id: 'o-112', no: 'DH-2611-00112', customerId: 'c1', contractId: 'hd-014', salesRepId: 'u-an', createdBy: 'u-an', date: at(-1, '09:00'), deliveryDate: at(0, '07:30'), deliveryWindow: '07:30–09:30',
  receiveMode: 'Giao tận nơi', locationId: 'c1-l1', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 15 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-112', 1, 'p-ron95', 10_000, 'KG-2611-03', 21_050, 120)], status: 'Đã giao đủ',
  history: [h(at(-1, '09:00'), 'u-an', 'Nháp'), h(at(-1, '09:03'), 'u-an', 'Đã duyệt', 'Nháp', 'Trong hạn mức, duyệt tự động'), h(at(-1, '14:20'), 'u-tam', 'Đang thực hiện', 'Đã duyệt'), h(at(0, '08:25'), 'system', 'Đã giao đủ', 'Đang thực hiện')],
});
// DH-115: HTX Thống Nhất – khách bị khóa bán sau khi duyệt → tạm giữ
orders.push({
  id: 'o-115', no: 'DH-2611-00115', customerId: 'c5', salesRepId: 'u-bich', createdBy: 'u-bich', date: at(-3, '11:00'), deliveryDate: at(0, '14:00'), deliveryWindow: '14:00–17:00',
  receiveMode: 'Giao tận nơi', locationId: 'c5-l1', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 15 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-115', 1, 'p-do', 5000, 'KG-2611-03', 19_240, 80)], status: 'Tạm giữ', prevStatus: 'Đang thực hiện',
  history: [h(at(-3, '11:00'), 'u-bich', 'Nháp'), h(at(-3, '11:05'), 'u-bich', 'Chờ duyệt', 'Nháp', 'Có nợ quá hạn 42 ngày'), h(at(-3, '14:30'), 'u-hung', 'Đã duyệt', 'Chờ duyệt', 'Khách cam kết trả 50 tr trước 25/11'),
    h(at(-2, '09:00'), 'u-tam', 'Đang thực hiện', 'Đã duyệt'), h(at(-2, '16:10'), 'system', 'Tạm giữ', 'Đang thực hiện', 'Khách bị khóa bán (KTT): nợ quá hạn 45 ngày')],
});
// DH-116 + DH-117: chuyến CX-076 của TX-0127 đang giao 2 điểm
orders.push({
  id: 'o-116', no: 'DH-2611-00116', customerId: 'c6', contractId: 'hd-021', salesRepId: 'u-an', createdBy: 'u-an', date: at(-1, '08:30'), deliveryDate: at(0, '10:00'), deliveryWindow: '10:00–12:00',
  receiveMode: 'Giao tận nơi', locationId: 'c6-l1', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 30 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-116', 1, 'p-do', 12_000, 'KG-2611-03', 19_240, 200)], status: 'Đang thực hiện', noteForDispatch: 'Vào cổng số 2, xe bồn chỉ được vào sau 10:00',
  history: [h(at(-1, '08:30'), 'u-an', 'Nháp'), h(at(-1, '08:32'), 'u-an', 'Đã duyệt', 'Nháp', 'Trong hạn mức, duyệt tự động'), h(at(-1, '16:20'), 'u-tam', 'Đang thực hiện', 'Đã duyệt')],
});
orders.push({
  id: 'o-117', no: 'DH-2611-00117', customerId: 'c3', quoteId: 'q-11', salesRepId: 'u-an', createdBy: 'u-an', date: at(-1, '11:15'), deliveryDate: at(0, '08:30'), deliveryWindow: '08:30–10:30',
  receiveMode: 'Giao tận nơi', locationId: 'c3-l1', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 30 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-117', 1, 'p-do', 6000, 'KG-2611-03', 19_240, 150)], status: 'Đang thực hiện', noteForDispatch: 'Gọi anh Vinh trước 15 phút để mở cổng công trường',
  history: [h(at(-1, '11:15'), 'u-an', 'Nháp'), h(at(-1, '11:16'), 'u-an', 'Đã duyệt', 'Nháp', 'Trong hạn mức, duyệt tự động'), h(at(-1, '16:20'), 'u-tam', 'Đang thực hiện', 'Đã duyệt')],
});
// DH-118: Minh Phát – chuyến chiều CX-077 đã gán TX-0127, chờ tài xế nhận
orders.push({
  id: 'o-118', no: 'DH-2611-00118', customerId: 'c1', contractId: 'hd-014', salesRepId: 'u-an', createdBy: 'u-an', date: at(0, '07:40'), deliveryDate: at(0, '14:00'), deliveryWindow: '14:00–16:00',
  receiveMode: 'Giao tận nơi', locationId: 'c1-l1', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 15 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-118', 1, 'p-ron95', 11_000, 'KG-2611-03', 21_050, 120), pl('o-118', 2, 'p-do', 7000, 'KG-2611-03', 19_240, 100)], status: 'Đang thực hiện',
  history: [h(at(0, '07:40'), 'u-an', 'Nháp'), h(at(0, '07:43'), 'u-an', 'Đã duyệt', 'Nháp', 'Trong hạn mức, duyệt tự động'), h(at(0, '09:05'), 'u-tam', 'Đang thực hiện', 'Đã duyệt')],
});
// DH-119: Phú Lợi – vượt hạn mức + nợ quá hạn 20 ngày → 1 yêu cầu, cấp cuối GĐ (AC-03)
orders.push({
  id: 'o-119', no: 'DH-2611-00119', customerId: 'c2', salesRepId: 'u-bich', createdBy: 'u-bich', date: at(0, '08:46'), deliveryDate: at(1, '08:00'), deliveryWindow: '08:00–10:00',
  receiveMode: 'Giao tận nơi', locationId: 'c2-l1', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 15 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-119', 1, 'p-e5', 10_000, 'KG-2611-03', 20_180, 80), pl('o-119', 2, 'p-ron95', 6500, 'KG-2611-03', 21_050, 80)], status: 'Chờ duyệt', approvalId: 'ap-119',
  noteForDispatch: 'Bồn chỉ nhận tối đa 8.000 L/lần – tách 2 lần xả',
  history: [h(at(0, '08:46'), 'u-bich', 'Nháp'), h(at(0, '08:50'), 'u-bich', 'Chờ duyệt', 'Nháp', 'Vượt hạn mức; có nợ quá hạn 20 ngày')],
});
// DH-120: Minh Phát – vượt hạn mức ~5% → TP KD (AC-02)
orders.push({
  id: 'o-120', no: 'DH-2611-00120', customerId: 'c1', contractId: 'hd-014', salesRepId: 'u-an', createdBy: 'u-an', date: at(0, '08:58'), deliveryDate: at(1, '13:00'), deliveryWindow: '13:00–16:00',
  receiveMode: 'Giao tận nơi', locationId: 'c1-l1', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 15 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-120', 1, 'p-ron95', 20_000, 'KG-2611-03', 21_050, 120), pl('o-120', 2, 'p-do', 19_000, 'KG-2611-03', 19_240, 100)], status: 'Chờ duyệt', approvalId: 'ap-120',
  history: [h(at(0, '08:58'), 'u-an', 'Nháp'), h(at(0, '09:02'), 'u-an', 'Chờ duyệt', 'Nháp', 'Vượt hạn mức công nợ')],
});
// DH-121: Thép Việt Long DO 30.000 – đã duyệt, chờ lên lệnh; KHO1 chỉ còn khả dụng 18.000 (AC-07)
orders.push({
  id: 'o-121', no: 'DH-2611-00121', customerId: 'c6', contractId: 'hd-021', salesRepId: 'u-an', createdBy: 'u-an', date: at(0, '08:10'), deliveryDate: at(1, '07:00'), deliveryWindow: '07:00–11:00',
  receiveMode: 'Giao tận nơi', locationId: 'c6-l1', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 30 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-121', 1, 'p-do', 30_000, 'KG-2611-03', 19_240, 200)], status: 'Đã duyệt', noteForDispatch: 'Có thể giao 2 chuyến trong buổi sáng',
  history: [h(at(0, '08:10'), 'u-an', 'Nháp'), h(at(0, '08:12'), 'u-an', 'Đã duyệt', 'Nháp', 'Trong hạn mức, duyệt tự động')],
});
// DH-122: Sao Nam (trả trước) – tự chở nhận tại kho; LXK tạm giữ chờ tiền về (HM-R3, E12)
orders.push({
  id: 'o-122', no: 'DH-2611-00122', customerId: 'c4', salesRepId: 'u-bich', createdBy: 'u-bich', date: at(0, '07:30'), deliveryDate: at(0, '11:00'), deliveryWindow: '11:00–12:00',
  receiveMode: 'Nhận tại kho', suggestedWarehouseId: 'w1', paymentTerm: 'Trả trước', pricingBasis: 'Xuất kho', billingBasis: 'Lít thực tế',
  lines: [pl('o-122', 1, 'p-ron95', 9000, 'KG-2611-03', 21_050, 90)], status: 'Đang thực hiện',
  history: [h(at(0, '07:30'), 'u-bich', 'Nháp'), h(at(0, '07:31'), 'u-bich', 'Đã duyệt', 'Nháp', 'Khách trả trước – không xét hạn mức. Đã gửi đề nghị thanh toán'), h(at(0, '08:00'), 'u-tam', 'Đang thực hiện', 'Đã duyệt')],
});
// DH-123: nháp
orders.push({
  id: 'o-123', no: 'DH-2611-00123', customerId: 'c3', salesRepId: 'u-an', createdBy: 'u-an', date: at(0, '09:12'), deliveryDate: at(2, '08:00'), deliveryWindow: '08:00–11:00',
  receiveMode: 'Giao tận nơi', locationId: 'c3-l2', suggestedWarehouseId: 'w1', paymentTerm: 'Trả chậm 30 ngày', pricingBasis: 'Xuất kho', billingBasis: 'L15',
  lines: [pl('o-123', 1, 'p-do', 8000, 'KG-2611-03', 19_240, 150)], status: 'Nháp', history: [h(at(0, '09:12'), 'u-an', 'Nháp')],
});

// ---- Lệnh xuất kho & chuyến hôm nay ----
// CX-074: TX-0131 giao Phú Lợi xong (khiếu nại), đang chạy về
const r446 = [reading(1, 'p-e5', 6000, 28.5, 'NC4461', 120_340)];
releases.push({
  id: 'r-446', no: 'LXK-KHO1-2611-00446', orderId: 'o-110', customerId: 'c2', locationId: 'c2-l1', warehouseId: 'w1', plannedOut: at(0, '06:30'),
  lines: [{ id: 'r-446-1', orderLineId: 'o-110-1', productId: 'p-e5', qty: 6000, tankId: 't03', compartments: [{ no: 1, qty: 6000 }] }],
  tripId: 't-74', readings: r446, valveSeal: 'NV446', exportedAt: at(0, '06:52'), exportPeriodCode: 'KG-2611-03', status: 'Đang giao',
  history: [h(at(-1, '15:10'), 'u-tam', 'Mới'), h(at(-1, '15:40'), 'u-tam', 'Đã gán xe', 'Mới'), h(at(-1, '15:52'), 'u-tx131', 'Tài xế đã nhận', 'Đã gán xe'),
    h(at(0, '06:30'), 'u-luc', 'Đang xuất', 'Tài xế đã nhận'), h(at(0, '06:52'), 'u-luc', 'Đã xuất kho', 'Đang xuất'), h(at(0, '07:00'), 'u-tx131', 'Đang giao', 'Đã xuất kho')],
});
trips.push({
  id: 't-74', no: 'CX-2611-00074', vehicleId: 'v4', driverId: 'd131', warehouseId: 'w1', plannedOut: at(0, '06:30'), releaseIds: ['r-446'], status: 'Đang chạy',
  assignedAt: at(-1, '15:40'), acceptedAt: at(-1, '15:52'), departedAt: at(0, '07:00'), pos: { x: 590, y: 380, at: at(0, '09:18'), speed: 38 },
  history: [h(at(-1, '15:40'), 'u-tam', 'Kế hoạch'), h(at(0, '06:30'), 'system', 'Đang chạy', 'Kế hoạch')],
});
deliveries.push({
  id: 'g-446', no: 'PGN-2611-00446', releaseId: 'r-446', customerId: 'c2', locationId: 'c2-l1', status: 'Khách khiếu nại',
  arrivedAt: at(0, '08:22'), finishedAt: at(0, '08:41'), gps: { distanceM: 35, flagged: false },
  seals: [{ no: 1, expected: 'NC4461', actual: 'NC4461', intact: true, photo: true }],
  readings: [{ ...delivered(r446[0], r446[0].l15 - 12, 29, 'Bồn ngầm số 2'), method: 'Barem bồn khách' }],
  receiver: { name: 'Võ Thị Hạnh', title: 'Cửa hàng trưởng', phone: '0918 225 774', signed: true }, opinion: 'Có khiếu nại',
  complaint: { type: 'Số lượng', note: 'Barem bồn của cửa hàng chỉ tăng khoảng 5.900 L15, thiếu ~50 lít so với phiếu xuất', claimedL15: r446[0].l15 - 62 },
  photos: ['barem-truoc.jpg', 'barem-sau.jpg', 'niem-chi-1.jpg'], deviceSignedAt: at(0, '08:41'), serverReceivedAt: at(0, '08:41'),
  history: [h(at(0, '06:52'), 'system', 'Chờ giao'), h(at(0, '08:41'), 'u-tx131', 'Khách khiếu nại', 'Chờ giao', 'Khách khiếu nại số lượng')],
});

// CX-075: TX-0152 giao Minh Phát xong lúc 08:10; hao hụt 0,5% (AC-11)
const r447 = [reading(1, 'p-ron95', 6000, 27.5, 'NC4471', 88_120), reading(2, 'p-ron95', 4170, 27.5, 'NC4472', 41_005)];
const exp447 = r447.reduce((a, r) => a + r.l15, 0);
releases.push({
  id: 'r-447', no: 'LXK-KHO1-2611-00447', orderId: 'o-112', customerId: 'c1', locationId: 'c1-l1', warehouseId: 'w1', plannedOut: at(0, '05:30'),
  lines: [{ id: 'r-447-1', orderLineId: 'o-112-1', productId: 'p-ron95', qty: 10_170, tankId: 't01', compartments: [{ no: 1, qty: 6000 }, { no: 2, qty: 4170 }] }],
  tripId: 't-75', readings: r447, valveSeal: 'NV447', exportedAt: at(0, '05:52'), exportPeriodCode: 'KG-2611-03', status: 'Đã giao',
  history: [h(at(-1, '14:20'), 'u-tam', 'Mới'), h(at(-1, '14:50'), 'u-tam', 'Đã gán xe', 'Mới'), h(at(-1, '15:02'), 'u-tx152', 'Tài xế đã nhận', 'Đã gán xe'),
    h(at(0, '05:30'), 'u-luc', 'Đang xuất', 'Tài xế đã nhận'), h(at(0, '05:52'), 'u-luc', 'Đã xuất kho', 'Đang xuất'), h(at(0, '06:00'), 'u-tx152', 'Đang giao', 'Đã xuất kho'), h(at(0, '08:25'), 'system', 'Đã giao', 'Đang giao')],
});
trips.push({
  id: 't-75', no: 'CX-2611-00075', vehicleId: 'v3', driverId: 'd152', warehouseId: 'w1', plannedOut: at(0, '05:30'), releaseIds: ['r-447'], status: 'Kết thúc',
  assignedAt: at(-1, '14:50'), acceptedAt: at(-1, '15:02'), departedAt: at(0, '06:00'), pos: { x: 520, y: 520, at: at(0, '09:05'), speed: 0 },
  history: [h(at(-1, '14:50'), 'u-tam', 'Kế hoạch'), h(at(0, '05:30'), 'system', 'Đang chạy', 'Kế hoạch'), h(at(0, '09:05'), 'system', 'Kết thúc', 'Đang chạy')],
});
const del447 = Math.round(exp447 * 0.995);
deliveries.push({
  id: 'g-447', no: 'PGN-2611-00447', releaseId: 'r-447', customerId: 'c1', locationId: 'c1-l1', status: 'Đã xác nhận',
  arrivedAt: at(0, '07:48'), finishedAt: at(0, '08:10'), gps: { distanceM: 62, flagged: false },
  seals: r447.map(r => ({ no: r.no, expected: r.seal, actual: r.seal, intact: true, photo: true })),
  readings: [delivered(r447[0], r447[0].l15 - (exp447 - del447), 28, 'Bồn ngầm số 1'), delivered(r447[1], r447[1].l15, 28, 'Bồn ngầm số 1')],
  receiver: { name: 'Trần Văn Lộc', title: 'Thủ kho đại lý', phone: '0903 412 588', signed: true }, opinion: 'Đồng ý', photos: ['dong-ho-sau.jpg'],
  deviceSignedAt: at(0, '08:10'), serverReceivedAt: at(0, '08:25'), clockSkewFlag: false,
  history: [h(at(0, '05:52'), 'system', 'Chờ giao'), h(at(0, '08:10'), 'u-tx152', 'Đã ký – chờ đồng bộ', 'Chờ giao', 'Mất sóng tại điểm giao'), h(at(0, '08:25'), 'system', 'Đã xác nhận', 'Đã ký – chờ đồng bộ', 'Đồng bộ thành công')],
});
{
  const p = P('p-ron95');
  const lines = [invoiceLine(p, del447, 20_930)];
  invoices.push({
    id: 'i-d447', template: '1', symbol: 'C26TXD', customerId: 'c1', orderId: 'o-112', deliveryIds: ['g-447'], date: at(0, '08:10'), dueDate: addDays(at(0, '08:10'), 15),
    lines, total: invoiceTotal(lines), paid: 0, status: 'Nháp', createdAt: at(0, '08:25'), history: [h(at(0, '08:25'), 'system', 'Nháp', undefined, 'Tự sinh từ PGN-2611-00447')],
  });
}

// CX-076: TX-0127 (tài xế đăng nhập app) – 2 điểm giao, đã xuất kho 07:50, đang tới điểm 1
const r448 = [reading(2, 'p-do', 6000, 29.5, 'NC4482', 201_550)];
const r449 = [reading(1, 'p-do', 7000, 29.5, 'NC4491', 195_000), reading(4, 'p-do', 5000, 29.5, 'NC4494', 207_550)];
releases.push({
  id: 'r-448', no: 'LXK-KHO1-2611-00448', orderId: 'o-117', customerId: 'c3', locationId: 'c3-l1', warehouseId: 'w1', plannedOut: at(0, '07:00'),
  lines: [{ id: 'r-448-1', orderLineId: 'o-117-1', productId: 'p-do', qty: 6000, tankId: 't04', compartments: [{ no: 2, qty: 6000 }] }],
  tripId: 't-76', readings: r448, valveSeal: 'NV448', exportedAt: at(0, '07:48'), exportPeriodCode: 'KG-2611-03', status: 'Đang giao',
  history: [h(at(-1, '16:20'), 'u-tam', 'Mới'), h(at(-1, '16:30'), 'u-tam', 'Đã gán xe', 'Mới'), h(at(-1, '16:42'), 'u-tx127', 'Tài xế đã nhận', 'Đã gán xe'),
    h(at(0, '07:12'), 'u-luc', 'Đang xuất', 'Tài xế đã nhận'), h(at(0, '07:48'), 'u-luc', 'Đã xuất kho', 'Đang xuất'), h(at(0, '07:55'), 'u-tx127', 'Đang giao', 'Đã xuất kho')],
});
releases.push({
  id: 'r-449', no: 'LXK-KHO1-2611-00449', orderId: 'o-116', customerId: 'c6', locationId: 'c6-l1', warehouseId: 'w1', plannedOut: at(0, '07:00'),
  lines: [{ id: 'r-449-1', orderLineId: 'o-116-1', productId: 'p-do', qty: 12_000, tankId: 't05', compartments: [{ no: 1, qty: 7000 }, { no: 4, qty: 5000 }] }],
  tripId: 't-76', readings: r449, valveSeal: 'NV449', exportedAt: at(0, '07:48'), exportPeriodCode: 'KG-2611-03', status: 'Đang giao',
  history: [h(at(-1, '16:20'), 'u-tam', 'Mới'), h(at(-1, '16:30'), 'u-tam', 'Đã gán xe', 'Mới'), h(at(-1, '16:42'), 'u-tx127', 'Tài xế đã nhận', 'Đã gán xe'),
    h(at(0, '07:12'), 'u-luc', 'Đang xuất', 'Tài xế đã nhận'), h(at(0, '07:48'), 'u-luc', 'Đã xuất kho', 'Đang xuất'), h(at(0, '07:55'), 'u-tx127', 'Đang giao', 'Đã xuất kho')],
});
trips.push({
  id: 't-76', no: 'CX-2611-00076', vehicleId: 'v1', driverId: 'd127', assistant: 'Lê Hoàng Phúc', warehouseId: 'w1', plannedOut: at(0, '07:00'), releaseIds: ['r-448', 'r-449'], status: 'Đang chạy',
  assignedAt: at(-1, '16:30'), acceptedAt: at(-1, '16:42'), departedAt: at(0, '07:55'), pos: { x: 470, y: 482, at: at(0, '09:19'), speed: 22 },
  history: [h(at(-1, '16:30'), 'u-tam', 'Kế hoạch'), h(at(0, '07:12'), 'system', 'Đang chạy', 'Kế hoạch')],
});
deliveries.push(
  { id: 'g-448', no: 'PGN-2611-00448', releaseId: 'r-448', customerId: 'c3', locationId: 'c3-l1', status: 'Chờ giao', history: [h(at(0, '07:48'), 'system', 'Chờ giao')] },
  { id: 'g-449', no: 'PGN-2611-00449', releaseId: 'r-449', customerId: 'c6', locationId: 'c6-l1', status: 'Chờ giao', history: [h(at(0, '07:48'), 'system', 'Chờ giao')] },
);

// LXK-450: HTX Thống Nhất – tạm giữ công nợ (khóa bán)
releases.push({
  id: 'r-450', no: 'LXK-KHO1-2611-00450', orderId: 'o-115', customerId: 'c5', locationId: 'c5-l1', warehouseId: 'w1', plannedOut: at(0, '13:00'),
  lines: [{ id: 'r-450-1', orderLineId: 'o-115-1', productId: 'p-do', qty: 5000, tankId: 't04', compartments: [] }],
  status: 'Tạm giữ – công nợ', holdReason: 'Khách bị khóa bán: nợ quá hạn 45 ngày (KTT Bùi Thanh Mai, 24/11)',
  history: [h(at(-2, '09:00'), 'u-tam', 'Mới'), h(at(-2, '16:10'), 'system', 'Tạm giữ – công nợ', 'Mới', 'HM-R2: khách bị khóa bán')],
});
// LXK-451: chuyến chiều CX-077 – đã gán TX-0127, chờ nhận (SLA 30 phút)
releases.push({
  id: 'r-451', no: 'LXK-KHO1-2611-00451', orderId: 'o-118', customerId: 'c1', locationId: 'c1-l1', warehouseId: 'w1', plannedOut: at(0, '12:30'),
  lines: [
    { id: 'r-451-1', orderLineId: 'o-118-1', productId: 'p-ron95', qty: 11_000, tankId: 't02', compartments: [{ no: 1, qty: 7000 }, { no: 3, qty: 4000 }] },
    { id: 'r-451-2', orderLineId: 'o-118-2', productId: 'p-do', qty: 7000, tankId: 't05', compartments: [{ no: 2, qty: 7000 }] },
  ],
  tripId: 't-77', status: 'Đã gán xe',
  history: [h(at(0, '09:00'), 'u-tam', 'Mới'), h(at(0, '09:05'), 'u-tam', 'Đã gán xe', 'Mới')],
});
trips.push({
  id: 't-77', no: 'CX-2611-00077', vehicleId: 'v2', driverId: 'd127', warehouseId: 'w1', plannedOut: at(0, '12:30'), releaseIds: ['r-451'], status: 'Kế hoạch', assignedAt: at(0, '09:05'),
  history: [h(at(0, '09:05'), 'u-tam', 'Kế hoạch')],
});
// LXK-452: Sao Nam nhận tại kho – tạm giữ chờ tiền trả trước
releases.push({
  id: 'r-452', no: 'LXK-KHO1-2611-00452', orderId: 'o-122', customerId: 'c4', warehouseId: 'w1', plannedOut: at(0, '11:00'),
  lines: [{ id: 'r-452-1', orderLineId: 'o-122-1', productId: 'p-ron95', qty: 9000, tankId: 't01', compartments: [] }],
  customerVehicle: { plate: '51C-902.17', driver: 'Tạ Văn Khải', idNo: '079088004512', permit: 'GP-HNG-2026-3317', letter: 'GGT-SN-1125' },
  status: 'Tạm giữ – công nợ', holdReason: 'Khách trả trước: chưa nhận đủ tiền (0 / 188.640.000 ₫)',
  history: [h(at(0, '08:00'), 'u-tam', 'Mới'), h(at(0, '08:00'), 'system', 'Tạm giữ – công nợ', 'Mới', 'HM-R3: khách trả trước chưa đủ tiền')],
});

// ---------------- Báo giá ----------------
const quotes: Quote[] = [
  {
    id: 'q-10', no: 'BG-2611-00010', customerId: 'c2', salesRepId: 'u-bich', createdBy: 'u-bich', date: at(-5, '10:00'), validUntil: at(-3, '23:59'), receiveMode: 'Giao tận nơi', locationId: 'c2-l1', warehouseId: 'w1',
    paymentTerm: 'Trả chậm 15 ngày', lines: [pl('q-10', 1, 'p-ron95', 12_000, 'KG-2611-03', 21_050, 80)], status: 'Khách từ chối', sentVia: 'Zalo', sentAt: at(-5, '10:20'), rejectReason: 'Giá cao', orderIds: [],
    history: [h(at(-5, '10:00'), 'u-bich', 'Nháp'), h(at(-5, '10:05'), 'u-bich', 'Đã duyệt', 'Nháp'), h(at(-5, '10:20'), 'u-bich', 'Đã gửi', 'Đã duyệt', 'Gửi qua Zalo'), h(at(-4, '15:00'), 'u-bich', 'Khách từ chối', 'Đã gửi', 'Giá cao')],
  },
  {
    id: 'q-11', no: 'BG-2611-00011', customerId: 'c3', salesRepId: 'u-an', createdBy: 'u-an', date: at(-1, '09:00'), validUntil: at(0, '15:00'), receiveMode: 'Giao tận nơi', locationId: 'c3-l1', warehouseId: 'w1',
    paymentTerm: 'Trả chậm 30 ngày', lines: [pl('q-11', 1, 'p-do', 20_000, 'KG-2611-03', 19_240, 150)], status: 'Đã chốt', sentVia: 'Email', sentAt: at(-1, '09:20'), orderIds: ['o-117'],
    history: [h(at(-1, '09:00'), 'u-an', 'Nháp'), h(at(-1, '09:02'), 'u-an', 'Đã duyệt', 'Nháp'), h(at(-1, '09:20'), 'u-an', 'Đã gửi', 'Đã duyệt', 'Gửi qua email'), h(at(-1, '11:15'), 'u-an', 'Đã chốt', 'Đã gửi', 'Tạo đơn DH-2611-00117')],
  },
  {
    id: 'q-12', no: 'BG-2611-00012', customerId: 'c7', salesRepId: 'u-an', createdBy: 'u-an', date: at(0, '08:15'), validUntil: at(0, '15:00'), receiveMode: 'Giao tận nơi', locationId: 'c7-l1', warehouseId: 'w1',
    paymentTerm: 'Trả trước', lines: [pl('q-12', 1, 'p-do', 15_000, 'KG-2611-03', 19_240, 80), pl('q-12', 2, 'p-ron95', 5000, 'KG-2611-03', 21_050, 60)], status: 'Đã gửi', sentVia: 'Zalo', sentAt: at(0, '08:30'), orderIds: [],
    note: 'Giá tạm tính theo kỳ KG-2611-03; giá chính thức theo kỳ hiệu lực tại thời điểm xuất kho.',
    history: [h(at(0, '08:15'), 'u-an', 'Nháp'), h(at(0, '08:20'), 'u-an', 'Đã duyệt', 'Nháp'), h(at(0, '08:30'), 'u-an', 'Đã gửi', 'Đã duyệt', 'Gửi qua Zalo')],
  },
  {
    id: 'q-13', no: 'BG-2611-00013', customerId: 'c2', salesRepId: 'u-bich', createdBy: 'u-bich', date: at(0, '08:05'), validUntil: at(0, '15:00'), receiveMode: 'Giao tận nơi', locationId: 'c2-l1', warehouseId: 'w1',
    paymentTerm: 'Trả chậm 15 ngày', lines: [pl('q-13', 1, 'p-e5', 16_000, 'KG-2611-03', 20_180, 350)], status: 'Chờ duyệt', orderIds: [],
    note: 'Khách so sánh giá với đầu mối khác, đề nghị CK 350 đ/lít cho lô 16.000 L',
    history: [h(at(0, '08:05'), 'u-bich', 'Nháp'), h(at(0, '08:12'), 'u-bich', 'Chờ duyệt', 'Nháp', 'CK 350 đ/lít vượt mức TP KD')],
  },
  {
    id: 'q-14', no: 'BG-2611-00014', customerId: 'c6', salesRepId: 'u-an', createdBy: 'u-an', date: at(0, '09:10'), validUntil: at(0, '15:00'), receiveMode: 'Giao tận nơi', locationId: 'c6-l2', warehouseId: 'w2',
    paymentTerm: 'Trả chậm 30 ngày', lines: [pl('q-14', 1, 'p-e5', 8000, 'KG-2611-03', 20_600, 150)], status: 'Nháp', orderIds: [],
    history: [h(at(0, '09:10'), 'u-an', 'Nháp')],
  },
];

// ---------------- Duyệt ----------------
const approvals: ApprovalRequest[] = [
  {
    id: 'ap-119', docType: 'Đơn hàng', docId: 'o-119', docNo: 'DH-2611-00119', customerId: 'c2', requestedBy: 'u-bich', requestedAt: at(0, '08:50'),
    violations: [
      { code: 'CREDIT', label: 'Vượt hạn mức công nợ', detail: 'Vượt khoảng 2,8% hạn mức', level: 'TPKD' },
      { code: 'OVERDUE', label: 'Có nợ quá hạn', detail: '1 HĐ quá hạn, lâu nhất 20 ngày', level: 'GD' },
    ],
    finalLevel: 'GD', currentLevel: 'TPKD', status: 'Chờ duyệt', decisions: [],
  },
  {
    id: 'ap-120', docType: 'Đơn hàng', docId: 'o-120', docNo: 'DH-2611-00120', customerId: 'c1', requestedBy: 'u-an', requestedAt: at(0, '09:02'),
    violations: [{ code: 'CREDIT', label: 'Vượt hạn mức công nợ', detail: 'Vượt khoảng 4,8% hạn mức', level: 'TPKD' }],
    finalLevel: 'TPKD', currentLevel: 'TPKD', status: 'Chờ duyệt', decisions: [],
  },
  {
    id: 'ap-q13', docType: 'Báo giá', docId: 'q-13', docNo: 'BG-2611-00013', customerId: 'c2', requestedBy: 'u-bich', requestedAt: at(0, '08:12'),
    violations: [{ code: 'DISCOUNT', label: 'Chiết khấu vượt mức NV', detail: 'CK 350 đ/lít > mức TP KD 300 đ/lít', level: 'GD' }],
    finalLevel: 'GD', currentLevel: 'TPKD', status: 'Chờ duyệt', decisions: [],
  },
  {
    id: 'ap-r450', docType: 'Lệnh xuất kho', docId: 'r-450', docNo: 'LXK-KHO1-2611-00450', customerId: 'c5', requestedBy: 'system', requestedAt: at(-2, '16:10'),
    violations: [{ code: 'LOCKED', label: 'Khách đang khóa bán', detail: 'Nợ quá hạn 45 ngày, đang đối chiếu công nợ', level: 'GD' }],
    finalLevel: 'GD', currentLevel: 'GD', status: 'Chờ duyệt', decisions: [],
  },
];

// ---------------- Biên bản ----------------
const lossReports: LossReport[] = [
  {
    id: 'lr-447', no: 'BBHH-2611-00012', kind: 'Hao hụt', deliveryId: 'g-447', releaseId: 'r-447', openedAt: at(0, '08:25'),
    reason: 'Hao hụt vận chuyển 0,50% vượt định mức 0,30%', exportL15: exp447, deliverL15: del447, normPct: 0.3, status: 'Mở',
    history: [h(at(0, '08:25'), 'system', 'Mở', undefined, 'Tự mở khi PGN xác nhận (GN-R2)')],
  },
  {
    id: 'lr-446', no: 'BBKN-2611-00004', kind: 'Khiếu nại số lượng', deliveryId: 'g-446', releaseId: 'r-446', openedAt: at(0, '08:41'),
    reason: 'Khách khiếu nại thiếu ~50 lít theo barem bồn', exportL15: r446[0].l15, deliverL15: r446[0].l15 - 12, normPct: 0.3, status: 'Mở',
    history: [h(at(0, '08:41'), 'system', 'Mở', undefined, 'Khách chọn "Có khiếu nại số lượng" trên PGN')],
  },
];

// ---------------- Sao kê ----------------
const bankTxns: BankTxn[] = [
  { id: 'bt-1', bankRef: 'FT26330112233', at: at(0, '08:46'), amount: invoices.find(i => i.number === '0001234')!.total, fromAccount: '0071000123456', fromName: 'CONG TY TNHH XANG DAU MINH PHAT', content: 'TT HD 0001234 MINH PHAT', toAccount: '0071000888999', status: 'Mới', allocations: [] },
  { id: 'bt-2', bankRef: 'FT26330145566', at: at(0, '09:02'), amount: 500_000_000, fromAccount: '19034567890123', fromName: 'CTY CP XAY DUNG HOA BINH DONG', content: 'HBD THANH TOAN TIEN DAU T11', toAccount: '0071000888999', status: 'Mới', allocations: [] },
  { id: 'bt-3', bankRef: 'FT26330178899', at: at(0, '09:10'), amount: 188_640_000, fromAccount: '0421000987654', fromName: 'CONG TY TNHH VAN TAI SAO NAM', content: 'SAO NAM CK DH-2611-00122', toAccount: '0071000888999', status: 'Mới', allocations: [] },
  { id: 'bt-4', bankRef: 'FT26330101010', at: at(0, '07:58'), amount: 120_000_000, fromAccount: '0601234567', fromName: 'NGUYEN THI HOA', content: 'THANH TOAN TIEN HANG', toAccount: '0071000888999', status: 'Chưa xác định', allocations: [] },
  { id: 'bt-5', bankRef: 'IN26330000001', at: at(0, '06:00'), amount: 1_245_300, fromAccount: 'VCB', fromName: 'NGAN HANG TMCP NGOAI THUONG VN', content: 'TRA LAI TIEN GUI KY HAN THANG 11', toAccount: '0071000888999', status: 'Chưa xác định', allocations: [] },
  { id: 'bt-6', bankRef: 'FT26329054321', at: at(-1, '15:20'), amount: 100_000_000, fromAccount: '0181003456789', fromName: 'CUA HANG XANG DAU PHU LOI', content: 'PHU LOI TT 0001102', toAccount: '0071000888999', status: 'Đã hạch toán', matchRule: 1, customerId: 'c2', allocations: [{ invoiceId: 'i-0001102', amount: 100_000_000 }], confirmedBy: 'system' },
  { id: 'bt-7', bankRef: 'FT26328077777', at: at(-2, '10:12'), amount: invoices.find(i => i.number === '0001145')!.total, fromAccount: '19034567890123', fromName: 'CTY CP XAY DUNG HOA BINH DONG', content: 'HBD TT HOA DON 0001145', toAccount: '0071000888999', status: 'Đã hạch toán', matchRule: 1, customerId: 'c3', allocations: [{ invoiceId: 'i-0001145', amount: invoices.find(i => i.number === '0001145')!.total }], confirmedBy: 'system' },
  { id: 'bt-8', bankRef: 'FT26327012345', at: at(-3, '14:40'), amount: 24_000_000, fromAccount: '0051000777123', fromName: 'PHAN VAN QUY', content: 'HTX THONG NHAT 0305678901 TRA NO', toAccount: '0071000888999', status: 'Đã hạch toán', matchRule: 4, customerId: 'c5', allocations: [{ invoiceId: 'i-0001055', amount: 24_000_000 }], confirmedBy: 'u-lan' },
];

// ---------------- Khác ----------------
const notifications: Notification[] = [
  { id: 'n1', at: at(0, '09:05'), to: ['u-tx127'], title: 'Có lệnh mới', body: 'CX-2611-00077 · Kho Nhà Bè 12:30 → Minh Phát (RON 95 11.000 L, DO 7.000 L)', link: '/trips/t-77', kind: 'info' },
  { id: 'n2', at: at(0, '09:02'), to: ['TPKD'], title: 'Đơn chờ duyệt', body: 'DH-2611-00120 · Minh Phát · vượt hạn mức ~4,8%', link: '/approvals', kind: 'warn' },
  { id: 'n3', at: at(0, '08:50'), to: ['TPKD', 'GD'], title: 'Đơn chờ duyệt', body: 'DH-2611-00119 · Phú Lợi · vượt hạn mức + nợ quá hạn 20 ngày', link: '/approvals', kind: 'warn' },
  { id: 'n4', at: at(0, '08:41'), to: ['NVKD', 'DIEUDO', 'TPKD'], title: 'Khách khiếu nại số lượng', body: 'PGN-2611-00446 · Phú Lợi · thiếu ~50 lít theo barem', link: '/claims', kind: 'danger' },
  { id: 'n5', at: at(0, '08:25'), to: ['THUKHO', 'DIEUDO', 'GD'], title: 'Hao hụt vượt định mức', body: 'PGN-2611-00447 · Minh Phát · 0,50% > 0,30%', link: '/claims', kind: 'danger' },
  { id: 'n6', at: at(0, '08:25'), to: ['KTBH'], title: 'HĐ nháp chờ phát hành', body: 'Từ PGN-2611-00447 · Minh Phát', link: '/invoices', kind: 'info' },
  { id: 'n7', at: at(-1, '09:32'), to: ['KTBH'], title: 'Hóa đơn phát hành lỗi', body: 'DH-2611-00113 · Thép Việt Long · ERR_MST_20', link: '/invoices', kind: 'danger' },
  { id: 'n8', at: at(-1, '16:30'), to: ['u-tx127'], title: 'Có lệnh mới', body: 'CX-2611-00076 · Kho Nhà Bè 07:00 → 2 điểm giao (DO 18.000 L)', link: '/trips/t-76', kind: 'info', read: true },
];

const dunning: DunningLog[] = [
  { id: 'dn1', customerId: 'c2', invoiceId: 'i-0001102', at: at(-6, '09:00'), by: 'system', channel: 'Tự động', result: 'Gửi nhắc nợ quá hạn 1 ngày qua Zalo' },
  { id: 'dn2', customerId: 'c2', invoiceId: 'i-0001102', at: at(-1, '14:00'), by: 'u-bich', channel: 'Gọi điện', result: 'Khách hẹn trả 100 tr hôm nay, phần còn lại cuối tuần', promiseDate: at(2, '00:00') },
  { id: 'dn3', customerId: 'c5', invoiceId: 'i-0001055', at: at(-3, '10:00'), by: 'u-bich', channel: 'Gặp trực tiếp', result: 'Khách đề nghị đối chiếu lại công nợ tháng 9', promiseDate: at(4, '00:00') },
];

const journal: JournalEntry[] = [
  { id: 'j1', at: at(0, '05:52'), event: 'LXK Đã xuất kho', docNo: 'LXK-KHO1-2611-00447', debit: '157', credit: '156 (KHO1)', amount: exp447 * 18_420 },
  { id: 'j2', at: at(0, '08:25'), event: 'PGN Đã xác nhận', docNo: 'PGN-2611-00447', debit: '632', credit: '157', amount: del447 * 18_420 },
  { id: 'j3', at: at(0, '08:25'), event: 'Hao hụt trong định mức', docNo: 'PGN-2611-00447', debit: '632', credit: '157', amount: Math.round(exp447 * 0.003) * 18_420 },
  { id: 'j4', at: at(0, '07:48'), event: 'LXK Đã xuất kho', docNo: 'LXK-KHO1-2611-00448', debit: '157', credit: '156 (KHO1)', amount: r448[0].l15 * 16_980 },
  { id: 'j5', at: at(0, '07:48'), event: 'LXK Đã xuất kho', docNo: 'LXK-KHO1-2611-00449', debit: '157', credit: '156 (KHO1)', amount: (r449[0].l15 + r449[1].l15) * 16_980 },
];

export const SEED_VERSION = 3;

export function createSeed(): ErpState {
  const s: ErpState = structuredClone({
    version: SEED_VERSION, users, products, warehouses, pricePeriods, customers, contracts, vehicles, drivers,
    quotes, orders: [...orders].sort((a, b) => b.no.localeCompare(a.no)), approvals, releases, trips, deliveries, lossReports,
    invoices, bankTxns, receipts: [], dunning, journal, notifications,
    seq: { BG: 14, DH: 123, LXKKHO1: 452, LXKKHO2: 215, CX: 77, PGN: 452, PT: 34, BBHH: 12, BBKN: 4, HD: 1240 },
    appliedPeriod: 'KG-2611-03',
  });
  // Tính lại lý do duyệt từ quy tắc để thẻ duyệt khớp số liệu thật (DUY-R1)
  for (const ap of s.approvals) {
    const role = s.users.find(u => u.id === ap.requestedBy)?.role;
    if (ap.docType === 'Đơn hàng') {
      const o = s.orders.find(x => x.id === ap.docId)!;
      const r = checkOrder(s, o, role);
      if (r.violations.length) { ap.violations = r.violations; ap.finalLevel = r.finalLevel!; }
    } else if (ap.docType === 'Báo giá') {
      const q = s.quotes.find(x => x.id === ap.docId)!;
      const r = checkQuote(s, q, role);
      if (r.violations.length) { ap.violations = r.violations; ap.finalLevel = r.finalLevel!; }
    }
  }
  return s;
}
