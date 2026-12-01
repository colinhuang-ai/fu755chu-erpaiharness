// Mô phỏng văn phòng: lưới đi lại, việc (task), agent làm việc, người duyệt cuối.
import {
  addDays, createSeed, customer as customerOf, docAmount, docLiters, nowISO, SEED_VERSION, type ErpState,
} from '@shared';
import {
  AGENTS, COFFEE_SPOTS, DECOR, DEPT_PROMPT, H, KINDS, ROOMS, W, agentDef, effortInfo, modelInfo, toolsOf,
  type AgentDef, type Dept, type Effort, type Kind, type ModelId, type PermMode,
} from './data';

// ---------- Lưới ----------
export const WALL = 1, BLOCK = 2;
function buildGrid(): number[][] {
  const g = Array.from({ length: H }, () => Array<number>(W).fill(0));
  for (const r of ROOMS) {
    for (let x = r.x0; x <= r.x1; x++) { g[r.y0][x] = WALL; g[r.y1][x] = WALL; }
    for (let y = r.y0; y <= r.y1; y++) { g[y][r.x0] = WALL; g[y][r.x1] = WALL; }
  }
  for (let y = 11; y <= 15; y++) { g[y][0] = WALL; g[y][W - 1] = WALL; }
  for (const r of ROOMS) for (const [x, y] of r.doors) g[y][x] = 0;
  for (const d of DECOR) if (d.block) for (let y = d.y; y < d.y + d.h; y++) for (let x = d.x; x < d.x + d.w; x++) g[y][x] = BLOCK;
  for (const a of AGENTS) if (!a.deskless) g[a.seat[1] + 1][a.seat[0]] = BLOCK;   // bàn làm việc
  return g;
}
export const GRID = buildGrid();
const walkable = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && GRID[y][x] === 0;

export function findPath(from: [number, number], to: [number, number]): [number, number][] {
  const [sx, sy] = from, [tx, ty] = to;
  if (sx === tx && sy === ty) return [];
  const prev = new Map<number, number>();
  const key = (x: number, y: number) => y * W + x;
  const q: [number, number][] = [[sx, sy]];
  prev.set(key(sx, sy), -1);
  while (q.length) {
    const [x, y] = q.shift()!;
    if (x === tx && y === ty) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!walkable(nx, ny) || prev.has(key(nx, ny))) continue;
      prev.set(key(nx, ny), key(x, y));
      q.push([nx, ny]);
    }
  }
  if (!prev.has(key(tx, ty))) return [];
  const path: [number, number][] = [];
  let k = key(tx, ty);
  while (k !== key(sx, sy)) { path.unshift([k % W, Math.floor(k / W)]); k = prev.get(k)!; }
  return path;
}
/** Ô đứng cạnh chỗ ngồi của agent khác (để đưa giấy tờ) */
function handoffTile(a: AgentDef): [number, number] {
  const [x, y] = a.seat;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [1, -1], [-1, -1]]) if (walkable(x + dx, y + dy)) return [x + dx, y + dy];
  return [x, y];
}

// ---------- Kiểu dữ liệu ----------
export type TaskStatus = 'todo' | 'doing' | 'review' | 'done';
export interface Task {
  id: string; no: number; kind: Kind; title: string;
  ref?: string; customer?: string; amount?: number; liters?: number; detail?: string;
  flow?: string; needsGD?: boolean;
  assignee?: string; status: TaskStatus; progress: number; priority: 'gấp' | 'thường';
  createdAt: number; doneAt?: number; reviewAt?: number;
  feedback: string[]; rework: number; tokens: number; cost: number; doneBy?: string; model?: ModelId;
  /** Chạy thật bằng Claude Code qua runner (không mô phỏng) */
  real?: boolean; runId?: string; live?: { k: string; s: string }[]; runError?: string;
}
export type Mode = 'idle' | 'walk' | 'work' | 'coffee' | 'courier';
export interface AgentRt {
  id: string; x: number; y: number; path: [number, number][]; mode: Mode;
  goal?: 'seat' | 'coffee' | 'courier'; taskId?: string; idle: number; idleLimit: number; stay: number;
  errands: string[]; carry: boolean; face: 1 | -1; step: number;
  bubble?: { text: string; until: number };
  stats: { done: number; tokens: number; cost: number; returned: number };
  lastTaskId?: string;
}
export interface AgentConfig { model: ModelId; effort: Effort; permission: PermMode; budgetUsd: number; tools: string[]; prompt: string }
export interface FeedItem { t: number; who?: string; text: string; kind?: 'ok' | 'warn' | 'info' | 'human' }
export interface Office {
  v: number; time: number; seq: number; flowSeq: number;
  tasks: Task[]; agents: Record<string, AgentRt>; config: Record<string, AgentConfig>;
  feed: FeedItem[]; auto: boolean; speed: 0 | 1 | 2 | 4;
  /** Việc bắt đầu từ lúc bật sẽ chạy bằng Claude Code thật */
  live?: boolean;
}

