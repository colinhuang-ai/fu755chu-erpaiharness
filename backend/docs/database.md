# Thiết kế cơ sở dữ liệu

PostgreSQL (SQLite in-memory khi chạy test). **32 bảng**, chia theo module giống code trong `app/modules/`. Mỗi bảng
khai báo trong `models.py` của module sở hữu nó. Lược đồ hiện tại nằm trọn trong migration
[`0001_spec_bh_10_schema.py`](../migrations/versions/0001_spec_bh_10_schema.py), và `flask db check` xác nhận
migration này khớp với models.

Phạm vi nghiệp vụ: luồng bán buôn SPEC-BH-10 (báo giá → đơn hàng → lệnh xuất kho → giao hàng → hóa đơn → thu tiền).
Mã như `GIA-R1`, `NK-R3`, `LX-R4` là mã quy tắc trong SPEC-BH-10.

> `technical-design.md` §5.2 ở gốc repo là mô hình dữ liệu của **DriverOS** (Supabase), một hệ khác. Tài liệu này
> mô tả DB của backend Flask VibeERP.

## 1. Bảng theo module

| Module | Bảng | Số bảng |
|---|---|---|
| `core` | `status_history`, `notifications`, `doc_sequences`, `app_settings` | 4 |
| `hrm` | `users`, `drivers` | 2 |
| `inventory` | `products`, `warehouses`, `warehouse_tanks`, `warehouse_stocks` | 4 |
| `sales` | `customers`, `delivery_locations`, `contracts`, `price_periods`, `quotes`, `quote_lines`, `orders`, `order_lines`, `approval_requests` | 9 |
| `logistics` | `vehicles`, `release_orders`, `release_lines`, `trips`, `delivery_notes`, `loss_reports` | 6 |
| `finance` | `invoices`, `invoice_lines`, `bank_txns`, `cash_receipts`, `payment_allocations`, `dunning_logs`, `journal_entries` | 7 |

`system` và `dropship` không có bảng.

## 2. Quy ước chung

| Chủ đề | Quy ước |
|---|---|
| Khóa chính | `varchar(40)`. Id sinh bằng `new_id(prefix)` = `<prefix>-<12 hex>`; dữ liệu seed giữ id của prototype. Ngoại lệ: `status_history`, `invoice_lines`, `payment_allocations` dùng `int` tự tăng; `warehouse_stocks` dùng khóa ghép `(warehouse_id, product_id)`; `doc_sequences`, `app_settings` dùng `key` |
| Số chứng từ | Cột `no` (UNIQUE) cấp bởi `next_no()`, đọc–tăng trong `doc_sequences` có khóa hàng: `DH-2611-00012`, `LXK-KHO1-2611-00456` (mục 4.6) |
| Thời gian | `timestamptz`, đọc ra luôn có múi giờ `+07:00` (kiểu `TZDateTime`). Trên SQLite lưu UTC không múi giờ |
| Tiền | `bigint`, đơn vị **đồng**. Đơn giá dòng đã gồm thuế, trừ `invoice_lines.unit_price` (`numeric(16,2)`, chưa GTGT) |
| Lượng | `bigint` lít. Cột `*_l15` là lít quy về 15°C (VCF, ASTM D1250 bảng 54B) |
| Trạng thái | `varchar` chứa nhãn tiếng Việt, giống `prototype/shared/src/types.ts` (mục 7). Không dùng enum của DB; danh sách hợp lệ kiểm tra ở tầng schema |
| Dữ liệu lồng | `jsonb` (JSON trên SQLite) cho dữ liệu đi theo chứng từ và không truy vấn riêng: số đo theo ngăn, niêm chì, chữ ký, lý do vi phạm. Cấu trúc ghi ở cột Ghi chú |
| Chứng từ có trạng thái | Kế thừa `HistoryMixin`: cột `version` là khóa lạc quan (người lưu sau nhận 409, NK-R3), mỗi lần chuyển trạng thái ghi một dòng `status_history` (NK-R1). Gồm `quotes`, `orders`, `release_orders`, `trips`, `delivery_notes`, `loss_reports`, `invoices`. `bank_txns` có `version` nhưng không ghi nhật ký |
| Xóa | Không xóa cứng chứng từ: hủy là chuyển trạng thái (`Đã hủy`, `Đã hủy nháp`). `status_history` và `journal_entries` chỉ ghi thêm |
| Ràng buộc FK | Đặt hầu hết ở quan hệ chính. Một số tham chiếu cố ý **không có FK**: tham chiếu đa hình, hoặc để seed nạp theo thứ tự tùy ý (xem mục 4) |

