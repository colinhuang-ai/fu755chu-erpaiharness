"""Ứng dụng nhỏ: upload 1 file, gọi Claude tóm tắt nội dung.

Hai cách gọi AI:
- Anthropic API: cần ANTHROPIC_API_KEY (biến môi trường hoặc file .env).
- Claude Code: dùng lệnh `claude` đã cài và đăng nhập trên máy, không cần API key.

Chạy:  streamlit run app.py
"""

import base64
import io
import json
import os
import shutil
import subprocess
import tempfile

import anthropic
import streamlit as st
from dotenv import load_dotenv

load_dotenv()

MODEL = "claude-opus-5-5"
MAX_PDF_BYTES = 32 * 1024 * 1024  # giới hạn request của API

TEXT_TYPES = {"txt", "md", "csv", "json", "log", "html", "xml", "py", "js", "ts", "sql"}
IMAGE_TYPES = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
               "gif": "image/gif", "webp": "image/webp"}

LENGTHS = {
    "Ngắn (3-5 gạch đầu dòng)": "Tóm tắt thật ngắn gọn trong 3-5 gạch đầu dòng.",
    "Vừa": "Tóm tắt trong khoảng 1-2 đoạn văn, kèm danh sách các ý chính.",
    "Chi tiết": "Tóm tắt chi tiết theo từng phần/mục của tài liệu, giữ lại số liệu và kết luận quan trọng.",
}

SYSTEM_PROMPT = (
    "Bạn là trợ lý tóm tắt tài liệu. Chỉ dựa vào nội dung tài liệu người dùng cung cấp, "
    "không bịa thêm thông tin. Nếu tài liệu trống hoặc không đọc được, hãy nói rõ điều đó. "
    "Trình bày bằng Markdown."
)

BACKEND_API = "Anthropic API"
BACKEND_CC = "Claude Code"

CC_TIMEOUT_SECONDS = 600


# ---------------------------------------------------------------------------
# Đọc file upload
# ---------------------------------------------------------------------------

def get_ext(name: str) -> str:
    return name.rsplit(".", 1)[-1].lower() if "." in name else ""


def read_text(name: str, data: bytes) -> str:
    """Lấy nội dung chữ từ DOCX hoặc file chữ."""
    ext = get_ext(name)
    if ext == "docx":
        from docx import Document

        doc = Document(io.BytesIO(data))
        text = "\n".join(p.text for p in doc.paragraphs)
    elif ext in TEXT_TYPES:
        text = data.decode("utf-8", errors="replace")
    else:
        raise ValueError(f"Chưa hỗ trợ định dạng .{ext}")

    if not text.strip():
        raise ValueError("File không có nội dung chữ để tóm tắt.")
    return text


def build_file_block(name: str, data: bytes) -> dict:
    """Chuyển file upload thành content block cho Messages API."""
    ext = get_ext(name)

    if ext == "pdf":
        if len(data) > MAX_PDF_BYTES:
            raise ValueError("File PDF vượt quá 32 MB, API không nhận được.")
        return {
            "type": "document",
            "source": {
                "type": "base64",
                "media_type": "application/pdf",
                "data": base64.standard_b64encode(data).decode("utf-8"),
            },
            "title": name,
        }

    if ext in IMAGE_TYPES:
        return {
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": IMAGE_TYPES[ext],
                "data": base64.standard_b64encode(data).decode("utf-8"),
            },
        }

    return {
        "type": "document",
        "source": {"type": "text", "media_type": "text/plain", "data": read_text(name, data)},
        "title": name,
    }


# ---------------------------------------------------------------------------
# Cách 1: Anthropic API
# ---------------------------------------------------------------------------

def stream_summary(client: anthropic.Anthropic, file_block: dict, instruction: str, result: dict):
    """Gọi Claude qua API ở chế độ streaming, yield từng đoạn chữ để hiển thị dần."""
    with client.beta.messages.stream(
        model=MODEL,
        max_tokens=16000,
        system=SYSTEM_PROMPT,
        # Nếu model từ chối vì bộ lọc an toàn, API tự chạy lại trên model dự phòng.
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=[{
            "role": "user",
            "content": [file_block, {"type": "text", "text": instruction}],
        }],
    ) as stream:
        for text in stream.text_stream:
            yield text
        result["message"] = stream.get_final_message()