export const defaultConfig = (d: Dept): AgentConfig => ({
  model: 'claude-opus-5-5', effort: 'medium', permission: 'dontAsk', budgetUsd: 0.5, tools: toolsOf(d), prompt: DEPT_PROMPT[d],
});

// ---------- Khởi tạo từ dữ liệu ERP ----------
const ERP_KEY = `vibeerp-state-v${SEED_VERSION}`;
export function loadErp(): ErpState {
  try {
    const raw = localStorage.getItem(ERP_KEY);
    if (raw) { const s = JSON.parse(raw) as ErpState; if (s.version === SEED_VERSION) return s; }
  } catch { /* dùng dữ liệu mẫu */ }
  return createSeed();
}

function newAgentRt(a: AgentDef): AgentRt {
  return {
    id: a.id, x: a.seat[0], y: a.seat[1], path: [], mode: 'idle', idle: 0, idleLimit: 8 + Math.random() * 14, stay: 0,
    errands: [], carry: false, face: 1, step: 0, stats: { done: 0, tokens: 0, cost: 0, returned: 0 },
  };
}

export function seedOffice(): Office {
  const s = loadErp();
  const o: Office = {
    v: 1, time: 0, seq: 0, flowSeq: 0, tasks: [], agents: {}, config: {}, feed: [], auto: true, speed: 1,
  };
  for (const a of AGENTS) { o.agents[a.id] = newAgentRt(a); o.config[a.id] = defaultConfig(a.dept); }
  const add = (t: Partial<Task> & { kind: Kind; title: string }) => addTask(o, t);
  const cname = (id: string) => customerOf(s, id)?.short ?? id;
  const cap = <T,>(arr: T[], n: number) => arr.slice(0, n);

  for (const q of cap(s.quotes.filter(q => q.status === 'Nháp'), 3))
    add({ kind: 'quote', title: `Hoàn thiện báo giá ${cname(q.customerId)}`, ref: q.no, customer: cname(q.customerId), amount: docAmount(q.lines), liters: docLiters(q.lines), assignee: agentDef(q.salesRepId) ? q.salesRepId : undefined, flow: newFlow(o) });
  for (const ap of cap(s.approvals.filter(a => a.status === 'Chờ duyệt'), 4)) {
    const ord = s.orders.find(x => x.id === ap.docId);
    add({
      kind: ap.currentLevel === 'GD' ? 'approve_gd' : 'approve_tp', title: `Duyệt ${ap.docType.toLowerCase()} ${cname(ap.customerId)}`,
      ref: ap.docNo, customer: cname(ap.customerId), amount: ord ? docAmount(ord.lines) : undefined, liters: ord ? docLiters(ord.lines) : undefined,
      detail: ap.violations.map(v => v.label).join(' · '), needsGD: ap.finalLevel === 'GD', priority: 'gấp', flow: newFlow(o),
    });
  }
  for (const ord of cap(s.orders.filter(x => x.status === 'Đã duyệt' && !s.releases.some(r => r.orderId === x.id)), 3))
    add({ kind: 'lxk', title: `Lập lệnh xuất cho ${cname(ord.customerId)}`, ref: ord.no, customer: cname(ord.customerId), amount: docAmount(ord.lines), liters: docLiters(ord.lines), flow: newFlow(o) });
  for (const r of cap(s.releases.filter(r => ['Đã gán xe', 'Tài xế đã nhận', 'Đang xuất'].includes(r.status)), 3)) {
    const keeper = AGENTS.find(a => a.dept === 'THUKHO' && a.warehouseId === r.warehouseId);
    add({ kind: 'export', title: `Xuất kho ${r.no}`, ref: r.no, customer: cname(r.customerId), liters: r.lines.reduce((a, l) => a + l.qty, 0), assignee: keeper?.id, flow: newFlow(o) });
  }
  for (const tr of cap(s.trips.filter(t => t.status === 'Kế hoạch' || t.status === 'Đang chạy'), 2)) {
    const d = s.drivers.find(x => x.id === tr.driverId);
    const rel = s.releases.find(r => tr.releaseIds.includes(r.id));
    add({ kind: 'deliver', title: `Giao chuyến ${tr.no}`, ref: tr.no, customer: rel ? cname(rel.customerId) : undefined, assignee: d && agentDef(d.userId) ? d.userId : undefined, flow: newFlow(o) });
  }
  for (const inv of cap(s.invoices.filter(i => i.status === 'Nháp' || i.status === 'Lỗi phát hành'), 3))
    add({ kind: 'invoice', title: inv.status === 'Lỗi phát hành' ? `Sửa HĐ lỗi – ${cname(inv.customerId)}` : `Phát hành HĐ ${cname(inv.customerId)}`, ref: s.orders.find(x => x.id === inv.orderId)?.no, customer: cname(inv.customerId), amount: inv.total, detail: inv.error, priority: inv.status === 'Lỗi phát hành' ? 'gấp' : 'thường', flow: newFlow(o) });
  for (const t of cap(s.bankTxns.filter(t => ['Mới', 'Gợi ý', 'Chưa xác định'].includes(t.status)), 3))
    add({ kind: 'collect', title: `Khớp sao kê: ${t.content}`, ref: t.bankRef, customer: t.customerId ? cname(t.customerId) : t.fromName, amount: t.amount, flow: newFlow(o) });
  for (const d of s.drivers) {
    const bad = d.certs.filter(c => c.expires < addDays(nowISO(), 30));   // hết hạn hoặc còn dưới 30 ngày
    if (bad.length) add({ kind: 'hr_cert', title: `Gia hạn ${bad[0].name} – ${d.code} ${d.name}`, ref: d.code, detail: bad.map(c => `${c.name} hết hạn ${c.expires.slice(0, 10)}`).join(' · '), priority: 'gấp' });
  }
  add({ kind: 'hr_payroll', title: 'Chốt chấm công tháng 11', ref: 'CC-2611' });
  add({ kind: 'hr_recruit', title: 'Tuyển 2 tài xế xe bồn hạng FC', ref: 'TD-2611-02' });

  // Hai việc đã làm xong sẵn để hộp duyệt có việc ngay
  for (const t of o.tasks.filter(t => t.kind === 'approve_tp' || t.kind === 'invoice').slice(0, 2)) {
    const ag = pickAgent(o, t);
    if (!ag) continue;
    finishWork(o, t, ag.id);
  }
  log(o, 'Mở cửa văn phòng. Các agent Claude Code đã đăng nhập.', 'info');
  return o;
}

