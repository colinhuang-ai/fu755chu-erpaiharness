import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { SIM_START, fmtTime, vndShort } from '@shared';
import {
  AGENTS, DEPT_LABEL, EFFORTS, H, KINDS, MODELS, PERM_LABEL, ROOMS, T, W, agentDef, modelInfo, roomById, toolsOf,
  type AgentDef, type Kind, type ModelId, type PermMode, type Effort,
} from './data';
import {
  GRID, WALL, approve, assign, customerCall, eligible, addTask, loadOffice, log, resetOffice, returnTask, saveOffice, setPriority, tick, totals,
  type AgentConfig, type Office, type Task, type TaskStatus,
} from './engine';
import { cliOf, transcript } from './script';
import { Avatar, DecorItem, Desk, FloorDefs, RoomFloor, Sprite } from './sprites';
import { DECOR } from './data';
import { stopRun, useProposals, useRunnerBridge, useRunnerHealth, type RunnerHealth } from './runner';
import { TaskList, ktok, usd, type ListFilter } from './tasks';

// ---------- Màn hình & bộ lọc trên URL (#/tasks?status=review…) ----------
type View = 'office' | 'tasks';
const DEFAULT_FILTER: ListFilter = { status: 'all', dept: '', agent: '', q: '', mode: 'all' };
function readHash(): { view: View; filter: ListFilter } {
  const [p, q = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const sp = new URLSearchParams(q);
  return {
    view: p === 'tasks' ? 'tasks' : 'office',
    filter: {
      status: (sp.get('status') as ListFilter['status']) ?? 'all', dept: (sp.get('dept') as ListFilter['dept']) ?? '',
      agent: sp.get('agent') ?? '', q: sp.get('q') ?? '', mode: (sp.get('mode') as ListFilter['mode']) ?? 'all',
    },
  };
}
function writeHash(view: View, f: ListFilter) {
  const sp = new URLSearchParams();
  if (view === 'tasks') (Object.keys(f) as (keyof ListFilter)[]).forEach(k => { if (f[k] !== DEFAULT_FILTER[k]) sp.set(k, String(f[k])); });
  const h = `#/${view === 'tasks' ? 'tasks' : ''}${sp.size ? `?${sp}` : ''}`;
  if (location.hash !== h) history.replaceState(null, '', h);
}

// ---------- Kho trạng thái ----------
function useOffice() {
  const ref = useRef<Office>(null as unknown as Office);
  if (!ref.current) ref.current = loadOffice();
  const [, setN] = useState(0);
  const bump = useCallback(() => setN(n => n + 1), []);
  useEffect(() => {
    const id = setInterval(() => {
      const o = ref.current;
      if (o.speed > 0) { tick(o, 0.1 * o.speed); bump(); }
    }, 100);
    const save = setInterval(() => saveOffice(ref.current), 2000);
    const onHide = () => saveOffice(ref.current);
    window.addEventListener('beforeunload', onHide);
    return () => { clearInterval(id); clearInterval(save); window.removeEventListener('beforeunload', onHide); };
  }, [bump]);
  const act = useCallback((fn: (o: Office) => void) => { fn(ref.current); bump(); saveOffice(ref.current); }, [bump]);
  const replace = useCallback((o: Office) => { ref.current = o; bump(); saveOffice(o); }, [bump]);
  return { o: ref.current, act, replace };
}

/** 1 giây mô phỏng = 1 phút giờ văn phòng, bắt đầu 09:20 26/11 */
const clock = (o: Office) => fmtTime(new Date(SIM_START + o.time * 60_000).toISOString());

export default function App() {
  const { o, act, replace } = useOffice();
  const health = useRunnerHealth();
  useRunnerBridge(o, act, health.online);
  const [nav, setNav] = useState(readHash);
  const go = (view: View, filter = nav.filter) => { setNav({ view, filter }); writeHash(view, filter); };
  useEffect(() => {
    const h = () => setNav(readHash());
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  const [sel, setSel] = useState<string>('u-an');
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [cfgFor, setCfgFor] = useState<string | null>(null);
  const [newTask, setNewTask] = useState(false);
  const [dragTask, setDragTask] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const say = (s: string) => { setToast(s); window.setTimeout(() => setToast(t => (t === s ? null : t)), 2600); };
  const tot = totals(o);
  const review = o.tasks.filter(t => t.status === 'review').sort((a, b) => (a.reviewAt ?? 0) - (b.reviewAt ?? 0));

  const dropOn = (agentId: string) => {
    if (!dragTask) return;
    const t = o.tasks.find(x => x.id === dragTask);
    act(x => {
      if (!assign(x, dragTask, agentId)) say(t?.status !== 'todo' ? 'Chỉ giao lại được việc đang ở hàng chờ' : `${agentDef(agentId)?.short} không làm được loại việc này`);
    });
    setDragTask(null);
  };

  return (
    <div className="app">
      <button className="skip" onClick={() => document.getElementById(nav.view === 'tasks' ? 'flt-q' : 'inbox')?.focus()}>Tới nội dung chính</button>
      <header className="top">
        <div className="brand"><span className="logo" aria-hidden="true">▣</span><div><b>VibeERP Office</b><small>Agent Claude Code · bán buôn xăng dầu</small></div></div>
        <nav className="views" aria-label="Màn hình">
          <a href="#/" className={nav.view === 'office' ? 'on' : ''} aria-current={nav.view === 'office' ? 'page' : undefined} onClick={e => { e.preventDefault(); go('office'); }}>🏢 Văn phòng</a>
          <a href="#/tasks" className={nav.view === 'tasks' ? 'on' : ''} aria-current={nav.view === 'tasks' ? 'page' : undefined} onClick={e => { e.preventDefault(); go('tasks'); }}>
            📋 Danh sách việc {review.length > 0 && <span className="count">{review.length}</span>}
          </a>
        </nav>
        <LiveSwitch o={o} act={act} health={health} say={say} />
        <div className="clock" aria-label="Giờ mô phỏng"><span aria-hidden="true">🕘</span> T5 26/11 <b>{clock(o)}</b></div>
        <div className="seg" role="group" aria-label="Tốc độ mô phỏng">
          {([0, 1, 2, 4] as const).map(s => (
            <button key={s} className={o.speed === s ? 'on' : ''} aria-pressed={o.speed === s} onClick={() => act(x => { x.speed = s; })}>{s === 0 ? '⏸' : `${s}×`}</button>
          ))}
        </div>
        <label className="switch"><input type="checkbox" checked={o.auto} onChange={e => act(x => { x.auto = e.target.checked; })} /><span>Tự nhận việc</span></label>
        <div className="spend" title="Token và chi phí ước tính của các phiên Claude Code">
          <span>{ktok(tot.tokens)} token</span><b>{usd(tot.cost)}</b>
        </div>
        <div className="grow" />
        <button className="btn" onClick={() => act(x => { customerCall(x); })}>📞 Khách gọi đặt hàng</button>
        <button className="btn primary" onClick={() => setNewTask(true)}>＋ Giao việc</button>
        <button className="btn ghost" aria-label="Làm mới văn phòng" title="Làm mới dữ liệu" onClick={() => { if (confirm('Làm mới văn phòng: xóa việc, cấu hình model và nhật ký hiện tại?')) replace(resetOffice()); }}>↺</button>
      </header>

      {nav.view === 'tasks' ? (
        <main className="page-tasks">
          <TaskList o={o} act={act} live={!!o.live} filter={nav.filter} setFilter={f => go('tasks', f)} onOpen={setOpenTask} say={say} />
        </main>
      ) : (
      <main className="layout">
        <section className="panel floor" aria-label="Sơ đồ văn phòng">
          <div className="panel-h">
            <h2>Sơ đồ văn phòng</h2>
            <span className="hint">Kéo thẻ việc thả vào một agent để giao · bấm agent để xem phiên làm việc</span>
          </div>
          <OfficeMap o={o} sel={sel} onSelect={setSel} dragging={!!dragTask} onDropAgent={dropOn} />
        </section>

        <aside className="side">
          <Inbox o={o} tasks={review} act={act} onOpen={setOpenTask} onAgent={setSel} />
          <AgentPanel o={o} id={sel} onSelect={setSel} onConfig={setCfgFor} onOpen={setOpenTask} />
        </aside>

        <section className="panel board" aria-label="Bảng việc">
          <div className="panel-h"><h2>Bảng việc</h2><span className="hint">{o.tasks.filter(t => t.status !== 'done').length} việc đang mở</span></div>
          <Board o={o} onOpen={setOpenTask} onDrag={setDragTask} />
        </section>

        <section className="panel feed" aria-label="Nhật ký">
          <div className="panel-h"><h2>Nhật ký</h2></div>
          <ol className="feed-list" aria-live="polite">
            {o.feed.slice(0, 40).map((f, i) => (
              <li key={`${f.t}-${i}`} className={f.kind}>
                <time>{fmtTime(new Date(SIM_START + f.t * 60_000).toISOString())}</time>
                {f.who && <Avatar look={agentDef(f.who)!.look} size={18} />}
                <span>{f.text}</span>
              </li>
            ))}
          </ol>
        </section>
      </main>
      )}

      {openTask && <TaskModal o={o} id={openTask} act={act} onClose={() => setOpenTask(null)} onAgent={id => { setSel(id); setOpenTask(null); go('office'); }} />}
      {cfgFor && <ConfigModal o={o} id={cfgFor} act={act} onClose={() => setCfgFor(null)} say={say} />}
      {newTask && <NewTaskModal act={act} onClose={() => setNewTask(false)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

// ---------- Công tắc chạy thật ----------
function LiveSwitch({ o, act, health, say }: { o: Office; act(fn: (o: Office) => void): void; health: RunnerHealth; say(s: string): void }) {
  const status = health.online ? `Runner sẵn sàng · ${health.claude ?? 'claude'} · ${health.running ?? 0}/${health.parallel ?? 3} phiên` : 'Runner chưa chạy – mở terminal: cd prototype/office && npm run runner';
  return (
    <div className={`live${o.live ? ' on' : ''}`} title={status}>
      <label className="switch">
        <input type="checkbox" checked={!!o.live} onChange={e => {
          const on = e.target.checked;
          act(x => { x.live = on; log(x, on ? 'Bật chạy thật: việc mới sẽ do Claude Code xử lý' : 'Tắt chạy thật: quay lại mô phỏng', 'human'); });
          if (on && !health.online) say('Runner chưa chạy: cd prototype/office && npm run runner');
        }} />
        <span>⚡ Claude Code thật</span>
      </label>
      <span className={`rdot${health.online ? ' ok' : ''}`} aria-label={status} role="img" />
    </div>
  );
}

// ---------- Sơ đồ ----------
function OfficeMap({ o, sel, onSelect, dragging, onDropAgent }: { o: Office; sel: string; onSelect(id: string): void; dragging: boolean; onDropAgent(id: string): void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const walls = useMemo(() => {
    const out: [number, number][] = [];
    GRID.forEach((row, y) => row.forEach((v, x) => { if (v === WALL) out.push([x, y]); }));
    return out;
  }, []);
  const nearest = (e: DragEvent) => {
    const svg = svgRef.current!;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W * T, py = ((e.clientY - r.top) / r.height) * H * T;
    let best: string | null = null, bd = 2.2 * T;
    for (const a of AGENTS) {
      const rt = o.agents[a.id];
      const d = Math.hypot(rt.x * T + 8 - px, rt.y * T + 6 - py);
      if (d < bd) { bd = d; best = a.id; }
    }
    return best;
  };
  const sorted = [...AGENTS].sort((a, b) => o.agents[a.id].y - o.agents[b.id].y);

  return (
    <div className={`map${dragging ? ' dragging' : ''}`}>
      <svg
        ref={svgRef} viewBox={`0 0 ${W * T} ${H * T}`} shapeRendering="crispEdges" role="img" aria-label="Văn phòng với các phòng ban và agent"
        onDragOver={e => { e.preventDefault(); setHover(nearest(e)); }}
        onDragLeave={() => setHover(null)}
        onDrop={e => { e.preventDefault(); const id = nearest(e); setHover(null); if (id) onDropAgent(id); }}
      >
        <FloorDefs />
        <rect x={T} y={11 * T} width={(W - 2) * T} height={5 * T} fill="url(#fl-hall)" />
        {ROOMS.map(r => <RoomFloor key={r.id} r={r} />)}
        {walls.map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <rect x={x * T} y={y * T} width={T} height={T} fill="#433a5c" />
            <rect x={x * T} y={y * T} width={T} height="5" fill="#6a5c8c" />
          </g>
        ))}
        {ROOMS.flatMap(r => r.doors.map(([x, y]) => <rect key={`d${x}-${y}`} x={x * T + 1} y={y * T + 5} width={T - 2} height="6" fill="#b5838d" opacity=".55" />))}
        {DECOR.map((d, i) => <DecorItem key={i} d={d} />)}
        {ROOMS.map(r => {
          const cx = ((r.x0 + r.x1 + 1) / 2) * T;
          const w = r.name.length * 4.2 + 14;
          return (
            <g key={`p${r.id}`} transform={`translate(${cx - w / 2} ${r.y0 * T + 3})`}>
              <rect width={w} height="10" fill="#fff3c4" /><rect y="9" width={w} height="1" fill="#c9a227" />
              <text x={w / 2} y="7.5" fontSize="7" textAnchor="middle" fill="#3d2c00" fontFamily="Tiny5">{r.name}</text>
            </g>
          );
        })}
        {/* nhân vật */}
        {sorted.map(a => <AgentSprite key={a.id} a={a} o={o} selected={sel === a.id} hover={hover === a.id} onSelect={onSelect} />)}
        {/* bàn vẽ sau để che nửa dưới người ngồi */}
        {AGENTS.filter(a => !a.deskless).map(a => <Desk key={`desk${a.id}`} x={a.seat[0]} y={a.seat[1]} on={o.agents[a.id].mode === 'work'} />)}
        {/* bong bóng & tên luôn nằm trên cùng */}
        {sorted.map(a => <AgentOverlay key={`o${a.id}`} a={a} o={o} selected={sel === a.id} />)}
      </svg>
    </div>
  );
}

/** Nhân vật cao hơn ô sàn cho dễ nhìn, neo ở chân */
const SCALE = 1.5;

function AgentSprite({ a, o, selected, hover, onSelect }: { a: AgentDef; o: Office; selected: boolean; hover: boolean; onSelect(id: string): void }) {
  const rt = o.agents[a.id];
  const walking = rt.mode === 'walk' || rt.mode === 'courier';
  const frame: 0 | 1 | 2 = walking ? (Math.floor(rt.step * 7) % 2 ? 1 : 2) : 0;
  const t = rt.taskId ? o.tasks.find(x => x.id === rt.taskId) : undefined;
  return (
    <g
      className={`agent${rt.mode === 'work' ? ' working' : ''}`} style={{ transform: `translate(${rt.x * T + 8 - 6 * SCALE}px, ${rt.y * T + 16 - 16 * SCALE}px) scale(${SCALE})` }}
      role="button" tabIndex={0} aria-label={`${a.name}, ${a.title}${t ? `, đang làm ${t.title}` : ''}`}
      onClick={() => onSelect(a.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(a.id); } }}
    >
      <rect x="1" y="14" width="10" height="2" fill="#000" opacity=".22" />
      {(selected || hover) && <rect x="-1" y="13" width="14" height="4" fill={hover ? '#06d6a0' : '#ffd166'} opacity=".9" />}
      <g className="body"><Sprite look={a.look} frame={frame} flip={rt.face < 0} /></g>
      {rt.carry && <g transform="translate(8 7)"><rect width="6" height="7" fill="#fff" /><rect x="1" y="2" width="4" height="1" fill="#adb5bd" /><rect x="1" y="4" width="3" height="1" fill="#adb5bd" /></g>}
      <rect x="-2" y="-2" width="16" height="19" fill="transparent" />
    </g>
  );
}

function AgentOverlay({ a, o, selected }: { a: AgentDef; o: Office; selected: boolean }) {
  const rt = o.agents[a.id];
  const t = rt.taskId ? o.tasks.find(x => x.id === rt.taskId) : undefined;
  const m = modelInfo(o.config[a.id].model);
  const x = rt.x * T + 8, y = rt.y * T + 16 - 16 * SCALE;   // y = đỉnh đầu
  const nameW = a.short.length * 4 + 6;
  return (
    <g style={{ transform: `translate(${x}px, ${y}px)` }} className="overlay" pointerEvents="none">
      <g transform={`translate(${-nameW / 2} -7)`}>
        <rect width={nameW} height="6" fill={selected ? '#ffd166' : '#1c1b29'} opacity=".85" />
        <rect width="2" height="6" fill={m.color} />
        <text x={nameW / 2 + 1} y="5" fontSize="5" textAnchor="middle" fill={selected ? '#1c1b29' : '#fff'} fontFamily="Tiny5">{a.short}</text>
      </g>
      {rt.mode === 'work' && t ? (
        <g transform="translate(-9 -14)">
          <rect width="18" height="5" fill="#1c1b29" /><rect x="1" y="1" width={16 * t.progress} height="3" fill="#06d6a0" />
        </g>
      ) : rt.bubble ? (
        <g transform="translate(0 -17)">
          <rect x={-(rt.bubble.text.length * 2.6 + 6) / 2} y="-6" width={rt.bubble.text.length * 2.6 + 6} height="9" fill="#fff" stroke="#1c1b29" strokeWidth=".8" />
          <rect x="-1" y="3" width="2" height="2" fill="#fff" />
          <text y="1" fontSize="5.5" textAnchor="middle" fill="#1c1b29" fontFamily="Tiny5">{rt.bubble.text}</text>
        </g>
      ) : null}
    </g>
  );
}

// ---------- Hộp duyệt của người ----------
const QUICK_REASONS = ['Sai giá / chiết khấu', 'Thiếu điều kiện thanh toán', 'Kiểm tra lại số lượng', 'Chưa đủ hồ sơ'];

function Inbox({ o, tasks, act, onOpen, onAgent }: { o: Office; tasks: Task[]; act(fn: (o: Office) => void): void; onOpen(id: string): void; onAgent(id: string): void }) {
  return (
    <section className="panel inbox" id="inbox" aria-label="Chờ bạn duyệt">
      <div className="panel-h">
        <h2>🙋 Chờ bạn duyệt <span className="count">{tasks.length}</span></h2>
        <span className="hint">Agent chỉ đề xuất – bạn duyệt cuối</span>
      </div>
      <div className="inbox-list">
        {tasks.length === 0 && <div className="empty">Không có việc chờ duyệt. Các agent đang làm, uống chút cà phê ☕</div>}
        {tasks.map(t => <ReviewCard key={t.id} o={o} t={t} act={act} onOpen={onOpen} onAgent={onAgent} />)}
      </div>
    </section>
  );
}

function ReviewCard({ o, t, act, onOpen, onAgent }: { o: Office; t: Task; act(fn: (o: Office) => void): void; onOpen(id: string): void; onAgent(id: string): void }) {
  const [ret, setRet] = useState(false);
  const [note, setNote] = useState('');
  const a = agentDef(t.assignee);
  const m = t.model ? modelInfo(t.model) : undefined;
  const last = a ? transcript(t, o.config[a.id]).lines.filter(l => l.k === 'say').pop() : undefined;
  return (
    <article className="rcard">
      <div className="rcard-h">
        <span className="kicon" aria-hidden="true">{KINDS[t.kind].icon}</span>
        <div className="grow">
          <button className="link title" onClick={() => onOpen(t.id)}>{t.title}</button>
          <div className="meta">{[t.ref, t.amount ? vndShort(t.amount) : null, t.rework ? `làm lại lần ${t.rework}` : null].filter(Boolean).join(' · ')}</div>
        </div>
        {t.real && <span className="tag cc" title="Chạy bằng Claude Code thật">CC</span>}
        {t.priority === 'gấp' && <span className="tag hot">gấp</span>}
      </div>
      {a && (
        <button className="who" onClick={() => onAgent(a.id)}>
          <Avatar look={a.look} size={22} /><span>{a.short} · {a.title}</span>
          {m && <span className="chip" style={{ '--c': m.color } as React.CSSProperties}>{m.name}</span>}
        </button>
      )}
      {t.runError ? <p className="say err">⚠ {t.runError}</p> : last && <p className="say">“{last.s.length > 220 ? last.s.slice(0, 220) + '…' : last.s}”</p>}
      {t.real && t.runId && <ProposalList runId={t.runId} compact />}
      {ret ? (
        <div className="ret">
          <div className="chips">{QUICK_REASONS.map(r => <button key={r} className={`chipbtn${note === r ? ' on' : ''}`} onClick={() => setNote(r)}>{r}</button>)}</div>
          <label className="sr" htmlFor={`fb-${t.id}`}>Góp ý cho agent</label>
          <textarea id={`fb-${t.id}`} value={note} onChange={e => setNote(e.target.value)} placeholder="Góp ý để agent làm lại…" rows={2} />
          <div className="row">
            <button className="btn ghost sm" onClick={() => setRet(false)}>Hủy</button>
            <button className="btn danger sm" disabled={!note.trim()} onClick={() => act(o => returnTask(o, t.id, note.trim()))}>↩ Gửi lại cho {a?.short}</button>
          </div>
        </div>
      ) : (
        <div className="row">
          <button className="btn ghost sm" onClick={() => setRet(true)}>↩ Trả lại</button>
          <button className="btn ghost sm" onClick={() => onOpen(t.id)}>Xem phiên</button>
          <div className="grow" />
          <button className="btn ok sm" disabled={!!t.runError} title={t.runError ? 'Phiên lỗi – trả lại để agent chạy lại' : undefined} onClick={() => act(o => approve(o, t.id))}>✓ Duyệt</button>
        </div>
      )}
    </article>
  );
}

// ---------- Agent ----------
const MODE_LABEL: Record<string, string> = { idle: 'Rảnh', walk: 'Đang đi', work: 'Đang làm', coffee: 'Uống cà phê', courier: 'Mang hồ sơ' };

function AgentPanel({ o, id, onSelect, onConfig, onOpen }: { o: Office; id: string; onSelect(id: string): void; onConfig(id: string): void; onOpen(id: string): void }) {
  const a = agentDef(id)!;
  const rt = o.agents[id];
  const cfg = o.config[id];
  const m = modelInfo(cfg.model);
  const cur = o.tasks.find(t => t.id === (rt.taskId ?? rt.lastTaskId))
    ?? o.tasks.filter(t => t.assignee === id && t.status !== 'todo').sort((a, b) => (b.reviewAt ?? 0) - (a.reviewAt ?? 0))[0];
  const queue = o.tasks.filter(t => t.assignee === id && t.status === 'todo');
  return (
    <section className="panel agentp" aria-label="Agent">
      <div className="roster" role="listbox" aria-label="Chọn agent">
        {AGENTS.map(x => {
          const r = o.agents[x.id];
          return (
            <button key={x.id} role="option" aria-selected={x.id === id} className={`ros${x.id === id ? ' on' : ''}`} onClick={() => onSelect(x.id)} title={`${x.name} · ${x.title}`}>
              <Avatar look={x.look} size={26} /><i className={`dot ${r.mode}`} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <div className="agent-h">
        <Avatar look={a.look} size={52} />
        <div className="grow">
          <h2>{a.name}</h2>
          <div className="meta">{a.title} · {roomById(a.room).name}</div>
          <div className="meta"><i className={`dot ${rt.mode}`} aria-hidden="true" /> {MODE_LABEL[rt.mode]}{queue.length ? ` · ${queue.length} việc chờ` : ''}</div>
        </div>
        <button className="model" onClick={() => onConfig(id)} style={{ '--c': m.color } as React.CSSProperties} aria-label={`Cấu hình model cho ${a.short}, đang dùng ${m.name}`}>
          <span>{m.name}</span><small>effort {cfg.effort} ⚙</small>
        </button>
      </div>
      <div className="stats">
        <div><b>{rt.stats.done}</b><span>đã duyệt</span></div>
        <div><b>{rt.stats.returned}</b><span>bị trả lại</span></div>
        <div><b>{ktok(rt.stats.tokens)}</b><span>token</span></div>
        <div><b>{usd(rt.stats.cost)}</b><span>chi phí</span></div>
      </div>
      {cur ? <Terminal o={o} t={cur} live={rt.taskId === cur.id} onOpen={onOpen} /> : <div className="term empty-term"><span className="dim">$ claude</span><br />Chưa có phiên nào. Kéo một việc thả vào {a.short} để bắt đầu.</div>}
      {queue.length > 0 && (
        <div className="queue">
          <h3>Hàng chờ của {a.short}</h3>
          {queue.map(t => <button key={t.id} className="qitem" onClick={() => onOpen(t.id)}><span aria-hidden="true">{KINDS[t.kind].icon}</span><span className="grow">{t.title}</span>{t.priority === 'gấp' && <span className="tag hot">gấp</span>}</button>)}
        </div>
      )}
    </section>
  );
}

function Terminal({ o, t, live, onOpen }: { o: Office; t: Task; live?: boolean; onOpen?(id: string): void }) {
  const cfg = o.config[t.assignee ?? ''] ?? o.config[AGENTS[0].id];
  const { lines, shown } = transcript(t, cfg);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }); }, [shown]);
  return (
    <div className="term" aria-label="Phiên Claude Code">
      <div className="term-h">
        <span className="dots" aria-hidden="true"><i /><i /><i /></span>
        <span>claude-code · {t.id}</span>
        {onOpen && <button className="link" onClick={() => onOpen(t.id)}>mở việc</button>}
      </div>
      <div className="term-b">
        {lines.slice(0, shown).map((l, i) => <TermLine key={i} k={l.k} s={l.s} />)}
        {live && t.status === 'doing' && <div className="ln spin">✻ Đang xử lý… <span className="dim">({Math.round(t.progress * 100)}%)</span></div>}
        <div ref={endRef} />
      </div>
    </div>
  );
}
function TermLine({ k, s }: { k: string; s: string }) {
  const pre: Record<string, ReactNode> = { prompt: <b className="dim">&gt; </b>, tool: <b className="g">⏺ </b>, out: <span className="dim">  ⎿  </span>, say: <b>⏺ </b>, ask: <b className="y">◆ </b>, fb: <b className="r">✎ </b>, sys: <span className="dim">╭ </span>, err: <b className="r">  ⎿  ✗ </b> };
  return <div className={`ln ${k}`}>{pre[k]}{s}</div>;
}

/** Đề xuất (thao tác ghi) agent gửi qua MCP – chưa có hiệu lực cho tới khi bạn duyệt */
function ProposalList({ runId, compact }: { runId: string; compact?: boolean }) {
  const rows = useProposals(runId);
  if (!rows) return null;
  if (!rows.length) return compact ? null : <div className="props empty sm">Agent không gửi đề xuất ghi nào trong phiên này.</div>;
  return (
    <div className="props">
      <div className="props-h">📎 {rows.length} đề xuất chờ bạn duyệt</div>
      {rows.slice(0, compact ? 2 : 20).map(p => (
        <div key={p.id} className="prop"><code>{p.tool}</code>{p.doc ? <span className="dim"> · {p.doc}</span> : null}<div>{p.summary}</div></div>
      ))}
      {compact && rows.length > 2 && <div className="dim small">+{rows.length - 2} đề xuất khác</div>}
    </div>
  );
}

// ---------- Bảng việc ----------
const COLS: { key: TaskStatus; label: string }[] = [
  { key: 'todo', label: 'Hàng chờ' }, { key: 'doing', label: 'Agent đang làm' }, { key: 'review', label: 'Chờ bạn duyệt' }, { key: 'done', label: 'Đã duyệt' },
];
function Board({ o, onOpen, onDrag }: { o: Office; onOpen(id: string): void; onDrag(id: string | null): void }) {
  return (
    <div className="cols">
      {COLS.map(c => {
        let list = o.tasks.filter(t => t.status === c.key);
        list = c.key === 'done' ? list.sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, 10) : list.sort((a, b) => (a.priority === b.priority ? a.no - b.no : a.priority === 'gấp' ? -1 : 1));
        return (
          <div key={c.key} className={`col ${c.key}`}>
            <h3>{c.label} <span className="count">{o.tasks.filter(t => t.status === c.key).length}</span></h3>
            <div className="col-b">
              {list.map(t => {
                const a = agentDef(t.assignee);
                return (
                  <button
                    key={t.id} className="tcard" draggable={t.status === 'todo'} onClick={() => onOpen(t.id)}
                    onDragStart={e => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; onDrag(t.id); }}
                    onDragEnd={() => onDrag(null)}
                  >
                    <span className="trow"><span aria-hidden="true">{KINDS[t.kind].icon}</span><span className="ttl">{t.title}</span>{t.priority === 'gấp' && <span className="tag hot">gấp</span>}</span>
                    <span className="trow meta">
                      {a ? <><Avatar look={a.look} size={16} /><span>{a.short}</span></> : <span className="dim">Chưa giao</span>}
                      <span className="grow" />{t.flow && <span className="dim">{t.flow}</span>}
                    </span>
                    {t.status === 'doing' && <span className="bar"><i style={{ width: `${t.progress * 100}%` }} /></span>}
                  </button>
                );
              })}
              {list.length === 0 && <div className="empty sm">Trống</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- Hộp thoại ----------
function Modal({ title, onClose, children, wide }: { title: ReactNode; onClose(): void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="mdl-title">
        <div className="modal-h"><h2 id="mdl-title">{title}</h2><button className="btn ghost sm" aria-label="Đóng" onClick={onClose}>✕</button></div>
        <div className="modal-b">{children}</div>
      </div>
    </div>
  );
}

function TaskModal({ o, id, act, onClose, onAgent }: { o: Office; id: string; act(fn: (o: Office) => void): void; onClose(): void; onAgent(id: string): void }) {
  const t = o.tasks.find(x => x.id === id);
  const [note, setNote] = useState('');
  if (!t) return null;
  const a = agentDef(t.assignee);
  return (
    <Modal title={<><span aria-hidden="true">{KINDS[t.kind].icon}</span> {t.title}</>} onClose={onClose} wide>
      <div className="tm">
        <div className="tm-side">
          <dl className="kv">
            <dt>Loại</dt><dd>{KINDS[t.kind].label}</dd>
            <dt>Chứng từ</dt><dd>{t.ref ?? '—'}</dd>
            <dt>Khách</dt><dd>{t.customer ?? '—'}</dd>
            {t.amount ? <><dt>Giá trị</dt><dd>{vndShort(t.amount)}</dd></> : null}
            {t.detail ? <><dt>Ghi chú</dt><dd>{t.detail}</dd></> : null}
            <dt>Chuỗi</dt><dd>{t.flow ?? '—'}</dd>
            <dt>Trạng thái</dt><dd>{COLS.find(c => c.key === t.status)?.label}</dd>
            <dt>Token</dt><dd>{ktok(t.tokens)} · {usd(t.cost)}</dd>
          </dl>
          <label className="field">
            <span>Giao cho</span>
            <select value={t.assignee ?? ''} disabled={t.status !== 'todo'} onChange={e => act(o => { assign(o, t.id, e.target.value || undefined); })}>
              <option value="">Tự động theo bộ phận</option>
              {eligible(t).map(x => <option key={x.id} value={x.id}>{x.short} · {x.title} ({modelInfo(o.config[x.id].model).name})</option>)}
            </select>
          </label>
          <label className="switch"><input type="checkbox" checked={t.priority === 'gấp'} onChange={e => act(o => setPriority(o, t.id, e.target.checked ? 'gấp' : 'thường'))} /><span>Việc gấp</span></label>
          {a && <button className="btn ghost sm" onClick={() => onAgent(a.id)}>Xem agent {a.short}</button>}
        </div>
        <div className="tm-main">
          {t.assignee ? <Terminal o={o} t={t} live={t.status === 'doing'} /> : <div className="term empty-term">Việc chưa giao cho agent nào.</div>}
          {t.status === 'doing' && t.runId && <div className="row mt"><span className="dim">Phiên Claude Code {t.runId} đang chạy</span><div className="grow" /><button className="btn ghost sm" onClick={() => stopRun(t.runId!)}>■ Dừng phiên</button></div>}
          {t.real && t.runId && t.status !== 'doing' && <ProposalList runId={t.runId} />}
          {t.status === 'review' && (
            <div className="decide">
              <label className="sr" htmlFor="tm-note">Góp ý</label>
              <textarea id="tm-note" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Góp ý nếu trả lại cho agent…" />
              <div className="row">
                <button className="btn danger" disabled={!note.trim()} onClick={() => { act(o => returnTask(o, t.id, note.trim())); onClose(); }}>↩ Trả lại</button>
                <div className="grow" />
                <button className="btn ok" disabled={!!t.runError} onClick={() => { act(o => approve(o, t.id)); onClose(); }}>✓ Duyệt &amp; chuyển bước tiếp</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ConfigModal({ o, id, act, onClose, say }: { o: Office; id: string; act(fn: (o: Office) => void): void; onClose(): void; say(s: string): void }) {
  const a = agentDef(id)!;
  const [c, setC] = useState<AgentConfig>(() => ({ ...o.config[id], tools: [...o.config[id].tools] }));
  const [room, setRoom] = useState(false);
  const all = toolsOf(a.dept);
  const cli = cliOf(id, c);
  const save = () => {
    act(x => {
      const targets = room ? AGENTS.filter(y => y.room === a.room) : [a];
      for (const y of targets) {
        x.config[y.id] = y.id === a.id ? c : { ...x.config[y.id], model: c.model, effort: c.effort, permission: c.permission, budgetUsd: c.budgetUsd };
      }
      log(x, `Cấu hình ${room ? roomById(a.room).name : a.short}: ${modelInfo(c.model).name}, effort ${c.effort}`, 'human');
    });
    onClose();
  };
  return (
    <Modal title={<>⚙ Cấu hình agent · {a.name}</>} onClose={onClose} wide>
      <div className="cfg">
        <fieldset>
          <legend>Model</legend>
          <div className="models">
            {MODELS.map(m => (
              <label key={m.id} className={`mcard${c.model === m.id ? ' on' : ''}`} style={{ '--c': m.color } as React.CSSProperties}>
                <input type="radio" name="model" checked={c.model === m.id} onChange={() => setC({ ...c, model: m.id as ModelId })} />
                <b>{m.name}</b><span className="tier">{m.tier}</span>
                <code>{m.id}</code>
                <span className="price">${m.inPrice} / ${m.outPrice} <small>mỗi 1M token vào/ra</small></span>
                <span className="speed" aria-label={`Tốc độ ${m.speed}`}><i style={{ width: `${(m.speed / 1.9) * 100}%` }} /></span>
                <small>{m.note}</small>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="cfg-row">
          <fieldset>
            <legend>Effort</legend>
            <div className="seg">{EFFORTS.map(e => <button key={e.id} type="button" className={c.effort === e.id ? 'on' : ''} aria-pressed={c.effort === e.id} onClick={() => setC({ ...c, effort: e.id as Effort })}>{e.label}</button>)}</div>
          </fieldset>
          <label className="field">
            <span>Quyền (permission mode)</span>
            <select value={c.permission} onChange={e => setC({ ...c, permission: e.target.value as PermMode })}>
              {(Object.keys(PERM_LABEL) as PermMode[]).map(p => <option key={p} value={p}>{PERM_LABEL[p]}</option>)}
            </select>
          </label>
          <label className="field narrow">
            <span>Ngân sách / việc (USD)</span>
            <input type="number" min={0.05} max={5} step={0.05} inputMode="decimal" value={c.budgetUsd} onChange={e => setC({ ...c, budgetUsd: Math.min(5, Math.max(0.05, Number(e.target.value) || 0.05)) })} />
          </label>
        </div>
        <fieldset>
          <legend>Công cụ được phép ({c.tools.length}/{all.length})</legend>
          <div className="tools">
            {all.map(tl => (
              <label key={tl} className="check">
                <input type="checkbox" checked={c.tools.includes(tl)} onChange={e => setC({ ...c, tools: e.target.checked ? [...c.tools, tl] : c.tools.filter(x => x !== tl) })} />
                <code>{tl}</code>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="field">
          <span>Chỉ dẫn vai trò (agents/{id}.md)</span>
          <textarea rows={3} value={c.prompt} onChange={e => setC({ ...c, prompt: e.target.value })} />
        </label>
        <div className="cli">
          <div className="row"><span className="dim">Lệnh chạy agent (Claude Code headless)</span><div className="grow" />
            <button type="button" className="btn ghost sm" onClick={() => { navigator.clipboard?.writeText(cli).then(() => say('Đã chép lệnh'), () => say('Không chép được')); }}>Chép</button></div>
          <pre>{cli}</pre>
          <small className="dim">Runner chạy lệnh này trong thư mục riêng của agent, không có Bash; công cụ ghi qua MCP chỉ tạo đề xuất. Mọi việc agent làm xong đều dừng ở “Chờ bạn duyệt”.</small>
        </div>
        <div className="row foot">
          <label className="switch"><input type="checkbox" checked={room} onChange={e => setRoom(e.target.checked)} /><span>Áp dụng model cho cả {roomById(a.room).name}</span></label>
          <div className="grow" />
          <button className="btn ghost" onClick={onClose}>Hủy</button>
          <button className="btn primary" onClick={save}>Lưu cấu hình</button>
        </div>
      </div>
    </Modal>
  );
}

const TEMPLATES: Kind[] = ['quote', 'lxk', 'invoice', 'collect', 'hr_cert', 'hr_recruit', 'hr_payroll', 'custom'];
function NewTaskModal({ act, onClose }: { act(fn: (o: Office) => void): void; onClose(): void }) {
  const [kind, setKind] = useState<Kind>('custom');
  const [title, setTitle] = useState('');
  const [cust, setCust] = useState('');
  const [who, setWho] = useState('');
  const [hot, setHot] = useState(false);
  const opts = AGENTS.filter(a => KINDS[kind].depts.includes(a.dept));
  const create = () => {
    act(o => {
      const t = addTask(o, { kind, title: title.trim() || KINDS[kind].label, customer: cust.trim() || undefined, priority: hot ? 'gấp' : 'thường', assignee: who || undefined, flow: kind === 'quote' ? `F${String(++o.flowSeq).padStart(3, '0')}` : undefined });
      log(o, `Bạn giao việc mới “${t.title}”${who ? ` cho ${agentDef(who)?.short}` : ''}`, 'human');
    });
    onClose();
  };
  return (
    <Modal title="＋ Giao việc mới" onClose={onClose}>
      <form className="newt" onSubmit={e => { e.preventDefault(); create(); }}>
        <label className="field"><span>Loại việc</span>
          <select value={kind} onChange={e => { setKind(e.target.value as Kind); setWho(''); }}>
            {TEMPLATES.map(k => <option key={k} value={k}>{KINDS[k].icon} {KINDS[k].label} · {KINDS[k].depts.map(d => DEPT_LABEL[d]).join(', ').slice(0, 48)}</option>)}
          </select>
        </label>
        <label className="field"><span>Nội dung</span>
          <input name="title" autoComplete="off" value={title} onChange={e => setTitle(e.target.value)} placeholder="Ví dụ: Rà soát hạn mức Minh Phát…" />
        </label>
        <label className="field"><span>Khách hàng (nếu có)</span>
          <input name="customer" autoComplete="off" value={cust} onChange={e => setCust(e.target.value)} placeholder="Ví dụ: Hòa Bình Đông…" />
        </label>
        <label className="field"><span>Giao cho</span>
          <select value={who} onChange={e => setWho(e.target.value)}>
            <option value="">Tự động theo bộ phận</option>
            {opts.map(a => <option key={a.id} value={a.id}>{a.short} · {a.title}</option>)}
          </select>
        </label>
        <label className="switch"><input type="checkbox" checked={hot} onChange={e => setHot(e.target.checked)} /><span>Việc gấp</span></label>
        <div className="row foot"><div className="grow" /><button type="button" className="btn ghost" onClick={onClose}>Hủy</button><button type="submit" className="btn primary">Giao việc</button></div>
      </form>
    </Modal>
  );
}
