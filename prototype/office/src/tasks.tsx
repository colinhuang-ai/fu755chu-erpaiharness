// Màn hình Danh sách việc: giao việc cho agent AI, lọc, giao hàng loạt, duyệt.
import { useMemo, useRef, useState } from 'react';
import { vndShort } from '@shared';
import { AGENTS, DEPT_LABEL, KINDS, ROOMS, agentDef, modelInfo, type Dept, type Kind } from './data';
import { addTask, approve, assign, eligible, log, removeTask, setPriority, type Office, type Task, type TaskStatus } from './engine';
import { stopRun } from './runner';
import { Avatar } from './sprites';

export const usd = (n: number) => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
export const ktok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1000)}k`);

const STATUS: { key: TaskStatus; label: string }[] = [
  { key: 'review', label: 'Chờ bạn duyệt' }, { key: 'doing', label: 'Agent đang làm' }, { key: 'todo', label: 'Hàng chờ' }, { key: 'done', label: 'Đã duyệt' },
];
const ORDER: Record<TaskStatus, number> = { review: 0, doing: 1, todo: 2, done: 3 };
const QUICK_KINDS: Kind[] = ['custom', 'quote', 'lxk', 'invoice', 'collect', 'hr_cert', 'hr_recruit', 'hr_payroll'];

export interface ListFilter { status: TaskStatus | 'all'; dept: Dept | ''; agent: string; q: string; mode: 'all' | 'real' | 'sim' }

export function TaskList({ o, act, live, filter, setFilter, onOpen, say }: {
  o: Office; act(fn: (o: Office) => void): void; live: boolean; filter: ListFilter; setFilter(f: ListFilter): void; onOpen(id: string): void; say(s: string): void;
}) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState<Kind>('custom');
  const [title, setTitle] = useState('');
  const [cust, setCust] = useState('');
  const [who, setWho] = useState('');
  const [hot, setHot] = useState(false);
  const [bulkWho, setBulkWho] = useState('');
  const titleRef = useRef<HTMLInputElement>(null);

  const norm = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
  const rows = useMemo(() => {
    const q = norm(filter.q.trim());
    return o.tasks
      .filter(t => filter.status === 'all' || t.status === filter.status)
      .filter(t => !filter.agent || t.assignee === filter.agent)
      .filter(t => !filter.dept || KINDS[t.kind].depts.includes(filter.dept as Dept) && (!t.assignee || agentDef(t.assignee)?.dept === filter.dept))
      .filter(t => filter.mode === 'all' || (filter.mode === 'real' ? t.real : !t.real))
      .filter(t => !q || norm(`${t.title} ${t.ref ?? ''} ${t.customer ?? ''} ${t.flow ?? ''}`).includes(q))
      .sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.priority === b.priority ? 0 : a.priority === 'gấp' ? -1 : 1) || b.no - a.no);
  }, [o.tasks, filter, o.time]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = (s: TaskStatus) => o.tasks.filter(t => t.status === s).length;
  const picked = rows.filter(t => sel.has(t.id));
  const allOn = rows.length > 0 && rows.every(t => sel.has(t.id));
  const toggle = (id: string) => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const create = () => {
    const text = title.trim();
    if (!text && kind === 'custom') { titleRef.current?.focus(); say('Nhập nội dung việc trước khi giao'); return; }
    act(x => {
      const t = addTask(x, { kind, title: text || KINDS[kind].label, customer: cust.trim() || undefined, priority: hot ? 'gấp' : 'thường', assignee: who || undefined, flow: kind === 'quote' ? `F${String(++x.flowSeq).padStart(3, '0')}` : undefined });
      log(x, `Bạn giao “${t.title}”${who ? ` cho ${agentDef(who)?.short}` : ''}${x.live ? ' (Claude Code thật)' : ''}`, 'human');
    });
    setTitle(''); setCust('');
    titleRef.current?.focus();
  };

  const bulkAssign = () => {
    if (!bulkWho) return;
    let ok = 0, skip = 0;
    act(x => { for (const t of picked) { if (assign(x, t.id, bulkWho)) ok++; else skip++; } });
    say(`Đã giao ${ok} việc cho ${agentDef(bulkWho)?.short}${skip ? ` · bỏ qua ${skip} việc (không ở hàng chờ hoặc sai bộ phận)` : ''}`);
    setSel(new Set());
  };
  const bulkApprove = () => {
    const rv = picked.filter(t => t.status === 'review' && !t.runError);
    if (!rv.length) return;
    if (!confirm(`Duyệt ${rv.length} việc đã chọn? Việc kế tiếp trong chuỗi sẽ được tạo cho các agent.`)) return;
    act(x => { for (const t of rv) approve(x, t.id); });
    setSel(new Set());
  };
  const bulkCancel = () => {
    const td = picked.filter(t => t.status === 'todo');
    if (!td.length || !confirm(`Hủy ${td.length} việc ở hàng chờ?`)) return;
    act(x => { for (const t of td) removeTask(x, t.id); });
    setSel(new Set());
  };

  const quickOpts = AGENTS.filter(a => KINDS[kind].depts.includes(a.dept));
  return (
    <section className="panel tasklist" aria-label="Danh sách việc">
      <div className="panel-h">
        <h2>📋 Danh sách việc</h2>
        <span className="hint">Giao việc cho agent AI · {live ? 'việc mới chạy bằng Claude Code thật' : 'đang ở chế độ mô phỏng'} · mọi kết quả chờ bạn duyệt</span>
      </div>

      <form className="quick" onSubmit={e => { e.preventDefault(); create(); }}>
        <label className="field kind"><span>Loại việc</span>
          <select value={kind} onChange={e => { setKind(e.target.value as Kind); setWho(''); }}>
            {QUICK_KINDS.map(k => <option key={k} value={k}>{KINDS[k].icon} {KINDS[k].label}</option>)}
          </select>
        </label>
        <label className="field grow"><span>Việc cần làm</span>
          <input ref={titleRef} name="task" autoComplete="off" value={title} onChange={e => setTitle(e.target.value)} placeholder="Ví dụ: Kiểm tra hạn mức Minh Phát trước khi chốt đơn 8.000 L…" />
        </label>
        <label className="field cust"><span>Khách</span>
          <input name="customer" autoComplete="off" value={cust} onChange={e => setCust(e.target.value)} placeholder="Minh Phát…" />
        </label>
        <label className="field who"><span>Giao cho</span>
          <select value={who} onChange={e => setWho(e.target.value)}>
            <option value="">Tự động theo bộ phận</option>
            {ROOMS.map(r => {
              const list = quickOpts.filter(a => a.room === r.id);
              return list.length ? <optgroup key={r.id} label={r.name}>{list.map(a => <option key={a.id} value={a.id}>{a.short} · {a.title} · {modelInfo(o.config[a.id].model).name}</option>)}</optgroup> : null;
            })}
          </select>
        </label>
        <label className="switch hotsw"><input type="checkbox" checked={hot} onChange={e => setHot(e.target.checked)} /><span>Gấp</span></label>
        <button type="submit" className="btn primary">➤ Giao cho AI</button>
      </form>

      <div className="filters">
        <div className="tabs" role="tablist" aria-label="Lọc theo trạng thái">
          <button role="tab" aria-selected={filter.status === 'all'} className={filter.status === 'all' ? 'on' : ''} onClick={() => setFilter({ ...filter, status: 'all' })}>Tất cả <b>{o.tasks.length}</b></button>
          {STATUS.map(s => (
            <button key={s.key} role="tab" aria-selected={filter.status === s.key} className={`${filter.status === s.key ? 'on' : ''} st-${s.key}`} onClick={() => setFilter({ ...filter, status: s.key })}>{s.label} <b>{count(s.key)}</b></button>
          ))}
        </div>
        <div className="row">
          <label className="sr" htmlFor="flt-q">Tìm việc</label>
          <input id="flt-q" className="search" type="search" autoComplete="off" spellCheck={false} value={filter.q} onChange={e => setFilter({ ...filter, q: e.target.value })} placeholder="Tìm việc, chứng từ, khách…" />
          <label className="sr" htmlFor="flt-dept">Bộ phận</label>
          <select id="flt-dept" value={filter.dept} onChange={e => setFilter({ ...filter, dept: e.target.value as Dept | '' })}>
            <option value="">Mọi bộ phận</option>
            {(Object.keys(DEPT_LABEL) as Dept[]).map(d => <option key={d} value={d}>{DEPT_LABEL[d]}</option>)}
          </select>
          <label className="sr" htmlFor="flt-agent">Agent</label>
          <select id="flt-agent" value={filter.agent} onChange={e => setFilter({ ...filter, agent: e.target.value })}>
            <option value="">Mọi agent</option>
            {AGENTS.map(a => <option key={a.id} value={a.id}>{a.short} · {a.title}</option>)}
          </select>
          <label className="sr" htmlFor="flt-mode">Chế độ chạy</label>
          <select id="flt-mode" value={filter.mode} onChange={e => setFilter({ ...filter, mode: e.target.value as ListFilter['mode'] })}>
            <option value="all">Thật + mô phỏng</option><option value="real">Claude Code thật</option><option value="sim">Mô phỏng</option>
          </select>
        </div>
      </div>

      {picked.length > 0 && (
        <div className="bulk" role="region" aria-label="Thao tác hàng loạt">
          <b>Đã chọn {picked.length}</b>
          <label className="sr" htmlFor="bulk-who">Giao cho</label>
          <select id="bulk-who" value={bulkWho} onChange={e => setBulkWho(e.target.value)}>
            <option value="">Giao cho agent…</option>
            {AGENTS.map(a => <option key={a.id} value={a.id}>{a.short} · {a.title}</option>)}
          </select>
          <button className="btn sm" disabled={!bulkWho} onClick={bulkAssign}>Giao</button>
          <button className="btn sm ghost" onClick={() => act(x => { for (const t of picked) setPriority(x, t.id, 'gấp'); })}>Đặt gấp</button>
          <button className="btn sm ghost" onClick={() => act(x => { for (const t of picked) setPriority(x, t.id, 'thường'); })}>Bỏ gấp</button>
          <button className="btn sm ok" disabled={!picked.some(t => t.status === 'review' && !t.runError)} onClick={bulkApprove}>✓ Duyệt {picked.filter(t => t.status === 'review' && !t.runError).length} việc</button>
          <button className="btn sm danger" disabled={!picked.some(t => t.status === 'todo')} onClick={bulkCancel}>Hủy việc chờ</button>
          <div className="grow" />
          <button className="btn sm ghost" onClick={() => setSel(new Set())}>Bỏ chọn</button>
        </div>
      )}

      <div className="tt-wrap">
        <table className="tt">
          <thead>
            <tr>
              <th className="c-chk"><input type="checkbox" aria-label="Chọn tất cả" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map(t => t.id)))} /></th>
              <th className="num">#</th><th>Việc</th><th>Agent</th><th>Trạng thái</th><th>Ưu tiên</th><th className="num">Token · chi phí</th><th className="c-act">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(t => <Row key={t.id} t={t} o={o} act={act} checked={sel.has(t.id)} onCheck={() => toggle(t.id)} onOpen={onOpen} />)}
          </tbody>
        </table>
        {rows.length === 0 && <div className="empty">Không có việc nào khớp bộ lọc.</div>}
      </div>
    </section>
  );
}

function Row({ t, o, act, checked, onCheck, onOpen }: { t: Task; o: Office; act(fn: (o: Office) => void): void; checked: boolean; onCheck(): void; onOpen(id: string): void }) {
  const a = agentDef(t.assignee);
  const m = a ? modelInfo(t.model ?? o.config[a.id].model) : undefined;
  const st = STATUS.find(s => s.key === t.status)!;
  return (
    <tr className={`${checked ? 'sel' : ''} st-${t.status}`}>
      <td className="c-chk"><input type="checkbox" aria-label={`Chọn ${t.title}`} checked={checked} onChange={onCheck} /></td>
      <td className="num dim">{t.no}</td>
      <td className="c-task">
        <button className="link ttl2" onClick={() => onOpen(t.id)}><span aria-hidden="true">{KINDS[t.kind].icon}</span> {t.title}</button>
        <div className="meta">{[KINDS[t.kind].label, t.ref, t.customer, t.amount ? vndShort(t.amount) : null, t.flow].filter(Boolean).join(' · ')}</div>
      </td>
      <td className="c-agent">
        {t.status === 'todo' ? (
          <>
            <label className="sr" htmlFor={`as-${t.id}`}>Giao {t.title} cho</label>
            <select id={`as-${t.id}`} value={t.assignee ?? ''} onChange={e => act(x => { assign(x, t.id, e.target.value || undefined); })}>
              <option value="">Tự động</option>
              {eligible(t).map(x => <option key={x.id} value={x.id}>{x.short} · {modelInfo(o.config[x.id].model).name}</option>)}
            </select>
          </>
        ) : a ? (
          <span className="who2"><Avatar look={a.look} size={20} /><span>{a.short}</span>{m && <span className="chip" style={{ '--c': m.color } as React.CSSProperties}>{m.name}</span>}</span>
        ) : <span className="dim">—</span>}
      </td>
      <td className="c-st">
        <span className={`pill p-${t.status}`}>{st.label}</span>
        {t.real && <span className="pill p-real" title="Chạy bằng Claude Code thật">CC</span>}
        {t.runError && <span className="pill p-err" title={t.runError}>lỗi</span>}
        {t.rework > 0 && <span className="dim small"> · làm lại {t.rework}</span>}
        {t.status === 'doing' && <span className="bar"><i style={{ width: `${t.progress * 100}%` }} /></span>}
      </td>
      <td><button className={`prio${t.priority === 'gấp' ? ' hot' : ''}`} aria-pressed={t.priority === 'gấp'} onClick={() => act(x => setPriority(x, t.id, t.priority === 'gấp' ? 'thường' : 'gấp'))}>{t.priority}</button></td>
      <td className="num">{t.tokens ? `${ktok(t.tokens)} · ${usd(t.cost)}` : <span className="dim">—</span>}</td>
      <td className="c-act">
        <div className="row nowrap">
          {t.status === 'review' && !t.runError && <button className="btn ok sm" onClick={() => act(x => approve(x, t.id))}>✓ Duyệt</button>}
          {t.status === 'review' && <button className="btn ghost sm" onClick={() => onOpen(t.id)}>↩ Trả lại</button>}
          {t.status === 'doing' && t.runId && <button className="btn ghost sm" onClick={() => stopRun(t.runId!)}>■ Dừng</button>}
          {t.status === 'todo' && <button className="btn ghost sm" aria-label={`Hủy ${t.title}`} onClick={() => { if (confirm(`Hủy việc “${t.title}”?`)) act(x => { removeTask(x, t.id); }); }}>✕</button>}
          <button className="btn ghost sm" onClick={() => onOpen(t.id)}>Mở</button>
        </div>
      </td>
    </tr>
  );
}