function newFlow(o: Office) { o.flowSeq += 1; return `F${String(o.flowSeq).padStart(3, '0')}`; }

export function addTask(o: Office, t: Partial<Task> & { kind: Kind; title: string }): Task {
  o.seq += 1;
  const task: Task = {
    id: `T${o.seq}`, no: o.seq, status: 'todo', progress: 0, priority: 'thường', createdAt: o.time,
    feedback: [], rework: 0, tokens: 0, cost: 0, ...t,
  };
  o.tasks.push(task);
  return task;
}

export function log(o: Office, text: string, kind?: FeedItem['kind'], who?: string) {
  o.feed.unshift({ t: o.time, text, kind, who });
  if (o.feed.length > 60) o.feed.length = 60;
}

// ---------- Chọn agent ----------
const load = (o: Office, id: string) => o.tasks.filter(t => t.assignee === id && (t.status === 'todo' || t.status === 'doing')).length;
export function eligible(t: Task) { return AGENTS.filter(a => KINDS[t.kind].depts.includes(a.dept)); }
function pickAgent(o: Office, t: Task): AgentDef | undefined {
  const c = eligible(t);
  if (!c.length) return undefined;
  return [...c].sort((a, b) => load(o, a.id) - load(o, b.id))[0];
}

function speedOf(o: Office, agentId: string) {
  const c = o.config[agentId];
  return modelInfo(c.model).speed * effortInfo(c.effort).speed;
}
function costOf(o: Office, agentId: string, tokens: number) {
  const m = modelInfo(o.config[agentId].model);
  return (tokens * 0.8 * m.inPrice + tokens * 0.2 * m.outPrice) / 1e6;
}

function finishWork(o: Office, t: Task, agentId: string) {
  const tokens = Math.round(KINDS[t.kind].tokens * effortInfo(o.config[agentId].effort).tokens * (t.rework ? 0.6 : 1));
  const cost = costOf(o, agentId, tokens);
  t.tokens += tokens; t.cost += cost; t.progress = 1; t.status = 'review'; t.reviewAt = o.time; t.assignee = agentId; t.model = o.config[agentId].model;
  const st = o.agents[agentId].stats;
  st.tokens += tokens; st.cost += cost;
}