def run_with_api(name: str, data: bytes, instruction: str):
    try:
        file_block = build_file_block(name, data)
    except ValueError as e:
        st.error(str(e))
        return

    result: dict = {}
    try:
        with st.spinner("Claude đang đọc tài liệu..."):
            st.write_stream(stream_summary(anthropic.Anthropic(), file_block, instruction, result))
    except anthropic.AuthenticationError:
        st.error("API key không hợp lệ. Kiểm tra lại ANTHROPIC_API_KEY.")
        return
    except anthropic.RateLimitError:
        st.error("Đang bị giới hạn tốc độ (rate limit). Thử lại sau ít phút.")
        return
    except anthropic.BadRequestError as e:
        st.error(f"Yêu cầu không hợp lệ: {e.message}")
        return
    except anthropic.APIStatusError as e:
        st.error(f"Lỗi từ API ({e.status_code}): {e.message}")
        return
    except anthropic.APIConnectionError:
        st.error("Không kết nối được tới Anthropic API. Kiểm tra mạng.")
        return

    message = result.get("message")
    if message is None:
        return
    if message.stop_reason == "refusal":
        st.warning("Model từ chối tóm tắt tài liệu này.")
    elif message.stop_reason == "max_tokens":
        st.warning("Bản tóm tắt bị cắt vì quá dài.")

    usage = message.usage
    st.caption(f"Anthropic API · Model: {message.model} · "
               f"Token vào: {usage.input_tokens} · Token ra: {usage.output_tokens}")


# ---------------------------------------------------------------------------
# Cách 2: Claude Code (lệnh `claude -p` chạy không tương tác)
# ---------------------------------------------------------------------------

def write_file_for_claude_code(name: str, data: bytes, folder: str) -> str:
    """Lưu file vào thư mục tạm để Claude Code đọc bằng công cụ Read.

    PDF, ảnh và file chữ giữ nguyên; DOCX đổi sang .txt vì Read không đọc được DOCX.
    """
    ext = get_ext(name)
    safe_name = os.path.basename(name) or "tai-lieu"

    if ext in IMAGE_TYPES or ext == "pdf":
        out_name, payload = safe_name, data
    else:
        text = read_text(name, data)  # kiểm tra định dạng + nội dung
        out_name = safe_name if ext in TEXT_TYPES else safe_name + ".txt"
        payload = text.encode("utf-8")

    with open(os.path.join(folder, out_name), "wb") as f:
        f.write(payload)
    return out_name


def claude_code_env() -> dict:
    env = os.environ.copy()
    # Dùng tài khoản Claude Code đã đăng nhập, không dùng key API trong .env.
    env.pop("ANTHROPIC_API_KEY", None)
    # Cho phép chạy cả khi app được mở từ bên trong một phiên Claude Code.
    env.pop("CLAUDECODE", None)
    return env


def stream_summary_claude_code(claude_bin: str, name: str, data: bytes, instruction: str, result: dict):
    """Chạy `claude -p` trong thư mục tạm chứa file, yield từng đoạn chữ khi Claude viết."""
    with tempfile.TemporaryDirectory(prefix="tomtat-") as folder:
        file_name = write_file_for_claude_code(name, data, folder)
        prompt = (
            f"{SYSTEM_PROMPT}\n\n"
            f"Tài liệu cần tóm tắt là file `{file_name}` trong thư mục hiện tại. "
            "Hãy đọc file bằng công cụ Read, không viết gì trước khi đọc xong, "
            "rồi chỉ trả về bản tóm tắt.\n\n"
            f"{instruction}"
        )
        cmd = [
            claude_bin, "-p",
            "--model", MODEL,
            "--output-format", "stream-json", "--verbose", "--include-partial-messages",
            "--tools", "Read", "--allowedTools", "Read",  # chỉ cho phép đọc file
            "--no-session-persistence",
            "--setting-sources", "",  # bỏ qua settings/hooks của người dùng và dự án
            "--strict-mcp-config",    # không nạp MCP server nào
        ]
        stderr_path = os.path.join(folder, "_stderr.txt")
        with open(stderr_path, "w", encoding="utf-8") as stderr_file:
            # Prompt gửi qua stdin để tránh lỗi ký tự tiếng Việt khi qua claude.cmd trên Windows.
            proc = subprocess.Popen(
                cmd, cwd=folder, env=claude_code_env(),
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=stderr_file,
                text=True, encoding="utf-8", errors="replace",
            )
            try:
                proc.stdin.write(prompt)
                proc.stdin.close()

                wrote_text = False
                for line in proc.stdout:
                    line = line.strip()
                    if not line.startswith("{"):
                        continue
                    event = json.loads(line)
                    etype = event.get("type")

                    if etype == "stream_event":
                        ev = event.get("event", {})
                        if ev.get("type") == "message_start" and wrote_text:
                            yield "\n\n"  # tách chữ giữa các lượt trả lời
                        elif ev.get("type") == "content_block_delta":
                            delta = ev.get("delta", {})
                            if delta.get("type") == "text_delta":
                                wrote_text = True
                                yield delta.get("text", "")
                    elif etype == "result":
                        result["cc"] = event

                proc.wait(timeout=CC_TIMEOUT_SECONDS)
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()

        result["returncode"] = proc.returncode
        with open(stderr_path, encoding="utf-8", errors="replace") as f:
            result["stderr"] = f.read().strip()


