# VibeERP Backend

Flask + PostgreSQL (Docker), một backend dùng chung cho 3 app frontend. Nghiệp vụ hiện có: **luồng bán buôn
SPEC-BH-10** (báo giá → đơn hàng → lệnh xuất kho → giao hàng → hóa đơn → thu tiền), port 1-1 từ
`prototype/shared/src/rules.ts` + `actions.ts`.

| App | Prefix API | Frontend |
|---|---|---|
| Back-office | `/api/backoffice` | `prototype/backoffice` |
| Driver (PWA lái xe) | `/api/driver` | `prototype/driver` |
| Dropship | `/api/dropship` | `prototype/dropship` (chưa có đặc tả) |
| Dùng chung | `/api` – `health`, `me`, `notifications`, `calc/l15` | cả 3 |

## Swagger

- Swagger UI: http://localhost:5000/api/docs
- ReDoc: http://localhost:5000/api/redoc
- OpenAPI JSON: http://localhost:5000/api/openapi.json (dùng để sinh client TypeScript)

Bấm **Authorize** và nhập user id (vd `u-an`). Xác thực hiện là header `X-User-Id` – tạm thời, thay bằng JWT sau
(chỉ cần sửa `app/core/auth.py::current_user`).

## API theo màn hình (SPEC-BH-10 mục 15)

| Màn hình | Endpoint chính |
|---|---|
| SCR-01 Danh sách báo giá / đơn | `GET /backoffice/quotes`, `GET /backoffice/orders` (kèm chỉ số giao / HĐ / thanh toán) |
| SCR-02 Tạo báo giá | `POST /backoffice/pricing/preview`, `POST /quotes`, `/quotes/{id}/submit · send · won · reject · copy` |
| SCR-03 Tạo đơn 3 bước | `GET /backoffice/customers/{id}` (thẻ công nợ), `POST /orders`, `/orders/{id}/check`, `/submit`, `/orders/repeat-last` |
| SCR-04 Chi tiết đơn – dòng thời gian | `GET /backoffice/orders/{id}` (LXK, chuyến, PGN, HĐ, người giữ, thời gian ở trạng thái, nhật ký) |
| SCR-05 Hộp duyệt | `GET /backoffice/approvals`, `/approvals/{id}/approve · return` |
| SCR-06 Bảng điều độ | `GET /backoffice/dispatch/board`, `POST /orders/{id}/releases`, `/trips/suggest-compartments`, `/trips/validate`, `POST /trips` |
| SCR-07 Theo dõi chuyến | `GET /backoffice/tracking` |
| SCR-08 Xuất kho | `GET /backoffice/warehouse/queue`, `/releases/{id}/start-export · finish-export` |
| SCR-09 App tài xế | `GET /driver/trips`, `/trips/{id}/accept · reject · depart`, `/deliveries/{id}/submit · sync` |
| SCR-10 Hao hụt / khiếu nại | `GET /backoffice/loss-reports`, `/resolve-complaint · conclude · close` |
| SCR-11 Hóa đơn chờ phát hành | `GET /backoffice/invoices`, `/invoices/{id}/issue`, `/invoices/issue-batch`, `/adjust` |
| SCR-12 Khớp sao kê | `GET /backoffice/bank-txns`, `/import`, `/sync`, `/{id}/confirm · non-sales · unallocate`, `POST /cash-receipts` |
| SCR-13 Công nợ khách | `GET /backoffice/debts`, `/debts/{id}`, `/debts/{id}/dunning`, `/customers/{id}/sales-lock` |
| SCR-14 Pipeline | `GET /backoffice/pipeline` |

Quy ước response: JSON **camelCase**, trạng thái tiếng Việt giống `types.ts`, thời gian ISO `+07:00`.
Lỗi `{"error": {"code", "message", "details"}}`; bị quy tắc nghiệp vụ chặn → **409 `action_blocked`**,
`details` liệt kê từng lý do. Sửa chứng từ gửi kèm `version` (chống ghi đè – NK-R3).

