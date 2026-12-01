"""Trợ lý AI cho back-office: chat với Claude (Anthropic API) qua backend.

UI gửi lịch sử hội thoại lên `POST /api/backoffice/assistant/chat`; backend gọi Claude bằng API key trong `.env`
(`ANTHROPIC_API_KEY`, không bao giờ đưa xuống trình duyệt) và stream câu trả lời về dạng Server-Sent Events.
Claude tra dữ liệu ERP qua các tool CHỈ ĐỌC trong `tools.py`, theo đúng quyền của người dùng đang đăng nhập.
Ngoại lệ: đăng bài fanpage Facebook từ bài viết trên website công ty (`fanpage.py`) – soạn nháp, người dùng xác nhận
ở tin nhắn sau mới đăng.
"""
