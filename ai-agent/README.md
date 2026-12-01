# AI tóm tắt tài liệu

App Python nhỏ (Streamlit): upload 1 file, Claude tóm tắt nội dung.

Hỗ trợ: PDF, DOCX, file chữ (txt, md, csv, json, ...), ảnh (png, jpg, webp, gif).

## Cài đặt

```powershell
cd ai-agent
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env   # rồi điền ANTHROPIC_API_KEY vào .env (chỉ cần cho cách gọi Anthropic API)
```

## Hai cách gọi AI (chọn ở thanh bên trái)

| | Anthropic API | Claude Code |
|---|---|---|
| Cần gì | `ANTHROPIC_API_KEY` trong `.env` | Lệnh `claude` đã cài và đăng nhập (`npm install -g @anthropic-ai/claude-code`, rồi chạy `claude` một lần) |
| Tính tiền | Theo token của API key | Theo tài khoản Claude Code đang đăng nhập |
| Cách gửi file | PDF/ảnh gửi base64, chữ gửi thẳng | Lưu file vào thư mục tạm, Claude Code đọc bằng công cụ `Read` |

Chế độ Claude Code chạy `claude -p` không tương tác, chỉ cho phép công cụ `Read`, không nạp settings, hook hay MCP server của máy, và không lưu phiên. App cố ý bỏ `ANTHROPIC_API_KEY` khỏi môi trường của lệnh này để Claude Code dùng tài khoản đăng nhập.

## Chạy

```powershell
streamlit run app.py
```

Mở http://localhost:8501, chọn file, bấm **Tóm tắt**.

## Cách hoạt động

- PDF và ảnh gửi thẳng cho Claude dạng base64 (Claude tự đọc cả chữ lẫn hình trong PDF).
- DOCX được trích chữ bằng `python-docx`; file chữ đọc trực tiếp.
- Gọi `claude-opus-5-5` ở chế độ streaming, kết quả hiện dần trên màn hình (cả hai cách).
- Chế độ API bật `fallbacks: "default"`: nếu model từ chối vì bộ lọc an toàn, API tự chạy lại trên model dự phòng.
- Chế độ Claude Code: DOCX được đổi sang `.txt` trước khi lưu, vì `Read` không đọc được DOCX.