## Cấu trúc

Code chia theo **module nghiệp vụ** (`app/modules/<module>`) trên một lớp nền dùng chung (`app/core`). URL API không
phụ thuộc module: mỗi module tự khai báo blueprint nào gắn vào prefix nào (`/api`, `/api/backoffice`, `/api/driver`…).

```
backend/
├─ app/
│  ├─ __init__.py          # create_app(): extensions, Swagger, nạp models + blueprints của mọi module, CLI
│  ├─ config.py · extensions.py
│  ├─ core/                # NỀN DÙNG CHUNG – không import app.modules (trừ auth → hrm.User)
│  │  ├─ db.py             # TZDateTime, JsonType, id_column, new_id, HistoryMixin (nhật ký + khóa lạc quan)
│  │  ├─ models.py         # status_history, notifications, doc_sequences, app_settings
│  │  ├─ services.py       # Actor, ActionError, get_or_404, log/set_status, notify, next_no, make_sla
│  │  ├─ clock.py · params.py   # đồng hồ nghiệp vụ (giả lập được), tham số mục 17
│  │  ├─ auth.py           # X-User-Id + @require_roles (phân quyền mục 14)
│  │  ├─ errors.py · schemas.py · api.py   # lỗi JSON, CamelSchema/envelope, commit/check_version
│  ├─ modules/
│  │  ├─ __init__.py       # MODULES (thứ tự = thứ tự nhóm Swagger), load_models(), register_blueprints()
│  │  ├─ system/           # health, me, notifications, calc/l15, đồng hồ, tick, params
│  │  ├─ hrm/              # Nhân sự: users, vai trò, tài xế
│  │  ├─ inventory/        # Kho & mặt hàng: products, warehouses, tanks, stocks, VCF/L15, tồn khả dụng
│  │  ├─ sales/            # Kinh doanh: khách hàng, hợp đồng, bảng giá, báo giá, đơn, duyệt, pipeline
│  │  ├─ logistics/        # Điều độ: xe, LXK, chuyến, xuất kho, giao nhận, hao hụt, app tài xế
│  │  ├─ finance/          # Kế toán: hóa đơn, thu tiền / khớp sao kê, công nợ, bút toán
│  │  └─ dropship/         # chưa có đặc tả
│  ├─ seed.py · cli.py     # flask erp seed | tick | clock
├─ seed/seed.json          # dữ liệu mẫu xuất từ prototype
├─ migrations/             # Alembic
└─ tests/                  # kiểm thử theo tiêu chí nghiệm thu AC-01…AC-16
```

Mỗi module cùng một khuôn:

| File | Vai trò |
|---|---|
| `models.py` | Bảng SQLAlchemy của module. Chỉ import `app.core`; quan hệ chéo module bằng chuỗi (`relationship("Customer")`, `ForeignKey("customers.id")`) |
| `rules.py` | Quy tắc thuần (tính toán, kiểm tra – không đổi trạng thái) |
| `services/` (hoặc `services.py`) | Nghiệp vụ đổi trạng thái; chỉ sửa ORM trong session, endpoint mới commit |
| `schemas.py` | marshmallow: validate, serialize, sinh OpenAPI |
| `api.py` / `api/` | Blueprint mỏng; khai báo `blueprints = [(bp, "/api/backoffice"), ...]` |

Tầng phụ thuộc: `core` → `hrm` → `inventory` → `sales` → `logistics` → `finance` → `system`/`dropship`. Gọi sang
module tầng trên (vd sales cần công nợ của finance) dùng **module object** (`from app.modules.finance import rules as
finance_rules` rồi `finance_rules.exposure(c)`), import lazy trong hàm, hoặc tên schema dạng chuỗi
(`fields.Nested("InvoiceSchema")`) – tránh vòng import.

## Chạy bằng Docker

```bash
cp .env.example .env
docker compose up --build -d
docker compose exec api flask erp seed      # nạp dữ liệu mẫu + bật đồng hồ giả lập
```

