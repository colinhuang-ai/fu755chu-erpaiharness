// Trợ lý AI: UI chỉ gọi backend (/api/backoffice/assistant/*); backend giữ API key và gọi Claude.
// Câu trả lời stream về dạng Server-Sent Events: {type:'text'|'tool'|'done'|'error', ...}.
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowUp, Eraser, Loader2, Sparkles, Square, X } from 'lucide-react';
import { useSession } from '../session';

const API = '/api/backoffice/assistant';

interface Msg { role: 'user' | 'assistant'; content: string; tool?: string; error?: string }
type Status = { state: 'loading' } | { state: 'ready'; model: string } | { state: 'off'; reason: string };

const SUGGESTIONS = [
  'Có yêu cầu nào đang chờ tôi duyệt?',
  'Khách Minh Phát còn hạn mức bao nhiêu, có nợ quá hạn không?',
  'Liệt kê các đơn đang thực hiện',
  'Tóm tắt pipeline đơn hàng hôm nay',
];

export function AssistantButton({ open, onToggle }: { open: boolean; onToggle(): void }) {
  return (
    <button type="button" className={`btn ghost sm ai-toggle${open ? ' on' : ''}`} onClick={onToggle} aria-expanded={open} aria-controls="ai-panel">
      <Sparkles size={15} aria-hidden="true" /><span className="hide-sm">Trợ lý AI</span>
    </button>
  );
}

/** Nút chat nổi góc dưới phải, ẩn khi khung chat đang mở. */
export function AssistantFab({ open, onOpen }: { open: boolean; onOpen(): void }) {
  if (open) return null;
  return (
    <button type="button" className="ai-fab" onClick={onOpen} aria-controls="ai-panel" aria-expanded={false}>
      <Sparkles size={18} aria-hidden="true" /><span>Hỏi trợ lý AI</span>
    </button>
  );
}