def run_with_claude_code(claude_bin: str, name: str, data: bytes, instruction: str):
    result: dict = {}
    try:
        with st.spinner("Claude Code đang đọc tài liệu..."):
            st.write_stream(stream_summary_claude_code(claude_bin, name, data, instruction, result))
    except ValueError as e:
        st.error(str(e))
        return
    except subprocess.TimeoutExpired:
        st.error(f"Claude Code chạy quá {CC_TIMEOUT_SECONDS} giây, đã dừng.")
        return
    except OSError as e:
        st.error(f"Không chạy được lệnh claude: {e}")
        return

    final = result.get("cc")
    if final is None or final.get("is_error"):
        detail = (final or {}).get("result") or result.get("stderr") or "không có thông tin lỗi"
        st.error(f"Claude Code báo lỗi (mã thoát {result.get('returncode')}): {detail}")
        return

    usage = final.get("usage") or {}
    models = ", ".join(final.get("modelUsage", {}).keys()) or MODEL
    cost = final.get("total_cost_usd")
    cost_text = f" · Chi phí ước tính: ${cost:.4f}" if cost is not None else ""
    st.caption(f"Claude Code · Model: {models} · Token ra: {usage.get('output_tokens', '?')} · "
               f"Thời gian: {final.get('duration_ms', 0) / 1000:.1f}s{cost_text}")


# ---------------------------------------------------------------------------
# Giao diện
# ---------------------------------------------------------------------------

def main():
    st.set_page_config(page_title="Tóm tắt tài liệu", page_icon="📄")
    st.title("📄 Tóm tắt tài liệu bằng AI")
    st.caption(f"Upload một file, Claude ({MODEL}) sẽ tóm tắt nội dung giúp bạn.")

    with st.sidebar:
        st.header("Tuỳ chọn")
        backend = st.radio(
            "Cách gọi AI", [BACKEND_API, BACKEND_CC],
            help="Anthropic API cần ANTHROPIC_API_KEY. "
                 "Claude Code dùng lệnh `claude` đã đăng nhập trên máy, không cần key.",
        )
        length = st.radio("Độ dài tóm tắt", list(LENGTHS), index=1)
        language = st.selectbox("Ngôn ngữ trả lời", ["Tiếng Việt", "English"])
        extra = st.text_area("Yêu cầu thêm (tuỳ chọn)", placeholder="VD: tập trung vào phần chi phí")

    claude_bin = None
    if backend == BACKEND_API:
        if not os.getenv("ANTHROPIC_API_KEY"):
            st.error("Chưa có ANTHROPIC_API_KEY. Tạo file `.env` (xem `.env.example`) rồi chạy lại app, "
                     "hoặc chọn cách gọi **Claude Code** ở thanh bên.")
            st.stop()
    else:
        claude_bin = shutil.which("claude")
        if claude_bin is None:
            st.error("Không tìm thấy lệnh `claude`. Cài Claude Code: `npm install -g @anthropic-ai/claude-code`, "
                     "chạy `claude` một lần để đăng nhập, rồi mở lại app.")
            st.stop()

    uploaded = st.file_uploader(
        "Chọn file",
        type=["pdf", "docx", *sorted(TEXT_TYPES), *IMAGE_TYPES],
    )
    if uploaded is None:
        return

    st.write(f"**{uploaded.name}** — {uploaded.size / 1024:.1f} KB")

    if not st.button("Tóm tắt", type="primary"):
        return

    instruction = f"Hãy tóm tắt tài liệu trên. {LENGTHS[length]} Trả lời bằng {language}."
    if extra.strip():
        instruction += f"\nYêu cầu thêm của người dùng: {extra.strip()}"

    if backend == BACKEND_API:
        run_with_api(uploaded.name, uploaded.getvalue(), instruction)
    else:
        run_with_claude_code(claude_bin, uploaded.name, uploaded.getvalue(), instruction)


if __name__ == "__main__":
    main()
