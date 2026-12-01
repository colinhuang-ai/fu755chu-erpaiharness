// Runner: nhận việc từ văn phòng agent, chạy Claude Code headless (`claude -p`) cho từng agent,
// stream nhật ký về trình duyệt qua SSE. Chỉ nghe trên 127.0.0.1.
// Chạy: npm run runner   (mặc định cổng 5190; Vite proxy /office/api → đây)
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.RUNNER_PORT ?? 5190);
const MAX_PARALLEL = Number(process.env.RUNNER_PARALLEL ?? 3);
const ROOT = dirname(fileURLToPath(import.meta.url));
const WS = join(ROOT, 'workspace');
const DATA = join(ROOT, 'data');
const PROPOSALS = join(DATA, 'proposals.jsonl');
const TSX = join(ROOT, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const MCP = join(ROOT, 'mcp-erp.ts');
mkdirSync(WS, { recursive: true });
mkdirSync(DATA, { recursive: true });

function claudeBin() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  if (process.platform === 'win32' && process.env.APPDATA) {
    const exe = join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (existsSync(exe)) return exe;
  }
  return 'claude';
}
const BIN = claudeBin();
let version = '';
execFile(BIN, ['--version'], (err, out) => { version = err ? '' : out.trim(); });

// ---------- Kiểu dữ liệu ----------
type LineKind = 'prompt' | 'tool' | 'out' | 'say' | 'ask' | 'fb' | 'sys' | 'err';
interface Line { k: LineKind; s: string }
interface RunConfig { model: string; effort: string; permission: string; budgetUsd: number; tools: string[]; prompt: string }
interface RunTask { id: string; kind: string; kindLabel: string; title: string; ref?: string; customer?: string; amount?: number; liters?: number; detail?: string; feedback?: string[] }
interface RunReq { task: RunTask; agentId: string; agentName: string; agentTitle: string; config: RunConfig }
interface RunResult { text: string; costUsd: number; tokens: number; turns: number; durationMs: number; subtype: string }
interface Run {
  id: string; req: RunReq; status: 'queued' | 'running' | 'done' | 'error' | 'stopped';
  lines: Line[]; result?: RunResult; error?: string; startedAt?: number; proc?: ChildProcess; clients: Set<ServerResponse>; stderr: string;
}
const runs = new Map<string, Run>();

// ---------- Dựng lệnh ----------
function buildPrompt(t: RunTask) {
  const facts = [
    t.ref && `Chứng từ: ${t.ref}`, t.customer && `Khách: ${t.customer}`,
    t.liters && `Số lượng: ${t.liters.toLocaleString('vi-VN')} L`, t.amount && `Giá trị ước tính: ${Math.round(t.amount).toLocaleString('vi-VN')} ₫`,
    t.detail && `Ghi chú: ${t.detail}`,
  ].filter(Boolean).join('\n');
  const fb = t.feedback?.length ? `\n\nNgười duyệt đã trả lại, góp ý:\n${t.feedback.map((f, i) => `${i + 1}. ${f}`).join('\n')}\nHãy sửa theo góp ý.` : '';
  return `Việc (${t.kindLabel}): ${t.title}\n${facts}${fb}

Cách làm:
- Tra cứu dữ liệu bằng công cụ MCP (erp, bank, hrm…). Không đoán số liệu.
- Mọi thao tác ghi (tạo, duyệt, phát hành, gửi khách…) chỉ là ĐỀ XUẤT: gọi công cụ đề xuất tương ứng. Không có gì có hiệu lực cho tới khi người duyệt bấm Duyệt.
- Kết thúc bằng tóm tắt tiếng Việt tối đa 5 dòng: đã kiểm tra gì, đề xuất gì, rủi ro người duyệt cần lưu ý.`;
}
function buildArgs(r: Run, mcpFile: string) {
  const c = r.req.config;
  const builtins = c.tools.filter(t => !t.startsWith('mcp__'));
  const system = `${c.prompt}\nBạn là agent "${r.req.agentName}" (${r.req.agentTitle}) trong văn phòng VibeERP bán buôn xăng dầu. Trả lời bằng tiếng Việt, ngắn gọn.`;
  return [
    '-p', '--model', c.model, '--effort', c.effort, '--permission-mode', c.permission, '--permission-prompts', 'none',
    '--restricted', '--strict-mcp-config', '--mcp-config', mcpFile, '--tools', builtins.join(','),
    '--allowedTools', c.tools.join(','), '--append-system-prompt', system, '--max-budget-usd', String(c.budgetUsd),
    '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
  ];
}
function mcpConfig(r: Run) {
  const servers = [...new Set(r.req.config.tools.filter(t => t.startsWith('mcp__')).map(t => t.split('__')[1]))];
  return {
    mcpServers: Object.fromEntries(servers.map(ns => [ns, {
      command: process.execPath, args: [TSX, MCP, '--ns', ns],
      env: { AGENT_ID: r.req.agentId, TASK_ID: r.req.task.id, RUN_ID: r.id, PROPOSALS_FILE: PROPOSALS },
    }])),
  };
}

