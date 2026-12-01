---
name: vibeerp-backend
description: Cách làm việc với backend Flask của VibeERP (backend/), code chia theo module nghiệp vụ hrm, inventory, sales, logistics, finance, system, dropship, assistant trên nền app/core. Dùng khi thêm hoặc sửa endpoint, model, bảng, migration, quy tắc nghiệp vụ, schema hay service trong backend; khi tạo module mới (vd crm, purchasing, hrm chấm công/KPI); khi không biết một thực thể hay quy tắc nằm ở module nào; hoặc khi gặp lỗi vòng import / RegistryError của marshmallow trong backend.
---

# VibeERP backend: làm việc theo module

Backend là Flask + SQLAlchemy + flask-smorest (Swagger) + marshmallow, PostgreSQL (SQLite in-memory khi test).
Code nằm trong `backend/app/`, chia thành **`core/`** (nền dùng chung) và **`modules/<module>/`** (nghiệp vụ).
Chi tiết chạy, seed, đồng hồ giả lập: `backend/README.md`. Phân quyền: `backend/docs/auth.md`. Thiết kế DB (bảng, cột, ERD theo module): `backend/docs/database.md`.

## Bản đồ module

| Module | Phạm vi | Models | Services |
|---|---|---|---|
| `core` | Nền: DB, đồng hồ, lỗi, auth, nhật ký, thông báo, số chứng từ | `StatusHistory`, `Notification`, `DocSequence`, `AppSetting` | `core/services.py` |
| `system` | Endpoint dùng chung 3 app + quản trị | (không có) | (không có) |
| `hrm` | Nhân sự: người dùng, vai trò, tài xế | `User`, `Role`/`ROLE_LABEL`, `Driver` | (không có) |
| `inventory` | Kho & mặt hàng, VCF/L15, tồn khả dụng | `Product`, `Warehouse`, `WarehouseTank`, `WarehouseStock` | (không có) |
| `sales` | Khách hàng, hợp đồng, bảng giá, báo giá, đơn, duyệt, pipeline | `Customer`, `DeliveryLocation`, `Contract`, `PricePeriod`, `Quote(Line)`, `Order(Line)`, `ApprovalRequest` | `quotes`, `orders`, `approvals`, `approval_requests`, `pricing`, `views` |
| `logistics` | Xe, LXK, chuyến, xuất kho, giao nhận, hao hụt, app tài xế | `Vehicle`, `ReleaseOrder`, `ReleaseLine`, `Trip`, `DeliveryNote`, `LossReport` | `releases`, `deliveries`, `views` |
| `finance` | Hóa đơn, thu tiền và khớp sao kê, công nợ, bút toán | `Invoice(Line)`, `PaymentAllocation`, `BankTxn`, `CashReceipt`, `DunningLog`, `JournalEntry` | `invoices`, `payments`, `journal` |
| `dropship` | Chưa có đặc tả, chỉ có `/ping` | (không có) | (không có) |
| `assistant` | Trợ lý AI: chat với Claude (SSE), tool chỉ đọc theo quyền người hỏi; đăng bài fanpage Facebook | `FanpagePost` | `service.py` (gọi Claude), `tools.py`, `fanpage.py` |

Một số chỗ dễ đoán sai:
- `exposure` (dư nợ dự kiến, hạn mức) và nợ quá hạn nằm trong `finance/rules.py`, dù sales gọi nhiều nhất.
- Tồn khả dụng `available_stock` và quy đổi `reading_with_l15` nằm trong `inventory/rules.py`.
- Giấy tờ xe và chứng chỉ tài xế (`vehicle_issues`, `driver_issues`) nằm trong `logistics/rules.py`, vì cần biết chuyến đang chạy.
- Hằng số trạng thái dùng chung nằm cạnh model: `LIVE_RELEASE` và `RESERVING` trong `logistics/models.py`, `ISSUED_INV` trong `finance/models.py`.
- Yêu cầu duyệt: `create_approval` và `close_approvals_of` ở `sales/services/approval_requests.py`; quyết định duyệt ở `sales/services/approvals.py`.
- Bút toán `journal()` ở `finance/services/journal.py`. Thời hạn xử lý `make_sla()` ở `core/services.py`.
- Phạm vi NV kinh doanh (`scope_by_sales_rep`, `ensure_customer_visible`) ở `sales/scope.py`.
- Trợ lý AI: API key chỉ ở backend (`ANTHROPIC_API_KEY`). Tool của Claude nằm trong `assistant/tools.py`, phải chỉ
  đọc và áp cùng phân quyền như endpoint tương ứng; thêm tool thì thêm vào `TOOLS`, `_RUNNERS`, `TOOL_LABELS`.
  Ngoại lệ ghi dữ liệu duy nhất là đăng fanpage (`assistant/fanpage.py`): nháp ở một lượt chat, chỉ đăng ở lượt sau
  (`turn_id`), để người dùng luôn xác nhận trước khi đăng.

## Khuôn một module

```
app/modules/<module>/
  __init__.py      docstring: phạm vi module
  models.py        bảng của module
  rules.py         quy tắc thuần: tính toán, kiểm tra, không đổi trạng thái
  services/        nghiệp vụ đổi trạng thái (module nhỏ có thể dùng services.py)
  schemas.py       marshmallow: validate input, serialize output, sinh OpenAPI
  api.py | api/    blueprint mỏng, phải khai báo  blueprints = [(bp, "/api/backoffice"), ...]
```

