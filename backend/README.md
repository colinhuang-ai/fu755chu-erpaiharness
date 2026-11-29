# VibeERP Backend

Flask + PostgreSQL (Docker), một backend dùng chung cho 3 app frontend:

| App | Prefix API | Frontend |
|---|---|---|
| Back-office | `/api/backoffice` | `prototype/backoffice` |
| Driver (PWA lái xe) | `/api/driver` | `prototype/driver` |
| Dropship | `/api/dropship` | `prototype/dropship` |

Health check: `GET /api/health` (kiểm tra cả kết nối DB).

## Cấu trúc

```
backend/
├─ app/
│  ├─ __init__.py        # create_app(): đăng ký extensions, blueprints, error handlers
│  ├─ config.py          # Config / TestConfig, đọc .env
│  ├─ extensions.py      # db (SQLAlchemy 2), migrate, cors
│  ├─ common/errors.py   # ApiError + lỗi JSON thống nhất {"error": {code, message}}
│  ├─ models/            # model dùng chung cho cả 3 app (User, Role...)
│  └─ api/
│     ├─ health.py
│     ├─ backoffice/     # routes riêng của back-office
│     ├─ driver/         # routes riêng của app lái xe
│     └─ dropship/       # routes riêng của dropship
├─ migrations/           # Alembic (Flask-Migrate)
├─ tests/
├─ docker-compose.yml    # db (postgres:16) + api
├─ Dockerfile
└─ wsgi.py
```

Model đặt chung trong `app/models` vì 3 app dùng chung dữ liệu (khách hàng, đơn, chuyến...). Mỗi app chỉ có route riêng.

## Chạy bằng Docker (toàn bộ)

```bash
cp .env.example .env
docker compose up --build
```

API ở http://localhost:5000, Postgres ở `localhost:5432`. Container `api` tự chạy `flask db upgrade` khi khởi động và tự reload khi sửa code.

## Chạy local (Postgres trong Docker, Flask trên máy)

```bash
cp .env.example .env
docker compose up -d db

python -m venv .venv
.venv\Scripts\activate          # Windows  (Linux/macOS: source .venv/bin/activate)
pip install -r requirements-dev.txt

flask db upgrade
flask run --debug
```

## Migration

```bash
# sau khi thêm/sửa model trong app/models
flask db migrate -m "mo ta thay doi"
flask db upgrade
```

Model mới phải được import trong `app/models/__init__.py` thì Alembic mới nhìn thấy.

## Test

```bash
pytest
```

Mặc định test chạy trên SQLite in-memory. Muốn test trên Postgres thật: đặt `TEST_DATABASE_URL`.