// ---------- Phát sự kiện ----------
function emit(r: Run, payload: unknown) {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const c of r.clients) c.write(data);
}
function push(r: Run, line: Line) { r.lines.push(line); emit(r, { type: 'line', line }); }
const short = (x: string, n = 220) => { const t = x.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
function toolName(n: string) { const m = /^mcp__(.+?)__(.+)$/.exec(n); return m ? `${m[1]} - ${m[2]} (MCP)` : n; }

function onEvent(r: Run, ev: Record<string, any>) {
  if (ev.type === 'system' && ev.subtype === 'init') {
    const mcp = (ev.mcp_servers ?? []).map((m: { name: string; status: string }) => `${m.name} ${m.status === 'connected' ? '✓' : '✗'}`).join(', ');
    push(r, { k: 'sys', s: `claude ${version.split(' ')[0]} · ${ev.model} · MCP: ${mcp || 'không có'}` });
  } else if (ev.type === 'assistant') {
    for (const b of ev.message?.content ?? []) {
      if (b.type === 'text' && b.text?.trim()) push(r, { k: 'say', s: b.text.trim() });
      else if (b.type === 'tool_use') push(r, { k: 'tool', s: `${toolName(b.name)}(${short(JSON.stringify(b.input ?? {}), 160)})` });
    }
  } else if (ev.type === 'user') {
    for (const b of ev.message?.content ?? []) {
      if (b.type !== 'tool_result') continue;
      const text = typeof b.content === 'string' ? b.content : (b.content ?? []).map((x: { text?: string }) => x.text ?? '').join(' ');
      push(r, { k: b.is_error ? 'err' : 'out', s: short(text) });
    }
  } else if (ev.type === 'result') {
    const u = ev.usage ?? {};
    r.result = {
      text: ev.result ?? '', subtype: ev.subtype ?? '', costUsd: ev.total_cost_usd ?? 0, turns: ev.num_turns ?? 0, durationMs: ev.duration_ms ?? 0,
      tokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    };
    if (ev.subtype !== 'success') push(r, { k: 'err', s: `Kết thúc: ${ev.subtype}` });
  }
}

// ---------- Chạy ----------
function pump() {
  const running = [...runs.values()].filter(r => r.status === 'running').length;
  const next = [...runs.values()].find(r => r.status === 'queued');
  if (next && running < MAX_PARALLEL) { start(next); pump(); }
}
function start(r: Run) {
  const dir = join(WS, r.req.agentId);
  mkdirSync(dir, { recursive: true });
  const mcpFile = join(dir, `.mcp-${r.id}.json`);
  writeFileSync(mcpFile, JSON.stringify(mcpConfig(r), null, 2));
  r.status = 'running'; r.startedAt = Date.now();
  emit(r, { type: 'status', status: r.status });
  const proc = spawn(BIN, buildArgs(r, mcpFile), { cwd: dir, env: process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  r.proc = proc;
  proc.stdin.end(buildPrompt(r.req.task));
  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk: string) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      try { onEvent(r, JSON.parse(line)); } catch { /* dòng không phải JSON */ }
    }
  });
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (d: string) => { r.stderr = (r.stderr + d).slice(-3000); });
  proc.on('error', e => { r.error = `Không chạy được Claude Code: ${e.message}`; });
  proc.on('close', code => {
    r.proc = undefined;
    if (r.status === 'stopped') { /* đã dừng tay */ }
    else if (r.result && r.result.subtype === 'success') r.status = 'done';
    else { r.status = 'error'; r.error ??= r.result ? `Claude Code dừng: ${r.result.subtype}` : `Claude Code thoát mã ${code}. ${short(r.stderr, 400)}`; }
    emit(r, { type: 'end', status: r.status, result: r.result, error: r.error });
    for (const c of r.clients) c.end();
    r.clients.clear();
    console.log(`[runner] ${r.id} ${r.req.agentId} ${r.status}${r.result ? ` $${r.result.costUsd.toFixed(4)}` : ''}`);
    pump();
  });
}