## 3. Quan hệ giữa các module

Các FK chéo module (mũi tên chỉ từ bảng con sang bảng cha):

```mermaid
flowchart LR
  subgraph hrm
    users; drivers
  end
  subgraph inventory
    products; warehouses
  end
  subgraph sales
    customers; quotes; orders; order_lines
  end
  subgraph logistics
    release_orders; release_lines; trips; delivery_notes
  end
  subgraph finance
    invoices; bank_txns; cash_receipts; dunning_logs
  end
  users --> warehouses
  drivers --> users
  customers --> users
  quotes --> users & warehouses
  orders --> users & warehouses
  release_orders --> orders & customers & warehouses
  release_lines --> order_lines & products
  trips --> drivers & warehouses
  delivery_notes --> customers
  invoices --> orders & customers
  bank_txns & cash_receipts & dunning_logs --> customers
```

Dòng chảy chứng từ của luồng bán buôn:

```mermaid
flowchart LR
  Q[quotes] -->|quote_id| O[orders]
  O -->|order_id| R[release_orders]
  R -->|trip_id| T[trips]
  R -->|release_id 1–1| D[delivery_notes]
  D -->|delivery_id| L[loss_reports]
  O -->|order_id| I[invoices]
  D -.->|delivery_ids jsonb| I
  I -->|invoice_id| P[payment_allocations]
  B[bank_txns] --> P
  C[cash_receipts] --> P
```

## 4. Tham chiếu không có ràng buộc FK

| Cột | Trỏ tới | Ghi chú |
|---|---|---|
| `status_history.(doc_type, doc_id)` | mọi chứng từ có `__doc_type__` | Đa hình; có index ghép |
| `approval_requests.doc_id` | `quotes` / `orders` / `release_orders` | Đa hình theo `doc_type` |
| `orders.approval_id` | `approval_requests.id` | Yêu cầu duyệt gần nhất |
| `quotes.location_id`, `orders.location_id`, `release_orders.location_id`, `delivery_notes.location_id` | `delivery_locations.id` | NULL khi khách nhận tại kho |
| `customers.contract_id`, `orders.contract_id` | `contracts.id` | |
| `release_lines.tank_id` | `warehouse_tanks.id` | |
| `invoices.delivery_ids` (jsonb) | `delivery_notes.id[]` | Một hóa đơn có thể gom nhiều phiếu giao nhận |
| `invoices.adjusts_id` | `invoices.id` | Hóa đơn bị điều chỉnh / thay thế |
| `dunning_logs.invoice_id` | `invoices.id` | |
| `*.created_by`, `*.by_user`, `*.requested_by`, `*.confirmed_by`, `*.sales_lock_by`, `loss_reports.fault_user_id`, `status_history.actor_id` | `users.id` | Có thể là `system` (tác vụ tự động) |
| `notifications.to`, `notifications.read_by` (jsonb) | `users.id` hoặc mã vai trò | |

## 5. Trạng thái chứng từ

| Bảng | Trạng thái |
|---|---|
| `quotes` | Nháp · Chờ duyệt · Đã duyệt · Đã gửi · Đã chốt · Khách từ chối · Hết hiệu lực · Đã hủy |
| `orders` | Nháp · Chờ duyệt · Bị trả lại · Đã duyệt · Đang thực hiện · Tạm giữ · Đã giao đủ · Đóng thiếu · Hoàn tất · Đã hủy |
| `approval_requests` | Chờ duyệt · Đã duyệt · Trả lại |
| `release_orders` | Mới · Tạm giữ – công nợ · Đã gán xe · Tài xế đã nhận · Đang xuất · Đã xuất kho · Đang giao · Đã giao · Đã hủy |
| `trips` | Kế hoạch · Đang chạy · Kết thúc · Đã hủy |
| `delivery_notes` | Chờ giao · Đã ký – chờ đồng bộ · Khách khiếu nại · Đã xác nhận |
| `invoices` | Nháp · Đã gửi CQT · Lỗi phát hành · Đã cấp mã · Đã gửi khách · Đã điều chỉnh · Bị thay thế · Đã hủy nháp |
| `bank_txns` | Mới · Tự khớp · Gợi ý · Chưa xác định · Đã hạch toán · Không thuộc bán hàng |

