// Kiểu dữ liệu dùng chung cho luồng bán buôn (SPEC-BH-10).
// Mọi thời điểm lưu dạng ISO string (giờ địa phương +07:00).

export type ID = string;
export type ISO = string;

export type Role =
  | 'NVKD' | 'TPKD' | 'GD' | 'DIEUDO' | 'THUKHO' | 'TAIXE'
  | 'KTBH' | 'KTCN' | 'THUQUY' | 'KTT'
  | 'QLK' | 'STT';                 // SPEC-BH-50: quản lý kênh, Sales thị trường (người ngoài)

export interface User {
  id: ID;
  name: string;
  role: Role;
  title: string;
  phone?: string;
  warehouseId?: ID;
}

export type Unit = 'lít' | 'kg';
export type ProductGroup = 'gasoline' | 'diesel';

export interface Product {
  id: ID;
  code: string;
  name: string;
  short: string;
  unit: Unit;
  group: ProductGroup;
  vatRate: number;          // 0.1
  bvmtPerLiter: number;     // thuế BVMT đ/lít (đã gồm trong giá)
  density15: number;        // tỷ trọng 15°C điển hình (kg/m3)
  lossNormPct: number;      // định mức hao hụt vận chuyển, %
  color: string;            // màu nhận diện ngăn bồn
}

export interface Warehouse {
  id: ID;
  code: string;
  name: string;
  region: Region;
  address: string;
  x: number; y: number;     // toạ độ trên bản đồ mô phỏng
  tanks: { id: ID; code: string; productId: ID }[];
  stockL15: Record<ID, number>;   // tồn sổ sách L15 theo mặt hàng
  avgCost: Record<ID, number>;    // giá vốn bình quân đ/lít (chưa thuế)
}

export type Region = 'V1' | 'V2';

export interface PricePeriod {
  id: ID;
  code: string;
  effectiveFrom: ISO;
  base: Record<ID, Record<Region, number>>;  // giá cơ sở đ/lít đã gồm thuế
}

export interface DeliveryLocation {
  id: ID;
  name: string;
  address: string;
  region: Region;
  receiver: string;
  phone: string;
  x: number; y: number;
  tankNote?: string;
}

export type CustomerType = 'Đại lý' | 'Cửa hàng' | 'Công nghiệp' | 'Vận tải';

export interface Customer {
  id: ID;
  code: string;
  name: string;
  short: string;
  type: CustomerType;
  taxCode: string;
  billingAddress: string;
  salesRepId: ID;
  creditLimit: number;
  paymentTermDays: number;
  prepaid: boolean;
  salesLock?: { by: ID; at: ISO; reason: string };
  contractId?: ID;
  discountPolicy: { source: string; perLiter: Record<ID, number> };
  bankAccounts: string[];        // STK người chuyển đã ghi nhận
  virtualAccount?: string;       // tài khoản định danh riêng
  locations: DeliveryLocation[];
  prepaidBalance: number;        // tiền trả trước chưa phân bổ
  pricingBasis: 'Xuất kho' | 'Duyệt đơn';
  billingBasis: 'L15' | 'Lít thực tế';
  autoInvoice: boolean;          // hồ sơ đã xác minh → phát hành tự động (Q8)
  isProspect?: boolean;          // khách tiềm năng: chưa đủ hồ sơ, chưa tạo đơn được
  autoDunning: boolean;          // Q13: cho phép tắt nhắc nợ tự động theo khách
}

export interface Contract {
  id: ID;
  code: string;
  customerId: ID;
  from: ISO; to: ISO;
  committedLiters: number;
  deliveredLiters: number;
  formula: string;
}

export interface HistoryEntry {
  at: ISO;
  by: ID;            // user id hoặc 'system'
  from?: string;
  to: string;
  note?: string;
}

// ---------- Báo giá ----------
export type QuoteStatus =
  | 'Nháp' | 'Chờ duyệt' | 'Đã duyệt' | 'Đã gửi' | 'Đã chốt'
  | 'Khách từ chối' | 'Hết hiệu lực' | 'Đã hủy';