// ---------- HTTP ----------
function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
async function readBody(req: IncomingMessage) {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}
const view = (r: Run) => ({ id: r.id, taskId: r.req.task.id, agentId: r.req.agentId, status: r.status, lines: r.lines, result: r.result, error: r.error });

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname.replace(/^\/office/, '').replace(/\/$/, '');
  try {
    if (req.method === 'GET' && path === '/api/health') return json(res, 200, { ok: true, claude: version || null, bin: BIN, parallel: MAX_PARALLEL, running: [...runs.values()].filter(r => r.status === 'running').length });
    if (req.method === 'POST' && path === '/api/runs') {
      const body = (await readBody(req)) as RunReq;
      if (!body?.task?.id || !body.agentId || !body.config?.model) return json(res, 400, { error: 'Thiếu task, agentId hoặc config' });
      body.config.budgetUsd = Math.min(Math.max(Number(body.config.budgetUsd) || 0.5, 0.05), 5);
      const r: Run = { id: randomUUID().slice(0, 8), req: body, status: 'queued', lines: [], clients: new Set(), stderr: '' };
      runs.set(r.id, r);
      pump();
      return json(res, 201, view(r));
    }
    const m = /^\/api\/runs\/([\w-]+)(\/events|\/stop)?$/.exec(path);
    if (m) {
      const r = runs.get(m[1]);
      if (!r) return json(res, 404, { error: 'Không có phiên này (runner đã khởi động lại?)' });
      if (req.method === 'GET' && !m[2]) return json(res, 200, view(r));
      if (req.method === 'POST' && m[2] === '/stop') {
        if (r.status === 'queued' || r.status === 'running') { r.status = 'stopped'; r.error = 'Đã dừng'; r.proc?.kill(); if (!r.proc) { emit(r, { type: 'end', status: r.status, error: r.error }); pump(); } }
        return json(res, 200, view(r));
      }
      if (req.method === 'GET' && m[2] === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
        res.write(`data: ${JSON.stringify({ type: 'snapshot', run: view(r) })}\n\n`);
        if (r.status === 'queued' || r.status === 'running') { r.clients.add(res); req.on('close', () => r.clients.delete(res)); }
        else res.end();
        return;
      }
    }
    if (req.method === 'GET' && path === '/api/proposals') {
      const run = url.searchParams.get('run');
      const rows = existsSync(PROPOSALS) ? readFileSync(PROPOSALS, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
      return json(res, 200, rows.filter((p: { run: string }) => !run || p.run === run));
    }
    json(res, 404, { error: 'Không có đường dẫn này' });
  } catch (e) {
    json(res, 500, { error: (e as Error).message });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`[runner] http://127.0.0.1:${PORT} · claude: ${BIN} · tối đa ${MAX_PARALLEL} phiên song song`));