Hằng số trạng thái dùng trong truy vấn nằm cạnh model: `LIVE_RELEASE`, `RESERVING` (`logistics/models.py`),
`ISSUED_INV` (`finance/models.py`).

## 6. Chi tiết bảng

### 6.1 `core` – nhật ký, thông báo, đánh số, cài đặt

#### `status_history`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | int | PK |  |
| `doc_type` | varchar(20) |  | `quote`, `order`, `release`, `trip`, `delivery`, `loss`, `invoice`, … |
| `doc_id` | varchar(40) |  | Id chứng từ (đa hình, không FK) |
| `at` | timestamptz |  |  |
| `actor_id` | varchar(40) |  | User id hoặc `system` |
| `from_status` | varchar(30) | NULL |  |
| `to_status` | varchar(30) |  |  |
| `note` | text | NULL |  |

Index `(doc_type, doc_id)`.

#### `notifications`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `at` | timestamptz | index |  |
| `to` | jsonb |  | `[userId \| mã vai trò]` |
| `title` | varchar(255) |  |  |
| `body` | text |  |  |
| `link` | varchar(255) | NULL |  |
| `kind` | varchar(10) |  | `info` \| `warn` \| `danger` |
| `read_by` | jsonb |  | `[userId]` đã đọc |

#### `doc_sequences`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `key` | varchar(40) | PK | Tiền tố + phần giữa, vd `DH`, `LXK-KHO1` |
| `value` | bigint |  | Số cuối đã cấp (khóa hàng khi cấp – 4.6) |

#### `app_settings`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `key` | varchar(60) | PK | vd `clock` (đồng hồ giả lập), `applied_period` |
| `value` | jsonb |  |  |
| `note` | text | NULL |  |

### 6.2 `hrm` – nhân sự

```mermaid
erDiagram
  warehouses ||--o{ users : "thủ kho"
  users ||--o| drivers : "hồ sơ tài xế"
```

#### `users`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `name` | varchar(120) |  |  |
| `role` | varchar(10) | index | Mã vai trò mục 14: NVKD, TPKD, GD, DIEUDO, THUKHO, TAIXE, KTBH, KTCN, THUQUY, KTT |
| `title` | varchar(120) |  |  |
| `phone` | varchar(20) | NULL |  |
| `warehouse_id` | varchar(40) | FK → `warehouses.id`, NULL | Kho phụ trách (thủ kho) |

#### `drivers`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `user_id` | varchar(40) | FK → `users.id`, UNIQUE |  |
| `code` | varchar(20) | UNIQUE |  |
| `name` | varchar(120) |  |  |
| `phone` | varchar(20) |  |  |
| `on_shift` | bool |  | Đang trong ca làm việc |
| `certs` | jsonb |  | `[{name, expires}]` – chứng chỉ bắt buộc (LX-R4) |

### 6.3 `inventory` – kho & mặt hàng

```mermaid
erDiagram
  warehouses ||--o{ warehouse_tanks : "bể"
  warehouses ||--o{ warehouse_stocks : "tồn"
  products ||--o{ warehouse_tanks : "chứa"
  products ||--o{ warehouse_stocks : "tồn"
```

Tồn khả dụng không lưu cột: `available_stock` = `warehouse_stocks.stock_l15` − tổng lượng các `release_lines` có
lệnh xuất kho ở trạng thái `RESERVING` (LX-R1).

#### `products`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `code` | varchar(30) | UNIQUE |  |
| `name` | varchar(120) |  |  |
| `short` | varchar(40) |  |  |
| `unit` | varchar(10) |  |  |
| `group` | varchar(20) |  | `gasoline` \| `diesel` – chọn hệ số VCF |
| `vat_rate` | numeric(5, 4) |  | Thuế suất GTGT, vd 0.1 |
| `bvmt_per_liter` | int |  | Thuế bảo vệ môi trường đ/lít |
| `density15` | float |  | Tỷ trọng chuẩn ở 15°C |
| `loss_norm_pct` | numeric(6, 3) |  | Định mức hao hụt vận chuyển (%) |
| `color` | varchar(10) |  |  |

#### `warehouses`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `code` | varchar(20) | UNIQUE |  |
| `name` | varchar(120) |  |  |
| `region` | varchar(5) |  | Vùng giá `V1` / `V2` |
| `address` | varchar(255) |  |  |
| `x` | float |  | Tọa độ hiển thị bản đồ |
| `y` | float |  |  |