// ---------- Hành động của người duyệt ----------
export function approve(o: Office, taskId: string) {
  const t = o.tasks.find(x => x.id === taskId);
  if (!t || t.status !== 'review') return;
  t.status = 'done'; t.doneAt = o.time; t.doneBy = t.assignee;
  const doer = t.assignee ? o.agents[t.assignee] : undefined;
  if (doer) doer.stats.done += 1;
  log(o, `Bạn đã duyệt “${t.title}”`, 'human');
  let next = KINDS[t.kind].next;
  if (t.kind === 'approve_tp' && t.needsGD) next = 'approve_gd';
  if (!next) { log(o, `Hoàn tất chuỗi ${t.flow ?? ''} ${t.customer ? '– ' + t.customer : ''}`.trim(), 'ok'); return; }
  const n = addTask(o, {
    kind: next, title: `${KINDS[next].label}${t.customer ? ' – ' + t.customer : ''}`, ref: t.ref, customer: t.customer,
    amount: t.amount, liters: t.liters, flow: t.flow, needsGD: t.needsGD, priority: t.priority,
  });
  const target = pickAgent(o, n);
  if (target) {
    n.assignee = target.id;
    if (doer && target.id !== doer.id) {
      doer.errands.push(target.id);
      log(o, `${agentDef(doer.id)?.short} mang hồ sơ sang ${target.short} (${KINDS[next].label.toLowerCase()})`, 'info', doer.id);
    }
  }
}
export function returnTask(o: Office, taskId: string, note: string) {
  const t = o.tasks.find(x => x.id === taskId);
  if (!t || t.status !== 'review') return;
  t.status = 'todo'; t.progress = 0; t.rework += 1; t.feedback.push(note);
  if (t.assignee) o.agents[t.assignee].stats.returned += 1;
  log(o, `Bạn trả lại “${t.title}”: ${note}`, 'warn');
}
// ---------- Kết quả từ runner Claude Code ----------
function releaseAgent(o: Office, t: Task, bubble: string) {
  const a = Object.values(o.agents).find(x => x.taskId === t.id);
  if (!a) return;
  a.mode = 'idle'; a.taskId = undefined; a.lastTaskId = t.id; a.idle = 0;
  a.bubble = { text: bubble, until: o.time + 4 };
}
export function realProgress(o: Office, taskId: string, lines: { k: string; s: string }[]) {
  const t = o.tasks.find(x => x.id === taskId);
  if (!t || t.status !== 'doing') return;
  t.live = lines;
  t.progress = Math.min(0.95, 0.08 + lines.filter(l => l.k === 'tool').length * 0.12);
}
export function finishReal(o: Office, taskId: string, r: { costUsd: number; tokens: number }, lines: { k: string; s: string }[]) {
  const t = o.tasks.find(x => x.id === taskId);
  if (!t || t.status !== 'doing' || !t.assignee) return;
  t.live = lines; t.tokens += r.tokens; t.cost += r.costUsd; t.progress = 1; t.status = 'review'; t.reviewAt = o.time; t.model = o.config[t.assignee].model;
  const st = o.agents[t.assignee].stats;
  st.tokens += r.tokens; st.cost += r.costUsd;
  releaseAgent(o, t, '🙋 Chờ duyệt');
  log(o, `${agentDef(t.assignee)?.short} (Claude Code) xong “${t.title}” – $${r.costUsd.toFixed(3)} → chờ bạn duyệt`, 'ok', t.assignee);
}
export function failReal(o: Office, taskId: string, error: string, lines?: { k: string; s: string }[]) {
  const t = o.tasks.find(x => x.id === taskId);
  if (!t || t.status !== 'doing') return;
  if (lines) t.live = lines;
  t.runError = error; t.status = 'review'; t.reviewAt = o.time; t.progress = 1;
  releaseAgent(o, t, '⚠ Lỗi');
  log(o, `Phiên Claude Code của “${t.title}” lỗi: ${error}`, 'warn', t.assignee);
}
export function removeTask(o: Office, taskId: string) {
  const t = o.tasks.find(x => x.id === taskId);
  if (!t || t.status !== 'todo') return false;
  o.tasks = o.tasks.filter(x => x.id !== taskId);
  log(o, `Bạn hủy việc “${t.title}”`, 'human');
  return true;
}

