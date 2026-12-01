# Xác thực và phân quyền

Mã nguồn: [`app/core/auth.py`](../app/core/auth.py). Hiện xác thực tạm bằng header `X-User-Id` (chưa có JWT);
phân quyền theo vai trò theo SPEC-BH-10 mục 14.

## Luồng `current_user()`

```mermaid
flowchart TD
    A[Request tới endpoint] --> B{"Có header<br/>X-User-Id?"}
    B -- Không --> E1["401 unauthorized<br/>Thiếu header X-User-Id"]
    B -- Có --> C["db.session.get(User, uid)"]
    C --> D{User tồn tại?}
    D -- Không --> E2["401 unauthorized<br/>Người dùng 'uid' không tồn tại"]
    D -- Có --> F[Trả về User]
```

`current_user()` chỉ trả lời câu hỏi **"ai đang gọi?"**. Câu hỏi **"người đó có được làm việc này không?"**
do `require_roles` trả lời.

## Một request đi qua `@require_roles`

```mermaid
sequenceDiagram
    autonumber
    participant FE as Frontend
    participant EP as Endpoint<br/>@require_roles("KTCN", "KTT")
    participant CU as current_user()
    participant DB as Bảng users
    participant EH as Error handler

    FE->>EP: GET /api/backoffice/bank-txns<br/>X-User-Id: u-an
    EP->>CU: lấy người dùng
    CU->>DB: session.get(User, "u-an")
    alt Thiếu header hoặc không có user
        CU-->>EH: ApiError 401 unauthorized
        EH-->>FE: {"error": {"code": "unauthorized", ...}}
    else Có user
        DB-->>CU: User(role="NVKD")
        CU-->>EP: User
        alt role không thuộc ("KTCN", "KTT")
            EP-->>EH: Forbidden 403
            EH-->>FE: {"error": {"code": "forbidden", ...}}
        else role hợp lệ
            EP->>EP: chạy hàm nghiệp vụ
            EP-->>FE: 200 + dữ liệu
        end
    end
```

## Các hàm trong `auth.py`

```mermaid
flowchart LR
    CU["current_user()<br/>header → User<br/>(401)"]
    RR["require_roles(*roles)<br/>kiểm tra User.role<br/>(403)"]
    AU["@authenticated<br/>= require_roles() không vai trò"]
    AC["actor()<br/>User → Actor<br/>(ghi nhật ký, thông báo)"]
    SC["helpers: scope_by_sales_rep,<br/>ensure_customer_visible<br/>(lọc dữ liệu theo NVKD)"]

    AU --> RR --> CU
    AC --> CU
    SC --> CU
```

| Hàm | Dùng khi | Lỗi |
|---|---|---|
| `current_user()` | Cần biết ai đang gọi | 401 |
| `@authenticated` | Endpoint chỉ cần đăng nhập | 401 |
| `@require_roles(...)` | Endpoint giới hạn theo vai trò; thêm dòng **Quyền** vào mô tả Swagger | 401, 403 |
| `actor()` | Truyền người thao tác vào service (nhật ký trạng thái, thông báo) | 401 |

Nhóm vai trò dùng lại: `SALES`, `APPROVERS`, `DEBT_VIEWERS`, `INVOICE_ROLES`, `CASH_ROLES` (cuối file `auth.py`).

## Chuyển sang JWT

Chỉ sửa phần lấy `uid` trong `current_user()` (đọc và kiểm tra token thay cho header `X-User-Id`). Các
decorator, endpoint và test không phải đổi; nhớ cập nhật `securitySchemes` trong `app/config.py` để Swagger
hiện đúng kiểu xác thực.