#### `warehouse_tanks`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `warehouse_id` | varchar(40) | FK → `warehouses.id`, index |  |
| `code` | varchar(20) |  |  |
| `product_id` | varchar(40) | FK → `products.id` |  |

#### `warehouse_stocks`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `warehouse_id` | varchar(40) | PK, FK → `warehouses.id` |  |
| `product_id` | varchar(40) | PK, FK → `products.id` |  |
| `stock_l15` | bigint |  | Tồn sổ sách quy L15 |
| `avg_cost` | bigint |  | Giá vốn bình quân đ/lít chưa thuế |

### 6.4 `sales` – khách hàng, giá, báo giá, đơn hàng, duyệt

```mermaid
erDiagram
  users ||--o{ customers : "phụ trách"
  customers ||--o{ delivery_locations : "điểm giao"
  customers ||--o{ contracts : "hợp đồng"
  customers ||--o{ quotes : ""
  customers ||--o{ orders : ""
  customers ||--o{ approval_requests : ""
  quotes ||--o{ quote_lines : "dòng"
  quotes |o--o{ orders : "tạo đơn"
  orders ||--o{ order_lines : "dòng"
  products ||--o{ quote_lines : ""
  products ||--o{ order_lines : ""
```

`price_periods` đứng riêng: dòng báo giá / đơn lưu `period_code`, `base_price`, `discount`, `price` tại lúc chốt
giá, nên đổi bảng giá không làm đổi chứng từ cũ (GIA-R1..R5). `quote_lines` và `order_lines` có cùng bộ cột giá
(`PricedLineMixin`).

#### `customers`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `code` | varchar(30) | UNIQUE |  |
| `name` | varchar(255) |  |  |
| `short` | varchar(60) |  |  |
| `type` | varchar(30) |  |  |
| `tax_code` | varchar(20) |  |  |
| `billing_address` | varchar(255) |  |  |
| `sales_rep_id` | varchar(40) | FK → `users.id`, index | NV kinh doanh phụ trách – phạm vi dữ liệu NVKD |
| `credit_limit` | bigint |  | Hạn mức công nợ (đ) |
| `payment_term_days` | int |  |  |
| `prepaid` | bool |  |  |
| `sales_lock_by` | varchar(40) | NULL |  |
| `sales_lock_at` | timestamptz | NULL |  |
| `sales_lock_reason` | text | NULL | Khác NULL = đang khóa bán |
| `contract_id` | varchar(40) | NULL | Hợp đồng hiện hành (không ràng buộc FK) |
| `discount_source` | varchar(255) |  |  |
| `discount_per_liter` | jsonb |  | `{productId: đ/lít}` – chiết khấu mặc định |
| `bank_accounts` | jsonb |  | `[stk]` – STK đã ghi nhận, dùng khớp sao kê quy tắc 3 |
| `virtual_account` | varchar(40) | NULL | TK định danh riêng – khớp sao kê quy tắc 2 |
| `prepaid_balance` | bigint |  | Tiền trả trước còn lại |
| `pricing_basis` | varchar(20) |  | `Xuất kho` \| `Duyệt đơn` – thời điểm chốt giá (GIA-R4) |
| `billing_basis` | varchar(20) |  | `L15` \| `Lít thực tế` – đơn vị lập hóa đơn |
| `auto_invoice` | bool |  |  |
| `is_prospect` | bool |  | Khách tiềm năng (chưa có mã chính thức) |
| `auto_dunning` | bool |  |  |

#### `delivery_locations`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `customer_id` | varchar(40) | FK → `customers.id`, index |  |
| `name` | varchar(255) |  |  |
| `address` | varchar(255) |  |  |
| `region` | varchar(5) |  | Vùng giá `V1` / `V2` |
| `receiver` | varchar(120) |  |  |
| `phone` | varchar(20) |  |  |
| `x` | float |  |  |
| `y` | float |  |  |
| `tank_note` | varchar(255) | NULL | Ghi chú bồn của khách |

#### `contracts`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `code` | varchar(30) | UNIQUE |  |
| `customer_id` | varchar(40) | FK → `customers.id`, index |  |
| `date_from` | timestamptz |  |  |
| `date_to` | timestamptz |  |  |
| `committed_liters` | bigint |  |  |
| `delivered_liters` | bigint |  |  |
| `formula` | text |  | Công thức giá theo hợp đồng (mô tả) |