export function assign(o: Office, taskId: string, agentId: string | undefined) {
  const t = o.tasks.find(x => x.id === taskId);
  if (!t || t.status !== 'todo') return false;
  if (agentId && !eligible(t).some(a => a.id === agentId)) return false;
  t.assignee = agentId;
  if (agentId) log(o, `Giao “${t.title}” cho ${agentDef(agentId)?.short}`, 'human');
  return true;
}
export function setPriority(o: Office, taskId: string, p: Task['priority']) {
  const t = o.tasks.find(x => x.id === taskId);
  if (t) t.priority = p;
}

const CALLERS = [
  { c: 'Minh Phát', p: 'DO 0,05S', l: 8000 }, { c: 'Hòa Bình Đông', p: 'RON 95', l: 12000 }, { c: 'Thép Việt Long', p: 'DO 0,05S', l: 20000 },
  { c: 'Phú Lợi', p: 'E5 RON 92', l: 6000 }, { c: 'Sao Nam', p: 'DO 0,05S', l: 15000 }, { c: 'Vận tải Đông Á', p: 'DO 0,05S', l: 9000 },
];
export function customerCall(o: Office) {
  const c = CALLERS[Math.floor(Math.random() * CALLERS.length)];
  const amount = c.l * (19_000 + Math.round(Math.random() * 2000));
  const t = addTask(o, {
    kind: 'quote', title: `Báo giá ${c.l.toLocaleString('vi-VN')} L ${c.p} – ${c.c}`, customer: c.c, amount, liters: c.l,
    ref: `BG-2611-${String(40 + o.seq).padStart(5, '0')}`, flow: newFlow(o), needsGD: amount > 300_000_000, detail: `${c.p} · ${c.l.toLocaleString('vi-VN')} L`,
  });
  log(o, `📞 ${c.c} gọi đặt ${c.l.toLocaleString('vi-VN')} L ${c.p}`, 'info');
  return t;
}

// ---------- Vòng mô phỏng ----------
const WALK = 4.2;   // ô / giây
export function tick(o: Office, dt: number) {
  o.time += dt;
  // Tự phân việc chưa có người nhận
  if (o.auto) {
    for (const t of o.tasks) {
      if (t.status !== 'todo' || t.assignee) continue;
      const a = pickAgent(o, t);
      if (a) { t.assignee = a.id; }
    }
  }
  for (const def of AGENTS) {
    const a = o.agents[def.id];
    if (a.bubble && a.bubble.until < o.time) a.bubble = undefined;
    switch (a.mode) {
      case 'walk': case 'courier': {
        move(a, dt);
        if (!a.path.length) arrive(o, a, def);
        break;
      }
      case 'work': {
        const t = o.tasks.find(x => x.id === a.taskId);
        if (!t || t.status !== 'doing') { a.mode = 'idle'; a.taskId = undefined; break; }
        if (t.real) break;   // runner Claude Code điều khiển tiến độ
        const len = KINDS[t.kind].work * (t.rework ? 0.6 : 1);
        t.progress = Math.min(1, t.progress + (dt * speedOf(o, def.id)) / len);
        if (t.progress >= 1) {
          finishWork(o, t, def.id);
          a.mode = 'idle'; a.taskId = undefined; a.lastTaskId = t.id; a.idle = 0;
          a.bubble = { text: '🙋 Chờ duyệt', until: o.time + 4 };
          log(o, `${def.short} xong “${t.title}” → chờ bạn duyệt`, 'ok', def.id);
        }
        break;
      }
      case 'coffee': {
        a.stay -= dt;
        if (myNext(o, def.id) || a.errands.length || a.stay <= 0) goSeat(a, def);
        break;
      }
      case 'idle': {
        if (a.errands.length) {
          const target = agentDef(a.errands[0])!;
          a.path = findPath([Math.round(a.x), Math.round(a.y)], handoffTile(target));
          a.mode = 'courier'; a.goal = 'courier'; a.carry = true;
          if (!a.path.length) arrive(o, a, def);
          break;
        }
        const t = myNext(o, def.id);
        if (t) {
          t.status = 'doing'; a.taskId = t.id; a.lastTaskId = t.id; a.idle = 0;
          t.real = !!o.live; t.runId = undefined; t.live = undefined; t.runError = undefined;
          a.bubble = { text: KINDS[t.kind].icon, until: o.time + 2.5 };
          if (atSeat(a, def)) a.mode = 'work';
          else goSeat(a, def);
          break;
        }
        a.idle += dt;
        if (a.idle > a.idleLimit) {
          a.idle = 0; a.idleLimit = 10 + Math.random() * 16;
          if (Math.random() < 0.55) {
            const spot = COFFEE_SPOTS[Math.floor(Math.random() * COFFEE_SPOTS.length)];
            a.path = findPath([Math.round(a.x), Math.round(a.y)], spot);
            if (a.path.length) { a.mode = 'walk'; a.goal = 'coffee'; }
          } else if (!atSeat(a, def)) goSeat(a, def);
        }
        break;
      }
    }
  }
}

