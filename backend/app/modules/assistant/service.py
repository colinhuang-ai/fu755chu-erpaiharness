"""Gọi Claude qua Anthropic SDK: vòng tool thủ công + stream từng sự kiện cho UI.

Cấu hình (backend/.env):
  ANTHROPIC_API_KEY   bắt buộc; thiếu thì endpoint trả 503 `assistant_disabled`
  ANTHROPIC_MODEL     mặc định claude-opus-5-5
  ANTHROPIC_EFFORT    low | medium | high | xhigh | max, mặc định medium
"""

import logging
import os
import uuid
from collections.abc import Iterator

import anthropic

from app.core.clock import now
from app.modules.assistant import tools
from app.modules.hrm.models import ROLE_LABEL, User

log = logging.getLogger(__name__)

DEFAULT_MODEL = "claude-opus-5-5"
MAX_TOKENS = 16000
MAX_TOOL_TURNS = 8      # số lượt gọi tool tối đa cho một câu hỏi
MAX_JSON_RETRIES = 2    # input tool không parse được thì gọi lại lượt đó tối đa 2 lần

_client: anthropic.Anthropic | None = None
_client_key: str | None = None


def model() -> str:
    return os.getenv("ANTHROPIC_MODEL") or DEFAULT_MODEL


def effort() -> str:
    return os.getenv("ANTHROPIC_EFFORT") or "medium"


def enabled() -> bool:
    return bool(os.getenv("ANTHROPIC_API_KEY"))


def get_client() -> anthropic.Anthropic:
    """Client dùng chung, tạo lại khi API key đổi. Test thay hàm này bằng client giả."""
    global _client, _client_key
    key = os.getenv("ANTHROPIC_API_KEY")
    if _client is None or key != _client_key:
        _client, _client_key = anthropic.Anthropic(api_key=key, max_retries=2), key
    return _client


def system_prompt(user: User) -> str:
    # Giữ system ổn định suốt hội thoại (chỉ đổi theo ngày) để prompt cache trúng.
    return f"""Bạn là trợ lý AI trong back-office VibeERP – hệ thống bán buôn xăng dầu (báo giá, đơn hàng, duyệt,
lệnh xuất kho, giao nhận, hóa đơn, công nợ).

Người đang hỏi: {user.name} – {ROLE_LABEL.get(user.role, user.role)} (mã vai trò {user.role}).
Hôm nay: {now():%d/%m/%Y}.

Cách làm việc:
- Trả lời bằng tiếng Việt, ngắn gọn, đi thẳng vào số liệu. Dùng gạch đầu dòng hoặc bảng markdown khi liệt kê.
- Số liệu nghiệp vụ (đơn, khách, công nợ, duyệt, pipeline) phải lấy từ tool, không tự đoán. Nếu tool báo lỗi
  hoặc không có dữ liệu, nói rõ điều đó.
- Tool chỉ trả dữ liệu trong phạm vi quyền của người hỏi. Nếu tool từ chối vì quyền, giải thích ngắn và gợi ý người
  có quyền phù hợp.
- Với chứng từ ERP bạn chỉ đọc dữ liệu. Muốn tạo, sửa, duyệt hay hủy chứng từ, hướng dẫn người dùng làm trên màn
  hình tương ứng.
- Đăng bài fanpage Facebook (khi người dùng đưa URL bài viết trên website công ty và bảo đăng): gọi read_web_article,
  soạn nội dung hấp dẫn, đúng sự thật trong bài (không bịa giá, khuyến mãi), có lời kêu gọi đọc bài, vài hashtag phù
  hợp; rồi gọi draft_fanpage_post. Sau đó trình bày nguyên văn nội dung, link và số nháp FB-..., hỏi người dùng có
  đăng không. Chỉ gọi publish_fanpage_post với số nháp đó khi người dùng trả lời đồng ý rõ ràng ở tin nhắn sau;
  muốn sửa thì soạn bản nháp mới và hỏi lại. Đăng xong gửi link bài trên Facebook.
- Tiền là VND (viết 1.250.000.000 đ hoặc 1,25 tỷ), lượng là lít; giữ nguyên số đơn, mã khách."""


def _sse_error(message: str) -> dict:
    return {"type": "error", "message": message}