#### `price_periods`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `code` | varchar(30) | UNIQUE |  |
| `effective_from` | timestamptz | index | Kỳ đang hiệu lực = kỳ mới nhất có `effective_from <= now` |
| `base` | jsonb |  | `{productId: {V1: giá, V2: giá}}` – giá cơ sở đ/lít đã gồm thuế |

#### `quotes`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `no` | varchar(30) | UNIQUE |  |
| `customer_id` | varchar(40) | FK → `customers.id`, index |  |
| `prospect` | jsonb | NULL | `{name, taxCode, contact}` – báo giá cho khách tiềm năng |
| `sales_rep_id` | varchar(40) | FK → `users.id`, index |  |
| `created_by` | varchar(40) |  |  |
| `date` | timestamptz |  |  |
| `valid_until` | timestamptz |  |  |
| `receive_mode` | varchar(20) |  | `Giao tận nơi` \| `Nhận tại kho` |
| `location_id` | varchar(40) | NULL | → `delivery_locations.id` (không ràng buộc FK) |
| `warehouse_id` | varchar(40) | FK → `warehouses.id` |  |
| `payment_term` | varchar(60) |  |  |
| `status` | varchar(30) | index |  |
| `sent_via` | varchar(10) | NULL | Kênh gửi báo giá |
| `sent_at` | timestamptz | NULL |  |
| `reject_reason` | text | NULL |  |
| `note` | text | NULL |  |
| `version` | int |  | Khóa lạc quan (NK-R3) |

#### `quote_lines`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `quote_id` | varchar(40) | FK → `quotes.id`, index |  |
| `id` | varchar(40) | PK |  |
| `product_id` | varchar(40) | FK → `products.id` |  |
| `qty` | bigint |  |  |
| `period_code` | varchar(30) |  | Mã kỳ giá đã chốt cho dòng |
| `base_price` | bigint |  |  |
| `discount` | bigint |  |  |
| `price` | bigint |  | = `base_price − discount` (đ/lít đã gồm thuế) |
| `position` | int |  | Thứ tự dòng |

#### `orders`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `no` | varchar(30) | UNIQUE |  |
| `customer_id` | varchar(40) | FK → `customers.id`, index |  |
| `quote_id` | varchar(40) | FK → `quotes.id`, index, NULL | Đơn tạo từ báo giá |
| `contract_id` | varchar(40) | NULL | → `contracts.id` (không ràng buộc FK) |
| `sales_rep_id` | varchar(40) | FK → `users.id`, index |  |
| `created_by` | varchar(40) |  |  |
| `date` | timestamptz |  |  |
| `delivery_date` | timestamptz | index |  |
| `delivery_window` | varchar(30) |  |  |
| `receive_mode` | varchar(20) |  |  |
| `location_id` | varchar(40) | NULL | → `delivery_locations.id` (không ràng buộc FK) |
| `suggested_warehouse_id` | varchar(40) | FK → `warehouses.id`, NULL |  |
| `payment_term` | varchar(60) |  |  |
| `pricing_basis` | varchar(20) |  |  |
| `billing_basis` | varchar(20) |  |  |
| `note_for_dispatch` | text | NULL |  |
| `status` | varchar(30) | index |  |
| `prev_status` | varchar(30) | NULL | Trạng thái trước khi bị `Tạm giữ` |
| `approval_id` | varchar(40) | NULL | Yêu cầu duyệt gần nhất → `approval_requests.id` (không ràng buộc FK) |
| `approval_condition` | text | NULL | Điều kiện người duyệt kèm theo |
| `short_close_reason` | text | NULL |  |
| `version` | int |  | Khóa lạc quan (NK-R3) |

#### `order_lines`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `order_id` | varchar(40) | FK → `orders.id`, index |  |
| `id` | varchar(40) | PK |  |
| `product_id` | varchar(40) | FK → `products.id` |  |
| `qty` | bigint |  |  |
| `period_code` | varchar(30) |  | Mã kỳ giá đã chốt cho dòng |
| `base_price` | bigint |  |  |
| `discount` | bigint |  |  |
| `price` | bigint |  | = `base_price − discount` (đ/lít đã gồm thuế) |
| `position` | int |  | Thứ tự dòng |