function myNext(o: Office, id: string) {
  return o.tasks
    .filter(t => t.assignee === id && t.status === 'todo')
    .sort((x, y) => (x.priority === y.priority ? x.no - y.no : x.priority === 'gấp' ? -1 : 1))[0];
}
const atSeat = (a: AgentRt, d: AgentDef) => Math.round(a.x) === d.seat[0] && Math.round(a.y) === d.seat[1] && !a.path.length;
function goSeat(a: AgentRt, d: AgentDef) {
  a.path = findPath([Math.round(a.x), Math.round(a.y)], d.seat);
  a.mode = 'walk'; a.goal = 'seat';
  if (!a.path.length) { a.x = d.seat[0]; a.y = d.seat[1]; }
}
function move(a: AgentRt, dt: number) {
  let budget = WALK * dt;
  while (budget > 0 && a.path.length) {
    const [tx, ty] = a.path[0];
    const dx = tx - a.x, dy = ty - a.y, dist = Math.hypot(dx, dy);
    if (dx !== 0) a.face = dx > 0 ? 1 : -1;
    if (dist <= budget) { a.x = tx; a.y = ty; a.path.shift(); budget -= dist; }
    else { a.x += (dx / dist) * budget; a.y += (dy / dist) * budget; budget = 0; }
  }
  a.step += dt;
}
function arrive(o: Office, a: AgentRt, d: AgentDef) {
  if (a.goal === 'courier') {
    const to = a.errands.shift();
    a.carry = false;
    a.bubble = { text: '📄 Hồ sơ đây!', until: o.time + 2.5 };
    if (to) { const b = o.agents[to]; b.bubble = { text: '👍', until: o.time + 2.5 }; }
    if (a.errands.length) { a.mode = 'idle'; return; }
    goSeat(a, d);
    return;
  }
  if (a.goal === 'coffee') { a.mode = 'coffee'; a.stay = 4 + Math.random() * 4; a.bubble = { text: '☕', until: o.time + a.stay }; return; }
  // về chỗ ngồi
  const t = a.taskId ? o.tasks.find(x => x.id === a.taskId) : undefined;
  a.mode = t && t.status === 'doing' ? 'work' : 'idle';
  a.goal = undefined;
}

// ---------- Lưu trạng thái ----------
const KEY = 'vibeerp-office-v1';
export function saveOffice(o: Office) {
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* bỏ qua */ }
}
export function loadOffice(): Office {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const o = JSON.parse(raw) as Office;
      if (o.v === 1) {
        // Agent quay về chỗ ngồi, việc đang dở trở lại hàng chờ của người đó
        for (const def of AGENTS) {
          const keep = o.agents[def.id]?.stats;
          o.agents[def.id] = newAgentRt(def);
          if (keep) o.agents[def.id].stats = keep;
          o.config[def.id] ??= defaultConfig(def.dept);
          const c = o.config[def.id];   // cấu hình lưu từ bản trước
          if (!['dontAsk', 'acceptEdits', 'plan'].includes(c.permission)) c.permission = 'dontAsk';
          c.budgetUsd ??= 0.5;
        }
        for (const t of o.tasks) {
          if (t.status !== 'doing') continue;
          const a = t.assignee ? o.agents[t.assignee] : undefined;
          if (t.runId && a) { a.taskId = t.id; a.mode = 'work'; }   // phiên Claude Code vẫn chạy ở runner → nối lại
          else { t.status = 'todo'; t.real = false; }
        }
        return o;
      }
    }
  } catch { /* tạo mới */ }
  return seedOffice();
}
export function resetOffice() { try { localStorage.removeItem(KEY); } catch { /* bỏ qua */ } return seedOffice(); }

export const totals = (o: Office) => o.tasks.reduce((a, t) => ({ tokens: a.tokens + t.tokens, cost: a.cost + t.cost }), { tokens: 0, cost: 0 });