def chat(user: User, history: list[dict]) -> Iterator[dict]:
    """Chạy một lượt hội thoại. `history` là [{role, content}] dạng text, phần tử cuối là câu hỏi mới.

    Phát ra các sự kiện cho UI:
      {"type": "text", "text": ...}          đoạn câu trả lời (stream)
      {"type": "tool", "name", "label"}      Claude đang tra dữ liệu
      {"type": "done", "stopReason", "usage"}
      {"type": "error", "message"}
    """
    client = get_client()
    messages: list = [{"role": m["role"], "content": m["content"]} for m in history]
    usage = {"input_tokens": 0, "output_tokens": 0, "cache_read_input_tokens": 0}
    params = dict(
        model=model(),
        max_tokens=MAX_TOKENS,
        system=system_prompt(user),
        tools=tools.TOOLS,
        output_config={"effort": effort()},
        cache_control={"type": "ephemeral"},
        # Model chính quá tải / bị giới hạn thì server tự chuyển sang model dự phòng.
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
    )
    tool_turns = json_retries = 0
    turn_id = uuid.uuid4().hex  # mã lượt chat: bản nháp fanpage tạo trong lượt này không được đăng trong chính nó

    try:
        while True:
            try:
                with client.beta.messages.stream(messages=messages, **params) as stream:
                    for event in stream:
                        if event.type == "text":
                            yield {"type": "text", "text": event.text}
                        elif event.type == "content_block_start" and event.content_block.type == "tool_use":
                            name = event.content_block.name
                            yield {"type": "tool", "name": name, "label": tools.TOOL_LABELS.get(name, name)}
                    response = stream.get_final_message()
                json_retries = 0
            except ValueError:
                # Input tool là JSON hỏng hẳn (SDK không parse được) → chưa có tool_use_id; gọi lại lượt này.
                json_retries += 1
                if json_retries > MAX_JSON_RETRIES:
                    yield _sse_error("Trợ lý trả về dữ liệu lỗi, vui lòng hỏi lại.")
                    return
                continue

            for k in usage:
                usage[k] += getattr(response.usage, k, 0) or 0

            if response.stop_reason == "pause_turn":
                messages.append({"role": "assistant", "content": response.content})
                continue

            if response.stop_reason == "refusal":
                yield {"type": "text", "text": "\n\n_Trợ lý không thể trả lời yêu cầu này._"}
                break

            tool_uses = [b for b in response.content if b.type == "tool_use"]
            if not tool_uses:
                if response.stop_reason == "max_tokens":
                    yield {"type": "text", "text": "\n\n_(Câu trả lời bị cắt vì quá dài.)_"}
                break
            if response.stop_reason == "max_tokens":
                yield _sse_error("Câu trả lời quá dài, vui lòng hỏi hẹp lại.")
                return

            tool_turns += 1
            if tool_turns > MAX_TOOL_TURNS:
                yield _sse_error("Câu hỏi cần tra quá nhiều bước, vui lòng hỏi cụ thể hơn.")
                return

            results = []
            for block in tool_uses:
                content, is_error = tools.run_tool(user, block.name, block.input, turn_id=turn_id)
                results.append({"type": "tool_result", "tool_use_id": block.id, "content": content,
                                **({"is_error": True} if is_error else {})})
            # Giữ nguyên response.content (gồm thinking) khi tiếp tục lượt có tool.
            messages.append({"role": "assistant", "content": response.content})
            messages.append({"role": "user", "content": results})

        yield {"type": "done", "stopReason": response.stop_reason, "usage": usage}

    except anthropic.AuthenticationError:
        log.exception("Anthropic: API key không hợp lệ")
        yield _sse_error("API key Claude không hợp lệ. Kiểm tra ANTHROPIC_API_KEY trong backend/.env.")
    except anthropic.RateLimitError:
        yield _sse_error("Claude đang bị giới hạn lượt gọi, thử lại sau ít phút.")
    except anthropic.APIStatusError as exc:
        log.exception("Anthropic API lỗi %s", exc.status_code)
        yield _sse_error(f"Claude API lỗi {exc.status_code}. Thử lại sau.")
    except anthropic.APIConnectionError:
        log.exception("Không kết nối được Anthropic API")
        yield _sse_error("Không kết nối được tới Claude API.")