#### `approval_requests`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `doc_type` | varchar(20) |  | `Báo giá` \| `Đơn hàng` \| `Lệnh xuất kho` … |
| `doc_id` | varchar(40) | index | Id chứng từ được duyệt (đa hình, không FK) |
| `doc_no` | varchar(30) |  |  |
| `customer_id` | varchar(40) | FK → `customers.id` |  |
| `requested_by` | varchar(40) |  |  |
| `requested_at` | timestamptz |  |  |
| `violations` | jsonb |  | `[{code, label, detail, level}]` – gom mọi lý do (DUY-R1) |
| `final_level` | varchar(10) |  | Cấp duyệt cuối: `TPKD` \| `GD` |
| `current_level` | varchar(10) |  | Cấp đang chờ |
| `status` | varchar(20) | index |  |
| `decisions` | jsonb |  | `[{by, at, action, note, condition}]` |

### 6.5 `logistics` – xe, lệnh xuất kho, chuyến, giao nhận, hao hụt

```mermaid
erDiagram
  orders ||--o{ release_orders : "xuất theo đợt"
  release_orders ||--o{ release_lines : "dòng"
  order_lines ||--o{ release_lines : ""
  trips |o--o{ release_orders : "chở"
  vehicles ||--o{ trips : ""
  drivers ||--o{ trips : ""
  release_orders ||--o| delivery_notes : "1–1"
  delivery_notes ||--o{ loss_reports : ""
```

Một chuyến chở nhiều lệnh xuất kho (đi nhiều điểm). Mỗi lệnh xuất kho có tối đa một phiếu giao nhận
(`delivery_notes.release_id` UNIQUE). Phân bổ dòng vào ngăn xe lưu ở `release_lines.compartments`.

#### `vehicles`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `plate` | varchar(20) | UNIQUE |  |
| `model` | varchar(120) |  |  |
| `compartments` | jsonb |  | `[{no, capacity}]` – ngăn bồn |
| `docs` | jsonb |  | `[{name, expires}]` – đăng kiểm, kiểm định bồn, GP hàng nguy hiểm (LX-R3) |

#### `release_orders`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `no` | varchar(40) | UNIQUE |  |
| `order_id` | varchar(40) | FK → `orders.id`, index |  |
| `customer_id` | varchar(40) | FK → `customers.id`, index |  |
| `location_id` | varchar(40) | NULL |  |
| `warehouse_id` | varchar(40) | FK → `warehouses.id`, index |  |
| `planned_out` | timestamptz | index |  |
| `trip_id` | varchar(40) | FK → `trips.id`, index, NULL | Chuyến được gán (NULL = chưa gán xe) |
| `customer_vehicle` | jsonb | NULL | Xe khách tự lấy hàng tại kho |
| `readings` | jsonb | NULL | `[{no, productId, meterStart, meterEnd, liters, tempC, density15, vcf, l15, seal}]` – số liệu thực xuất theo ngăn |
| `valve_seal` | varchar(40) | NULL |  |
| `exported_at` | timestamptz | NULL |  |
| `export_period_code` | varchar(30) | NULL | Kỳ giá tại thời điểm xuất kho |
| `status` | varchar(30) | index |  |
| `hold_reason` | text | NULL | Lý do `Tạm giữ – công nợ` |
| `reject_reason` | text | NULL |  |
| `version` | int |  | Khóa lạc quan (NK-R3) |

#### `release_lines`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `release_id` | varchar(40) | FK → `release_orders.id`, index |  |
| `order_line_id` | varchar(40) | FK → `order_lines.id` | Dòng đơn được xuất |
| `product_id` | varchar(40) | FK → `products.id` |  |
| `qty` | bigint |  |  |
| `tank_id` | varchar(40) | NULL | Bể xuất → `warehouse_tanks.id` (không ràng buộc FK) |
| `compartments` | jsonb |  | `[{no, qty}]` – xếp vào ngăn xe |

#### `trips`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `no` | varchar(30) | UNIQUE |  |
| `vehicle_id` | varchar(40) | FK → `vehicles.id`, index |  |
| `driver_id` | varchar(40) | FK → `drivers.id`, index |  |
| `assistant` | varchar(120) | NULL | Phụ xe |
| `warehouse_id` | varchar(40) | FK → `warehouses.id` |  |
| `planned_out` | timestamptz | index |  |
| `status` | varchar(20) | index |  |
| `assigned_at` | timestamptz | NULL |  |
| `accepted_at` | timestamptz | NULL |  |
| `departed_at` | timestamptz | NULL |  |
| `pos` | jsonb | NULL | `{x, y, at, speed}` – vị trí gần nhất |
| `version` | int |  | Khóa lạc quan (NK-R3) |