## Chạy local (Postgres trong Docker, Flask trên máy)

```bash
cp .env.example .env
docker compose up -d db

python -m venv .venv
.venv\Scripts\activate          # Windows  (Linux/macOS: source .venv/bin/activate)
pip install -r requirements-dev.txt

flask db upgrade
flask erp seed
flask run --debug
```

## Dữ liệu mẫu và đồng hồ giả lập

`flask erp seed` xóa dữ liệu và nạp `seed/seed.json` – cùng bộ dữ liệu với prototype, dựng sẵn các tình huống của
tiêu chí nghiệm thu (DH-119 vượt hạn mức + nợ quá hạn, DH-121 thiếu tồn kho, PGN-446 khách khiếu nại, sao kê
`TT HD 0001234`…). Seed chạy trên **đồng hồ giả lập** bắt đầu 26/11/2026 09:20 (kỳ giá mới hiệu lực 15:00):

```bash
flask erp clock                       # xem giờ nghiệp vụ
flask erp clock --set 2026-11-26T15:05:00+07:00
flask erp clock --advance 30          # tua 30 phút
flask erp clock --reset               # về giờ thật
flask erp seed --real-clock           # nạp seed nhưng dùng giờ thật
```

Tạo lại `seed.json` khi seed của prototype thay đổi (cần Node, chạy trong `prototype/`):

```bash
echo "import { createSeed, SEED_VERSION } from './shared/src/index.ts'; process.stdout.write(JSON.stringify({ seedVersion: SEED_VERSION, ...createSeed() }, null, 1));" > dump-seed.ts
backoffice/node_modules/.bin/esbuild dump-seed.ts --bundle --platform=node --outfile=dump-seed.cjs
node dump-seed.cjs > ../backend/seed/seed.json && rm dump-seed.*
```

## Tác vụ định kỳ

`flask erp tick` (hoặc `POST /api/backoffice/system/tick`): đổi kỳ giá (GIA-R5 – báo giá hết hiệu lực, đơn chưa
xuất tính lại giá, LXK vượt hạn mức bị tạm giữ) và báo giá quá hạn hiệu lực (BG-R3). Production: gắn vào cron
mỗi phút.

## Migration

Lược đồ 32 bảng theo module, ERD, quy ước kiểu dữ liệu và trạng thái: [docs/database.md](docs/database.md).

```bash
flask db migrate -m "mo ta thay doi"   # sau khi sửa models.py của một module
flask db upgrade
```

Alembic tự thấy model trong `app/modules/<module>/models.py` của mọi module có tên trong `MODULES` (`app/modules/__init__.py`).

## Test

```bash
pytest                                                   # SQLite in-memory, nhanh
TEST_DATABASE_URL=postgresql+psycopg://vibeerp:vibeerp@localhost:5432/vibeerp_test pytest   # Postgres thật
```

Test trên Postgres cần database riêng (`CREATE DATABASE vibeerp_test`) – test sẽ tạo/xóa toàn bộ bảng trong đó.
Nên chạy cả trên Postgres trước khi merge: SQLite không kiểm tra khóa ngoại.

## Chưa làm (ngoài phạm vi lần này)

- Đăng nhập thật (JWT), phạm vi dữ liệu theo chi nhánh / kho.
- Tích hợp ngoài: nhà cung cấp hóa đơn điện tử (đang giả lập cấp số + mã CQT), kết nối ngân hàng (đang nhập sao
  kê qua API), Zalo / SMS / email / push (thông báo chỉ lưu trong bảng `notifications`).
- Xuất PDF báo giá / PGN, upload ảnh và chữ ký (hiện chỉ lưu tên file).
- Nhắc việc quá thời hạn xử lý (4.5, AC-17), nhắc nợ tự động (TT-R8), ủy quyền duyệt (DUY-R5), khóa sổ kỳ kế toán (NK-R4).
- Kênh Sales thị trường và hoa hồng (SPEC-BH-50).