export interface PricedLine {
  id: ID;
  productId: ID;
  qty: number;
  periodCode: string;
  basePrice: number;
  discount: number;
  price: number;           // giá bán đã gồm thuế
  // SPEC-BH-50 – dòng qua kênh Sales thị trường
  commissionRate?: number; // mức hoa hồng / biên kênh đ/lít theo chính sách
  giveaway?: number;       // Sales nhường cho khách đ/lít (nằm trong discount)
  commissionUnit?: number; // hoa hồng đ/lít sau nhường
}

export interface Quote {
  version?: number;               // backend: chống ghi đè khi sửa (NK-R3)
  id: ID;
  no: string;
  customerId: ID;
  prospect?: { name: string; taxCode: string; contact: string };
  salesRepId: ID;
  createdBy: ID;
  date: ISO;
  validUntil: ISO;
  receiveMode: 'Giao tận nơi' | 'Nhận tại kho';
  locationId?: ID;
  warehouseId: ID;
  paymentTerm: string;
  lines: PricedLine[];
  status: QuoteStatus;
  sentVia?: 'Zalo' | 'Email';
  sentAt?: ISO;
  rejectReason?: string;
  note?: string;
  orderIds: ID[];
  history: HistoryEntry[];
  channel?: 'Sales thị trường';   // SPEC-BH-50; không có = nội bộ
  partnerId?: ID;
  internalOwnerId?: ID;
}

// ---------- Đơn hàng ----------
export type OrderStatus =
  | 'Nháp' | 'Chờ duyệt' | 'Bị trả lại' | 'Đã duyệt' | 'Đang thực hiện'
  | 'Tạm giữ' | 'Đã giao đủ' | 'Đóng thiếu' | 'Hoàn tất' | 'Đã hủy'
  | 'Chờ xác minh';                // KB-R4: đơn đầu của khách qua kênh Sales thị trường

export interface OrderLine extends PricedLine {
  // số lượng đã lên lệnh / đã giao / đã HĐ được tính từ chứng từ con
}

export interface Order {
  version?: number;               // backend: chống ghi đè khi sửa (NK-R3)
  id: ID;
  no: string;
  customerId: ID;
  quoteId?: ID;
  contractId?: ID;
  salesRepId: ID;
  createdBy: ID;
  date: ISO;
  deliveryDate: ISO;       // ngày giao yêu cầu (bắt đầu khung giờ)
  deliveryWindow: string;  // '13:00–16:00'
  receiveMode: 'Giao tận nơi' | 'Nhận tại kho';
  locationId?: ID;
  suggestedWarehouseId?: ID;
  paymentTerm: string;
  pricingBasis: 'Xuất kho' | 'Duyệt đơn';
  billingBasis: 'L15' | 'Lít thực tế';
  lines: OrderLine[];
  noteForDispatch?: string;
  status: OrderStatus;
  prevStatus?: OrderStatus;
  approvalId?: ID;
  approvalCondition?: string;
  shortCloseReason?: string;
  history: HistoryEntry[];
  channel?: 'Sales thị trường';
  partnerId?: ID;
  internalOwnerId?: ID;
}

// ---------- Duyệt ----------
export type ApproverLevel = 'TPKD' | 'GD';
export type ViolationCode =
  | 'DISCOUNT' | 'CREDIT' | 'OVERDUE' | 'LOCKED' | 'BELOW_COST' | 'OVER_TOLERANCE' | 'PREPAID'
  | 'CHANNEL_DISCOUNT';

export interface Violation {
  code: ViolationCode;
  label: string;
  detail: string;
  level: ApproverLevel;
}

export interface ApprovalRequest {
  id: ID;
  docType: 'Báo giá' | 'Đơn hàng' | 'Lệnh xuất kho';
  docId: ID;
  docNo: string;
  customerId: ID;
  requestedBy: ID;
  requestedAt: ISO;
  violations: Violation[];
  finalLevel: ApproverLevel;
  currentLevel: ApproverLevel;
  status: 'Chờ duyệt' | 'Đã duyệt' | 'Trả lại';
  decisions: { by: ID; at: ISO; action: 'Duyệt' | 'Trả lại' | 'Chuyển cấp'; note?: string; condition?: string }[];
}