#### `delivery_notes`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `no` | varchar(30) | UNIQUE |  |
| `release_id` | varchar(40) | FK → `release_orders.id`, UNIQUE | 1 LXK ↔ 1 phiếu giao nhận |
| `customer_id` | varchar(40) | FK → `customers.id`, index |  |
| `location_id` | varchar(40) | NULL |  |
| `status` | varchar(30) | index |  |
| `arrived_at` | timestamptz | NULL |  |
| `finished_at` | timestamptz | NULL |  |
| `gps` | jsonb | NULL | `{distanceM, flagged}` – khoảng cách tới điểm giao |
| `seals` | jsonb | NULL | `[{no, expected, actual, intact, photo}]` |
| `readings` | jsonb | NULL | `[{no, productId, liters, tempC, density15, vcf, l15, method, customerTank}]` |
| `receiver` | jsonb | NULL | `{name, title, phone, signed}` |
| `opinion` | varchar(20) | NULL |  |
| `complaint` | jsonb | NULL | `{type, note, claimedL15}` |
| `photos` | jsonb | NULL |  |
| `device_signed_at` | timestamptz | NULL | Giờ ký trên máy tài xế (offline) |
| `server_received_at` | timestamptz | NULL | Giờ server nhận đồng bộ |
| `clock_skew_flag` | bool | NULL | Lệch giờ máy so với server |
| `version` | int |  | Khóa lạc quan (NK-R3) |

#### `loss_reports`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `no` | varchar(30) | UNIQUE |  |
| `kind` | varchar(30) |  | `Hao hụt` \| `Khiếu nại số lượng` |
| `delivery_id` | varchar(40) | FK → `delivery_notes.id`, index |  |
| `release_id` | varchar(40) | FK → `release_orders.id` |  |
| `opened_at` | timestamptz |  |  |
| `reason` | text |  |  |
| `export_l15` | bigint |  |  |
| `deliver_l15` | bigint |  |  |
| `norm_pct` | numeric(6, 3) |  | Định mức áp dụng (%) |
| `status` | varchar(20) | index |  |
| `cause` | varchar(20) | NULL |  |
| `fault_user_id` | varchar(40) | NULL | Người chịu trách nhiệm (không ràng buộc FK) |
| `conclusion` | text | NULL |  |
| `agreed_l15` | bigint | NULL | Lượng L15 chốt với khách |
| `version` | int |  | Khóa lạc quan (NK-R3) |

### 6.6 `finance` – hóa đơn, thu tiền, công nợ, bút toán

```mermaid
erDiagram
  orders ||--o{ invoices : ""
  customers ||--o{ invoices : ""
  invoices ||--o{ invoice_lines : "dòng"
  invoices ||--o{ payment_allocations : "được trả bởi"
  bank_txns |o--o{ payment_allocations : "nguồn tiền"
  cash_receipts |o--o{ payment_allocations : "nguồn tiền"
  customers ||--o{ bank_txns : ""
  customers ||--o{ cash_receipts : ""
  customers ||--o{ dunning_logs : "nhắc nợ"
```

`payment_allocations` nối tiền với hóa đơn theo quan hệ nhiều–nhiều (mục 3.2). Mỗi dòng có đúng một nguồn:
`bank_txn_id` hoặc `cash_receipt_id`. `invoices.paid` là tổng các dòng phân bổ, lưu sẵn để đọc nhanh. Công nợ
(dư nợ dự kiến, nợ quá hạn) tính lúc đọc trong `finance/rules.py` và không có bảng riêng.

#### `invoices`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `template` | varchar(10) |  | Mẫu số hóa đơn |
| `symbol` | varchar(20) |  | Ký hiệu |
| `number` | varchar(20) | index, NULL | Số hóa đơn (7 chữ số) – có khi CQT cấp mã |
| `cqt_code` | varchar(60) | NULL | Mã của cơ quan thuế |
| `customer_id` | varchar(40) | FK → `customers.id`, index |  |
| `order_id` | varchar(40) | FK → `orders.id`, index |  |
| `delivery_ids` | jsonb |  | `[deliveryId]` – các phiếu giao nhận được lập hóa đơn |
| `date` | timestamptz |  |  |
| `due_date` | timestamptz | index |  |
| `total` | bigint |  |  |
| `paid` | bigint |  | Đã thu (cộng từ `payment_allocations`) |
| `status` | varchar(30) | index |  |
| `error` | text | NULL |  |
| `retries` | int | NULL | Số lần gửi lại CQT |
| `adjusts_id` | varchar(40) | NULL | Hóa đơn bị điều chỉnh / thay thế (không ràng buộc FK) |
| `created_at` | timestamptz |  |  |
| `version` | int |  | Khóa lạc quan (NK-R3) |