`app/modules/__init__.py` giữ danh sách `MODULES`. Thứ tự trong danh sách là thứ tự nhóm trong Swagger.
`load_models()` import mọi `models.py` để Alembic thấy bảng. `register_blueprints()` import mọi `api` trước rồi
mới đăng ký.

## Tầng phụ thuộc và import

```
core → hrm → inventory → sales → logistics → finance → system / dropship / assistant
```

1. **Import tuyệt đối**: `from app.core.services import ActionError`, `from app.modules.sales.models import Order`.
   Không dùng import tương đối kiểu `from ..models import`.
2. **Gọi xuống tầng dưới**: import theo tên ở đầu file, không cần thận trọng gì thêm.
3. **Gọi lên tầng trên hoặc gọi ngang có vòng**: không import theo tên ở mức module. Dùng một trong các cách:
   - module object: `from app.modules.finance import rules as finance_rules`, rồi gọi `finance_rules.exposure(c)`
     lúc chạy. Quy ước alias là `<module>_rules` và `<module>_views`;
   - import lazy trong thân hàm, như `sales/services/orders.py` gọi `cancel_release` của logistics;
   - schema: `fields.Nested("InvoiceSchema")` (tên lớp dạng chuỗi). Tên lớp schema phải duy nhất toàn app.
4. **`models.py` chỉ import `app.core`** và `app.extensions`. Quan hệ chéo module viết bằng chuỗi:
   `relationship("Customer")`, `ForeignKey("customers.id")`. Property cần quy tắc thì import lazy:
   ```python
   @property
   def issues(self):
       from app.modules.logistics import rules as logistics_rules
       return logistics_rules.driver_issues(self)
   ```
5. `core` không import `app.modules`. Ngoại lệ duy nhất: `core/auth.py` dùng `hrm.models.User`.

## Công thức thường gặp

**Thêm endpoint vào module có sẵn**: viết hàm trong `api` của module, dùng `@bp.arguments/@bp.response` với schema
trong `schemas.py`, phân quyền bằng `@require_roles(...)` hoặc `@authenticated` (từ `app.core.auth`). Nghiệp vụ
đặt trong `services/`. Endpoint gọi `commit()` (`app.core.api`) sau khi service sửa ORM. Mọi endpoint phải có
docstring (thành summary trong Swagger); test `test_openapi_and_swagger_ui` kiểm tra điều này.

**Thêm bảng**: khai báo trong `models.py` của module sở hữu. Chứng từ có trạng thái thì kế thừa `HistoryMixin`
(`app.core.db`) và đặt `__doc_type__`. Sau đó chạy `flask db migrate -m "..."` rồi `flask db upgrade`. Thêm dữ
liệu mẫu vào `app/seed.py` nếu màn hình cần.

**Thêm module mới** (vd `crm`, `purchasing`):
1. Tạo `app/modules/<ten>/` theo khuôn trên. File nào không cần thì bỏ, vd `system` không có `models.py`.
2. Thêm `"<ten>"` vào `MODULES`, đúng vị trí trong tầng phụ thuộc.
3. Trong `api`, khai báo `blueprints = [(bp, "/api/backoffice")]`. Tên `Blueprint(...)` là tag Swagger, phải duy
   nhất; theo mẫu `"BO – <Nhóm> (SCR-xx)"`.
4. Thêm thực thể mới vào bảng "Bản đồ module" ở trên và trong `backend/README.md`.

**Mở rộng HRM** (chấm công, KPI, giải trình như `another_harness/driver`): đặt bảng mới trong
`hrm/models.py`, gắn với `users.id` / `drivers.id`. Nếu cần dữ liệu chuyến, đọc qua
`app.modules.logistics.models` theo tên (models gọi models là an toàn) hoặc qua `logistics_rules` theo kiểu
module object.

## Quy ước giữ nguyên

- Response JSON **camelCase** (`CamelSchema`), trạng thái bằng tiếng Việt giống `prototype/shared/src/types.ts`,
  thời gian ISO `+07:00`. Lấy giờ qua `app.core.clock.now()`, không dùng `datetime.now()`.
- Lỗi trả `{"error": {code, message, details}}`. Bị quy tắc chặn thì raise `ActionError` (409 `action_blocked`).
  Không tìm thấy thì dùng `get_or_404`.
- Đổi trạng thái chứng từ qua `set_status(doc, to, by, note)` để ghi nhật ký NK-R1. Báo người liên quan bằng
  `notify([...], ...)`. Đánh số chứng từ bằng `next_no(prefix)`.
- Service chỉ sửa ORM trong session; endpoint (hoặc lệnh CLI) mới commit.
- Mã quy tắc (GIA-R1, DH-R1, LX-R3…) ghi trong docstring hoặc comment để truy về SPEC-BH-10.

## Kiểm tra trước khi xong

Chạy trong `backend/`:

```bash
.venv/Scripts/python -m pytest -q        # Linux/macOS: .venv/bin/python
```

- Đổi URL, request hay response phải là chủ ý vì frontend sinh client từ `/api/openapi.json`. Tách hay di
  chuyển code giữa các module không được làm đổi path hay schema.
- Gặp `RegistryError: Class with name 'X' was not found`: schema `X` được tham chiếu bằng chuỗi nhưng module
  chứa nó chưa được import. Kiểm tra module đó có trong `MODULES` và `api` của nó có import `schemas`.
- Gặp `ImportError: cannot import name ... (most likely due to a circular import)`: đổi import theo tên sang
  module object hoặc lazy, theo mục "Tầng phụ thuộc và import".