// ---------- Xe, tài xế ----------
export interface Compartment { no: number; capacity: number }

export interface Vehicle {
  id: ID;
  plate: string;
  model: string;
  compartments: Compartment[];
  docs: { name: string; expires: ISO }[];
}

export interface Driver {
  id: ID;
  userId: ID;
  code: string;
  name: string;
  phone: string;
  onShift: boolean;
  certs: { name: string; expires: ISO }[];
}

// ---------- Lệnh xuất kho, chuyến ----------
export type ReleaseStatus =
  | 'Mới' | 'Tạm giữ – công nợ' | 'Đã gán xe' | 'Tài xế đã nhận' | 'Đang xuất'
  | 'Đã xuất kho' | 'Đang giao' | 'Đã giao' | 'Đã hủy';

export interface ReleaseLine {
  id: ID;
  orderLineId: ID;
  productId: ID;
  qty: number;                 // số lượng lệnh (lít)
  tankId?: ID;
  compartments: { no: number; qty: number }[];
}

export interface CompartmentReading {
  no: number;
  productId: ID;
  meterStart: number;
  meterEnd: number;
  liters: number;
  tempC: number;
  density15: number;
  vcf: number;
  l15: number;
  seal: string;
}

export interface ReleaseOrder {
  id: ID;
  no: string;
  orderId: ID;
  customerId: ID;
  locationId?: ID;
  warehouseId: ID;
  plannedOut: ISO;
  lines: ReleaseLine[];
  tripId?: ID;
  customerVehicle?: { plate: string; driver: string; idNo: string; permit: string; letter: string };
  readings?: CompartmentReading[];
  valveSeal?: string;
  exportedAt?: ISO;
  exportPeriodCode?: string;   // kỳ giá chốt khi xuất (GIA-R4)
  status: ReleaseStatus;
  holdReason?: string;
  rejectReason?: string;
  history: HistoryEntry[];
}

export type TripStatus = 'Kế hoạch' | 'Đang chạy' | 'Kết thúc' | 'Đã hủy';

export interface Trip {
  id: ID;
  no: string;
  vehicleId: ID;
  driverId: ID;
  assistant?: string;
  warehouseId: ID;
  plannedOut: ISO;
  releaseIds: ID[];
  status: TripStatus;
  assignedAt?: ISO;
  acceptedAt?: ISO;
  departedAt?: ISO;
  pos?: { x: number; y: number; at: ISO; speed: number };
  history: HistoryEntry[];
}

// ---------- Phiếu giao nhận ----------
export type DeliveryStatus = 'Chờ giao' | 'Đã ký – chờ đồng bộ' | 'Khách khiếu nại' | 'Đã xác nhận';

export interface DeliveryReading {
  no: number;
  productId: ID;
  liters: number;
  tempC: number;
  density15: number;
  vcf: number;
  l15: number;
  method: 'Đồng hồ xe' | 'Barem bồn khách';
  customerTank: string;
}

export interface DeliveryNote {
  id: ID;
  no: string;
  releaseId: ID;
  customerId: ID;
  locationId?: ID;
  status: DeliveryStatus;
  arrivedAt?: ISO;
  finishedAt?: ISO;
  gps?: { distanceM: number; flagged: boolean };
  seals?: { no: number; expected: string; actual: string; intact: boolean; photo: boolean }[];
  readings?: DeliveryReading[];
  receiver?: { name: string; title: string; phone: string; signed: boolean };
  opinion?: 'Đồng ý' | 'Có khiếu nại';
  complaint?: { type: 'Số lượng' | 'Chất lượng' | 'Khác'; note: string; claimedL15?: number };
  photos?: string[];
  deviceSignedAt?: ISO;
  serverReceivedAt?: ISO;
  clockSkewFlag?: boolean;
  history: HistoryEntry[];
}

export type LossStatus = 'Mở' | 'Đã xác định lỗi' | 'Đóng';