#### `invoice_lines`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | int | PK |  |
| `invoice_id` | varchar(40) | FK → `invoices.id`, index |  |
| `product_id` | varchar(40) | FK → `products.id` |  |
| `qty` | bigint |  |  |
| `price_incl_vat` | bigint |  | Đơn giá đã gồm thuế |
| `unit_price` | numeric(16, 2) |  | Đơn giá chưa GTGT (HD-R2) |
| `amount` | bigint |  |  |
| `vat_rate` | numeric(5, 4) |  |  |
| `vat` | bigint |  | Tiền thuế (nhận chênh lệch làm tròn) |

#### `bank_txns`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `bank_ref` | varchar(40) | UNIQUE | Mã tham chiếu ngân hàng – chống nhập trùng |
| `at` | timestamptz | index |  |
| `amount` | bigint |  |  |
| `from_account` | varchar(40) |  |  |
| `from_name` | varchar(255) |  |  |
| `content` | text |  |  |
| `to_account` | varchar(40) |  |  |
| `status` | varchar(30) | index |  |
| `match_rule` | int | NULL | Quy tắc tự khớp 1–4 (mục 10.2) |
| `customer_id` | varchar(40) | FK → `customers.id`, index, NULL |  |
| `overpay` | bigint | NULL | Tiền thừa sau phân bổ |
| `confirmed_by` | varchar(40) | NULL |  |
| `note` | text | NULL |  |
| `version` | int |  | Khóa lạc quan (NK-R3) |

#### `cash_receipts`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `no` | varchar(30) | UNIQUE |  |
| `customer_id` | varchar(40) | FK → `customers.id`, index |  |
| `amount` | bigint |  |  |
| `at` | timestamptz |  |  |
| `status` | varchar(20) |  |  |
| `by_user` | varchar(40) |  | Thủ quỹ lập |

#### `payment_allocations`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | int | PK |  |
| `bank_txn_id` | varchar(40) | FK → `bank_txns.id`, index, NULL | Nguồn tiền: giao dịch ngân hàng, hoặc… |
| `cash_receipt_id` | varchar(40) | FK → `cash_receipts.id`, index, NULL | …phiếu thu tiền mặt |
| `invoice_id` | varchar(40) | FK → `invoices.id`, index |  |
| `amount` | bigint |  |  |

#### `dunning_logs`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `customer_id` | varchar(40) | FK → `customers.id`, index |  |
| `invoice_id` | varchar(40) | NULL |  |
| `at` | timestamptz |  |  |
| `by_user` | varchar(40) |  |  |
| `channel` | varchar(20) |  | Kênh nhắc nợ |
| `result` | text |  |  |
| `promise_date` | timestamptz | NULL | Ngày khách hứa trả |

#### `journal_entries`

| Cột | Kiểu | Ràng buộc | Ghi chú |
|---|---|---|---|
| `id` | varchar(40) | PK |  |
| `at` | timestamptz | index |  |
| `event` | varchar(120) |  | Sự kiện sinh bút toán |
| `doc_no` | varchar(80) |  |  |
| `debit` | varchar(80) |  | TK Nợ |
| `credit` | varchar(80) |  | TK Có |
| `amount` | bigint |  |  |

## 7. Đổi lược đồ

1. Sửa `models.py` của module sở hữu bảng. Bảng mới đặt ở module nào thì xem `.claude/skills/vibeerp-backend`.
2. `flask db migrate -m "mo ta thay doi"` rồi đọc lại file sinh ra trong `migrations/versions/`.
3. `flask db upgrade`, chạy `pytest` (nên chạy cả trên Postgres, vì SQLite không kiểm tra FK).
4. Cập nhật tài liệu này: bảng cột ở mục 6 sinh từ metadata SQLAlchemy, phần còn lại sửa tay.