export function AssistantPanel({ open, onClose }: { open: boolean; onClose(): void }) {
  const { user } = useSession();
  const [status, setStatus] = useState<Status>({ state: 'loading' });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  // Đổi người dùng (giả lập đăng nhập) → hội thoại mới, vì dữ liệu tra theo quyền người hỏi.
  useEffect(() => { abort.current?.abort(); setMsgs([]); setBusy(false); }, [user.id]);

  useEffect(() => {
    if (!open) return;
    box.current?.focus();
    setStatus({ state: 'loading' });
    fetch(`${API}/status`, { headers: { 'X-User-Id': user.id } })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(s => setStatus(s.enabled ? { state: 'ready', model: s.model }
        : { state: 'off', reason: 'Backend chưa cấu hình ANTHROPIC_API_KEY. Điền key vào backend/.env rồi khởi động lại backend.' }))
      .catch(() => setStatus({ state: 'off', reason: 'Không kết nối được backend (http://127.0.0.1:5000). Hãy chạy backend trước.' }));
  }, [open, user.id]);

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs]);

  const patchLast = (fn: (m: Msg) => Msg) => setMsgs(ms => [...ms.slice(0, -1), fn(ms[ms.length - 1])]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy || status.state !== 'ready') return;
    // Gửi lịch sử text (bỏ lượt lỗi), xen kẽ user/assistant theo yêu cầu của API.
    const history = [...msgs.filter(m => !m.error && m.content), { role: 'user' as const, content: q }]
      .filter((m, i, a) => i === a.length - 1 || m.role !== a[i + 1].role)
      .slice(-40)
      .map(({ role, content }) => ({ role, content }));
    while (history.length && history[0].role !== 'user') history.shift();
    setMsgs(ms => [...ms, { role: 'user', content: q }, { role: 'assistant', content: '' }]);
    setInput('');
    setBusy(true);
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const res = await fetch(`${API}/chat`, {
        method: 'POST', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', 'X-User-Id': user.id },
        body: JSON.stringify({ messages: history }),
      });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error?.message ?? `Lỗi HTTP ${res.status}`);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop() ?? '';
        for (const part of parts) {
          const line = part.split('\n').find(l => l.startsWith('data:'));
          if (!line) continue;
          const ev = JSON.parse(line.slice(5));
          if (ev.type === 'text') patchLast(m => ({ ...m, content: m.content + ev.text, tool: undefined }));
          else if (ev.type === 'tool') patchLast(m => ({ ...m, tool: ev.label }));
          else if (ev.type === 'error') patchLast(m => ({ ...m, tool: undefined, error: ev.message }));
          else if (ev.type === 'done') patchLast(m => ({ ...m, tool: undefined }));
        }
      }
    } catch (e) {
      const aborted = (e as Error).name === 'AbortError';
      patchLast(m => ({ ...m, tool: undefined, error: aborted ? (m.content ? undefined : 'Đã dừng.') : (e as Error).message }));
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); }
    if (e.key === 'Escape') onClose();
  }

  if (!open) return null;
  return (
    <aside className="ai-panel" id="ai-panel" aria-label="Trợ lý AI">
      <div className="ai-h">
        <Sparkles size={16} aria-hidden="true" />
        <div className="grow">
          <div className="ai-title">Trợ lý AI</div>
          <div className="ai-sub">{status.state === 'ready' ? `Claude · ${status.model}` : status.state === 'loading' ? 'Đang kết nối…' : 'Chưa sẵn sàng'}</div>
        </div>
        <button type="button" className="btn ghost icon sm" onClick={() => { abort.current?.abort(); setMsgs([]); }} disabled={!msgs.length} aria-label="Xóa hội thoại" title="Xóa hội thoại"><Eraser size={15} aria-hidden="true" /></button>
        <button type="button" className="btn ghost icon sm" onClick={onClose} aria-label="Đóng trợ lý"><X size={16} aria-hidden="true" /></button>
      </div>

      <div className="ai-list" ref={list} aria-live="polite">
        {status.state === 'off' && <div className="ai-note">{status.reason}</div>}
        {!msgs.length && status.state === 'ready' && (
          <div className="ai-empty">
            <p>Hỏi về đơn hàng, công nợ khách, hộp duyệt hay pipeline. Trợ lý chỉ đọc dữ liệu trong phạm vi quyền của bạn.</p>
            {SUGGESTIONS.map(s => <button key={s} type="button" className="ai-chip" onClick={() => send(s)}>{s}</button>)}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`ai-msg ${m.role}`}>
            {m.role === 'user' ? m.content : <Markdown text={m.content} />}
            {m.tool && <div className="ai-tool"><Loader2 size={13} className="spin" aria-hidden="true" />{m.tool}…</div>}
            {m.role === 'assistant' && !m.content && !m.tool && !m.error && busy && i === msgs.length - 1 &&
              <div className="ai-tool"><Loader2 size={13} className="spin" aria-hidden="true" />Đang suy nghĩ…</div>}
            {m.error && <div className="ai-err">{m.error}</div>}
          </div>
        ))}
      </div>

      <form className="ai-f" onSubmit={e => { e.preventDefault(); send(input); }}>
        <textarea ref={box} rows={2} value={input} onChange={e => setInput(e.target.value)} onKeyDown={onKey} maxLength={8000}
          placeholder={status.state === 'ready' ? 'Hỏi trợ lý… (Enter để gửi, Shift+Enter xuống dòng)' : 'Trợ lý chưa sẵn sàng'}
          disabled={status.state !== 'ready'} aria-label="Câu hỏi cho trợ lý" />
        {busy
          ? <button type="button" className="btn icon sm" onClick={() => abort.current?.abort()} aria-label="Dừng"><Square size={14} aria-hidden="true" /></button>
          : <button type="submit" className="btn primary icon sm" disabled={!input.trim() || status.state !== 'ready'} aria-label="Gửi"><ArrowUp size={16} aria-hidden="true" /></button>}
      </form>
    </aside>
  );
}

// ---------------- Markdown tối giản (đoạn, danh sách, bảng, tiêu đề, **đậm**, `code`) – không dùng innerHTML ----------------
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_\s][^_]*_)/g).map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2) return <code key={i}>{p.slice(1, -1)}</code>;
    if (p.startsWith('_') && p.endsWith('_') && p.length > 2) return <em key={i}>{p.slice(1, -1)}</em>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

function Markdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^\s*\|/.test(line)) {
      const rows: string[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      const body = rows.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r));
      const [head, ...rest] = body;
      out.push(
        <div className="ai-table" key={i}><table>
          <thead><tr>{cells(head).map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
          <tbody>{rest.map((r, k) => <tr key={k}>{cells(r).map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
      continue;
    }
    if (/^\s*([-*•]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•]|\d+\.)\s+/, ''));
      const List = ordered ? 'ol' : 'ul';
      out.push(<List key={i}>{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</List>);
      continue;
    }
    const h = line.match(/^#{1,4}\s+(.*)/);
    if (h) { out.push(<p key={i} className="ai-hd">{inline(h[1])}</p>); i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(\||[-*•]\s|\d+\.\s|#{1,4}\s)/.test(lines[i])) para.push(lines[i++]);
    out.push(<p key={i}>{para.flatMap((t, j) => (j ? [<br key={`b${j}`} />, ...inline(t)] : inline(t)))}</p>);
  }
  return <>{out}</>;
}
