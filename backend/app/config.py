import os

from dotenv import load_dotenv

load_dotenv()


def _database_url() -> str:
    url = os.getenv("DATABASE_URL")
    if url:
        # Chuẩn hoá về driver psycopg v3
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql+psycopg://", 1)
        elif url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        return url
    user = os.getenv("POSTGRES_USER", "vibeerp")
    password = os.getenv("POSTGRES_PASSWORD", "vibeerp")
    host = os.getenv("POSTGRES_HOST", "localhost")
    port = os.getenv("POSTGRES_PORT", "5432")
    db = os.getenv("POSTGRES_DB", "vibeerp")
    return f"postgresql+psycopg://{user}:{password}@{host}:{port}/{db}"


API_DESCRIPTION = """
Backend chung cho 3 app **backoffice**, **driver**, **dropship** – luồng bán buôn theo
**SPEC-BH-10** (báo giá → đơn hàng → lệnh xuất kho → giao hàng → hóa đơn → thu tiền).

### Xác thực (tạm thời)
Gửi header `X-User-Id` với id người dùng (bấm **Authorize**). Dữ liệu mẫu (`flask erp seed`):

| Vai trò | User id |
|---|---|
| NV kinh doanh | `u-an`, `u-bich` |
| TP kinh doanh | `u-khoa` |
| Giám đốc | `u-hung` |
| Điều độ | `u-tam` |
| Thủ kho | `u-luc` (Nhà Bè), `u-son` (Long Bình) |
| KT bán hàng / KT công nợ / Thủ quỹ / KTT | `u-ha` / `u-lan` / `u-nga` / `u-mai` |
| Tài xế | `u-tx127`, `u-tx131`, … |

### Quy ước
- JSON dùng **camelCase**, trạng thái giữ nguyên tiếng Việt như `prototype/shared/src/types.ts`.
- Thời gian ISO 8601 kèm múi giờ `+07:00`.
- Lỗi: `{"error": {"code", "message", "details"}}`. Bị quy tắc nghiệp vụ chặn → **409** `action_blocked`,
  `details` liệt kê từng lý do (mã quy tắc như `LX-R1`, `DH-R4` nằm trong câu thông báo).
- Sửa chứng từ gửi kèm `version`; dữ liệu đã đổi → **409** `conflict` (NK-R3).
- Dữ liệu mẫu chạy trên **đồng hồ giả lập** 26/11/2026 09:20 (kỳ giá mới hiệu lực 15:00) – xem `/api/backoffice/system/clock`.
"""


class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret")
    SQLALCHEMY_DATABASE_URI = _database_url()
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {"pool_pre_ping": True}
    # Cho phép POST /api/backoffice/system/reset-demo xóa và nạp lại dữ liệu mẫu (chỉ bật ở môi trường demo)
    DEMO_RESET = os.getenv("DEMO_RESET", "0") == "1"
    CORS_ORIGINS = [
        o.strip()
        for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")
        if o.strip()
    ]

    # ---- OpenAPI / Swagger (flask-smorest) ----
    API_TITLE = "VibeERP API"
    API_VERSION = "v1"
    OPENAPI_VERSION = "3.0.3"
    OPENAPI_URL_PREFIX = "/api"
    OPENAPI_JSON_PATH = "openapi.json"
    OPENAPI_SWAGGER_UI_PATH = "/docs"
    OPENAPI_SWAGGER_UI_URL = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14/"
    OPENAPI_REDOC_PATH = "/redoc"
    OPENAPI_REDOC_URL = "https://cdn.jsdelivr.net/npm/redoc@2.1.5/bundles/redoc.standalone.js"
    API_SPEC_OPTIONS = {
        "info": {"description": API_DESCRIPTION},
        "components": {
            "securitySchemes": {
                "UserHeader": {"type": "apiKey", "in": "header", "name": "X-User-Id",
                               "description": "Id người dùng (xác thực tạm thời)"},
            }
        },
        "security": [{"UserHeader": []}],
    }


class TestConfig(Config):
    TESTING = True
    DEMO_RESET = True
    SQLALCHEMY_DATABASE_URI = os.getenv("TEST_DATABASE_URL", "sqlite:///:memory:")
    SQLALCHEMY_ENGINE_OPTIONS = {}