export interface LossReport {
  id: ID;
  no: string;
  kind: 'Hao hụt' | 'Khiếu nại số lượng';
  deliveryId: ID;
  releaseId: ID;
  openedAt: ISO;
  reason: string;
  exportL15: number;
  deliverL15: number;
  normPct: number;
  status: LossStatus;
  cause?: 'Khách quan' | 'Lỗi cá nhân';
  faultUserId?: ID;
  conclusion?: string;
  agreedL15?: number;
  history: HistoryEntry[];
}

// ---------- Hóa đơn ----------
export type InvoiceStatus =
  | 'Nháp' | 'Đã gửi CQT' | 'Lỗi phát hành' | 'Đã cấp mã' | 'Đã gửi khách'
  | 'Đã điều chỉnh' | 'Bị thay thế' | 'Đã hủy nháp';

export interface InvoiceLine {
  productId: ID;
  qty: number;
  priceInclVat: number;
  unitPrice: number;   // chưa GTGT
  amount: number;      // chưa GTGT
  vatRate: number;
  vat: number;
}

export interface Invoice {
  id: ID;
  template: string;    // mẫu số
  symbol: string;      // ký hiệu
  number?: string;     // số HĐ
  cqtCode?: string;
  customerId: ID;
  orderId: ID;
  deliveryIds: ID[];
  date: ISO;
  dueDate: ISO;
  lines: InvoiceLine[];
  total: number;       // tổng thanh toán
  paid: number;
  status: InvoiceStatus;
  error?: string;
  retries?: number;
  adjustsId?: ID;
  createdAt: ISO;
  history: HistoryEntry[];
}

// ---------- Thu tiền ----------
export type TxnStatus = 'Mới' | 'Tự khớp' | 'Gợi ý' | 'Chưa xác định' | 'Đã hạch toán' | 'Không thuộc bán hàng';

export interface Allocation { invoiceId: ID; amount: number }

export interface BankTxn {
  id: ID;
  bankRef: string;
  at: ISO;
  amount: number;
  fromAccount: string;
  fromName: string;
  content: string;
  toAccount: string;
  status: TxnStatus;
  matchRule?: 1 | 2 | 3 | 4;
  customerId?: ID;
  allocations: Allocation[];
  overpay?: number;
  confirmedBy?: ID;
  note?: string;
}

export interface CashReceipt {
  id: ID;
  no: string;
  customerId: ID;
  amount: number;
  at: ISO;
  status: 'Nháp' | 'Đã thu' | 'Đã hạch toán';
  allocations: Allocation[];
  by: ID;
}

export interface DunningLog {
  id: ID;
  customerId: ID;
  invoiceId?: ID;
  at: ISO;
  by: ID;
  channel: 'Gọi điện' | 'Zalo' | 'Gặp trực tiếp' | 'Tự động';
  result: string;
  promiseDate?: ISO;
}

export interface JournalEntry {
  id: ID;
  at: ISO;
  event: string;
  docNo: string;
  debit: string;
  credit: string;
  amount: number;
}

export interface Notification {
  id: ID;
  at: ISO;
  to: Role[] | ID[];
  title: string;
  body: string;
  link?: string;
  read?: boolean;
  kind?: 'info' | 'warn' | 'danger' | 'success';
}

export interface ErpState {
  version: number;
  users: User[];
  products: Product[];
  warehouses: Warehouse[];
  pricePeriods: PricePeriod[];
  customers: Customer[];
  contracts: Contract[];
  vehicles: Vehicle[];
  drivers: Driver[];
  quotes: Quote[];
  orders: Order[];
  approvals: ApprovalRequest[];
  releases: ReleaseOrder[];
  trips: Trip[];
  deliveries: DeliveryNote[];
  lossReports: LossReport[];
  invoices: Invoice[];
  bankTxns: BankTxn[];
  receipts: CashReceipt[];
  dunning: DunningLog[];
  journal: JournalEntry[];
  notifications: Notification[];
  seq: Record<string, number>;
  appliedPeriod: string;          // kỳ giá đã chạy xử lý GIA-R5
}
